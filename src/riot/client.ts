import { cachedJson } from "./cache.js";
import { RateLimiter, sleep } from "./rateLimiter.js";
import {
  isPlatform,
  platformHost,
  regionalFor,
  regionalHost,
  type Platform,
  type RegionalCluster,
} from "./routing.js";
import type {
  AccountDto,
  LeagueEntryDto,
  MatchDto,
  SummonerDto,
  TimelineDto,
} from "./types.js";

export class RiotApiError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    message: string,
  ) {
    super(message);
    this.name = "RiotApiError";
  }
}

export interface RiotId {
  gameName: string;
  tagLine: string;
}

/** "Nome#BR1" -> { gameName, tagLine }. */
export function parseRiotId(input: string): RiotId {
  const hash = input.lastIndexOf("#");
  if (hash <= 0 || hash === input.length - 1) {
    throw new Error(
      `Riot ID invalido: "${input}". Use o formato Nome#TAG (ex.: Faker#KR1).`,
    );
  }
  return {
    gameName: input.slice(0, hash).trim(),
    tagLine: input.slice(hash + 1).trim(),
  };
}

/** Deriva o cluster regional a partir do prefixo do matchId (ex.: "BR1_123"). */
export function regionalForMatchId(
  matchId: string,
  fallback: RegionalCluster,
): RegionalCluster {
  const prefix = matchId.split("_")[0]?.toLowerCase();
  if (prefix && isPlatform(prefix)) return regionalFor(prefix);
  return fallback;
}

export interface RiotClientOptions {
  apiKey: string;
  platform: Platform;
  maxRetries?: number;
}

export class RiotClient {
  private readonly apiKey: string;
  private readonly platform: Platform;
  private readonly regional: RegionalCluster;
  private readonly maxRetries: number;
  private readonly limiter = new RateLimiter();

  constructor(opts: RiotClientOptions) {
    this.apiKey = opts.apiKey;
    this.platform = opts.platform;
    this.regional = regionalFor(opts.platform);
    this.maxRetries = opts.maxRetries ?? 3;
  }

  private async get<T>(url: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await this.limiter.schedule(() =>
        fetch(url, { headers: { "X-Riot-Token": this.apiKey } }),
      );

      if (res.ok) return (await res.json()) as T;

      // 429: respeitar Retry-After. 5xx: backoff exponencial. Ambos com limite.
      if ((res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : Math.min(2000 * 2 ** attempt, 10000);
        await sleep(waitMs);
        continue;
      }

      const body = await res.text().catch(() => "");
      throw new RiotApiError(res.status, url, this.describe(res.status, body));
    }
  }

  private describe(status: number, body: string): string {
    if (status === 401 || status === 403) {
      return "Chave da Riot invalida ou expirada (dev keys expiram a cada 24h). Gere uma nova em developer.riotgames.com.";
    }
    if (status === 404) return "Recurso nao encontrado (Riot ID, summoner ou partida).";
    return `Riot API respondeu ${status}. ${body.slice(0, 200)}`;
  }

  async getAccount(riotId: RiotId): Promise<AccountDto> {
    const host = regionalHost(this.regional);
    const url = `${host}/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(
      riotId.gameName,
    )}/${encodeURIComponent(riotId.tagLine)}`;
    return this.get<AccountDto>(url);
  }

  async getSummoner(puuid: string): Promise<SummonerDto> {
    const url = `${platformHost(this.platform)}/lol/summoner/v4/summoners/by-puuid/${puuid}`;
    return this.get<SummonerDto>(url);
  }

  async getLeagueEntries(puuid: string): Promise<LeagueEntryDto[]> {
    const url = `${platformHost(this.platform)}/lol/league/v4/entries/by-puuid/${puuid}`;
    return this.get<LeagueEntryDto[]>(url);
  }

  async getMatchIds(
    puuid: string,
    opts: { count?: number; queue?: number; start?: number } = {},
  ): Promise<string[]> {
    const params = new URLSearchParams({
      start: String(opts.start ?? 0),
      count: String(opts.count ?? 20),
    });
    if (opts.queue !== undefined) params.set("queue", String(opts.queue));
    const url = `${regionalHost(this.regional)}/lol/match/v5/matches/by-puuid/${puuid}/ids?${params}`;
    return this.get<string[]>(url);
  }

  /** Match e imutavel: cache-aside por matchId. */
  async getMatch(matchId: string): Promise<MatchDto> {
    return cachedJson(matchId, () => {
      const regional = regionalForMatchId(matchId, this.regional);
      const url = `${regionalHost(regional)}/lol/match/v5/matches/${matchId}`;
      return this.get<MatchDto>(url);
    });
  }

  /** Timeline e imutavel: cache-aside por matchId. */
  async getTimeline(matchId: string): Promise<TimelineDto> {
    return cachedJson(`${matchId}.timeline`, () => {
      const regional = regionalForMatchId(matchId, this.regional);
      const url = `${regionalHost(regional)}/lol/match/v5/matches/${matchId}/timeline`;
      return this.get<TimelineDto>(url);
    });
  }
}
