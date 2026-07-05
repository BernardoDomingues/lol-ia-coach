#!/usr/bin/env tsx
import { Command } from "commander";
import { loadConfig } from "./config.js";
import { coachMatch } from "./ai/coach.js";
import { coachProfile } from "./ai/profile.js";
import { runInit } from "./init.js";
import { aggregateProfile, type ProfileStats } from "./metrics/aggregate.js";
import { computePlayerMetrics, type PlayerMetrics } from "./metrics/engine.js";
import { reduceTimeline } from "./metrics/timeline.js";
import { listCachedMatchIds, readCached } from "./riot/cache.js";
import { loadItemMap } from "./riot/ddragon.js";
import type { MatchDto, TimelineDto } from "./riot/types.js";
import {
  appendCheckpoint,
  computeDeltas,
  lastCheckpoint,
  snapshotFromStats,
} from "./store/coachingHistory.js";
import {
  renderCoaching,
  renderMetrics,
  renderProfile,
  renderProfileInsight,
} from "./render/report.js";
import { parseRiotId, RiotApiError, RiotClient } from "./riot/client.js";
import { isPlatform, type Platform } from "./riot/routing.js";
import { loadPreferences } from "./store/preferences.js";

function fail(message: string): never {
  console.error(`\x1b[31m${message}\x1b[0m`);
  process.exit(1);
}

/** Resolve Riot ID + plataforma a partir de flags ou preferencias. */
async function resolvePlayer(opts: { riotId?: string; platform?: string }): Promise<{
  riotId: string;
  platform: Platform;
}> {
  const prefs = await loadPreferences();
  const riotIdStr = opts.riotId ?? prefs?.riotId;
  const platformStr = opts.platform ?? prefs?.platform;

  if (!riotIdStr || !platformStr) {
    fail("Informe --riot-id <Nome#TAG> e --platform <br1|euw1|...>, ou rode `init` primeiro.");
  }
  if (!isPlatform(platformStr)) {
    fail(`Plataforma invalida: ${platformStr}.`);
  }
  return { riotId: riotIdStr, platform: platformStr };
}

/** Busca o rank de soloq (opcional: falha silenciosa nao interrompe a analise). */
async function soloQueueRank(client: RiotClient, puuid: string): Promise<string | null> {
  try {
    const entries = await client.getLeagueEntries(puuid);
    const solo = entries.find((e) => e.queueType === "RANKED_SOLO_5x5");
    if (!solo?.tier) return null;
    return [solo.tier, solo.rank, solo.leaguePoints !== undefined ? `${solo.leaguePoints} LP` : null]
      .filter(Boolean)
      .join(" ");
  } catch {
    return null;
  }
}

/** Fila da Ranked Solo/Duo. Default do produto (analista de soloq). */
const RANKED_SOLO_QUEUE = 420;

/** Resolve o filtro de fila: default solo/duo; "all" desliga; ou id especifico. */
function resolveQueue(optQueue: string | undefined): number | undefined {
  if (optQueue === "all") return undefined;
  if (optQueue) return Number(optQueue);
  return RANKED_SOLO_QUEUE;
}

/**
 * Resumo agregado das partidas JA em cache (sem fetch), para dar contexto de
 * padroes repetitivos ao coaching. So Ranked Solo/Duo (ignora ARAM, Flex, Normal).
 * Retorna null se houver poucas (< 3).
 */
async function buildRecentHistory(
  puuid: string,
  currentMatchId: string,
): Promise<ProfileStats | null> {
  const seq = (id: string) => Number(id.split("_")[1] ?? 0);
  const ids = (await listCachedMatchIds())
    .filter((id) => id !== currentMatchId)
    .sort((a, b) => seq(b) - seq(a));

  const metrics: PlayerMetrics[] = [];
  for (const id of ids) {
    if (metrics.length >= 20) break;
    const match = await readCached<MatchDto>(id);
    const timeline = await readCached<TimelineDto>(`${id}.timeline`);
    if (!match || !timeline) continue;
    if (match.info.queueId !== RANKED_SOLO_QUEUE) continue; // so solo/duo
    if (!match.info.participants.some((p) => p.puuid === puuid)) continue;
    try {
      metrics.push(computePlayerMetrics(match, timeline, puuid));
    } catch {
      /* pula partida inconsistente */
    }
  }
  return metrics.length >= 3 ? aggregateProfile(metrics) : null;
}

async function analyze(
  matchArg: string | undefined,
  opts: { riotId?: string; platform?: string; queue?: string },
): Promise<void> {
  const prefs = await loadPreferences();
  const { riotId, platform } = await resolvePlayer(opts);

  const config = loadConfig();
  const client = new RiotClient({ apiKey: config.riotApiKey, platform });

  const account = await client.getAccount(parseRiotId(riotId));

  let matchId = matchArg;
  if (!matchId || matchId === "latest") {
    const queue = resolveQueue(opts.queue);
    const ids = await client.getMatchIds(account.puuid, {
      count: 1,
      ...(queue !== undefined ? { queue } : {}),
    });
    if (ids.length === 0) {
      fail("Nenhuma partida recente encontrada (fila solo/duo por padrao; use --queue all).");
    }
    matchId = ids[0]!;
  }

  console.error(`\x1b[2mAnalisando ${matchId}...\x1b[0m`);
  const [match, timeline, rank, items] = await Promise.all([
    client.getMatch(matchId),
    client.getTimeline(matchId),
    soloQueueRank(client, account.puuid),
    loadItemMap(),
  ]);

  const metrics = computePlayerMetrics(match, timeline, account.puuid);
  const digest = reduceTimeline(match, timeline, account.puuid, { items });

  console.log(renderMetrics(metrics));

  const history = await buildRecentHistory(account.puuid, matchId);
  if (history) {
    console.error(`\x1b[2mContexto: ${history.games} partidas do cache no historico.\x1b[0m`);
  }
  const result = await coachMatch(config, prefs, metrics, digest, { current: rank }, history);
  console.log(renderCoaching(result));
}

async function profile(
  countArg: string | undefined,
  opts: { riotId?: string; platform?: string; queue?: string; ai?: boolean },
): Promise<void> {
  const prefs = await loadPreferences();
  const { riotId, platform } = await resolvePlayer(opts);

  const count = Math.min(Math.max(Number(countArg ?? 20) || 20, 1), 50);
  const useAi = opts.ai !== false;

  const config = loadConfig({ requireAnthropic: useAi });
  const client = new RiotClient({ apiKey: config.riotApiKey, platform });

  const account = await client.getAccount(parseRiotId(riotId));
  const queue = resolveQueue(opts.queue);
  const ids = await client.getMatchIds(account.puuid, {
    count,
    ...(queue !== undefined ? { queue } : {}),
  });
  if (ids.length === 0) {
    fail("Nenhuma partida recente encontrada (fila solo/duo por padrao; use --queue all).");
  }

  console.error(`\x1b[2mAgregando ${ids.length} partidas...\x1b[0m`);
  const results = await Promise.all(
    ids.map(async (id): Promise<PlayerMetrics | null> => {
      try {
        const [match, timeline] = await Promise.all([
          client.getMatch(id),
          client.getTimeline(id),
        ]);
        return computePlayerMetrics(match, timeline, account.puuid);
      } catch {
        return null; // pula partidas problematicas (ex.: remake)
      }
    }),
  );
  const metricsList = results.filter((m): m is PlayerMetrics => m !== null);
  if (metricsList.length === 0) fail("Nao foi possivel processar nenhuma partida.");

  const stats = aggregateProfile(metricsList);
  console.log(renderProfile(stats));

  if (!useAi) return;

  const [rank, prior] = await Promise.all([
    soloQueueRank(client, account.puuid),
    lastCheckpoint(),
  ]);
  const snapshot = snapshotFromStats(stats);
  const deltas = prior ? computeDeltas(prior.snapshot, snapshot) : null;

  const result = await coachProfile(config, prefs, stats, {
    rank: { current: rank },
    prior,
    deltas,
  });
  console.log(renderProfileInsight(result));

  await appendCheckpoint({
    date: new Date().toISOString(),
    games: stats.games,
    rank,
    meta: result.insight.metaSemana,
    prioridade: result.insight.prioridade,
    snapshot,
  });
}

const program = new Command();
program
  .name("lol-analyst")
  .description("Analista pessoal de League of Legends (algoritmos + Claude).")
  .version("0.1.0");

program
  .command("init")
  .description("Configura suas preferencias (Riot ID, plataforma, objetivos).")
  .option("--riot-id <id>", "Riot ID no formato Nome#TAG")
  .option("--platform <platform>", "Plataforma (br1, euw1, na1, kr, ...)")
  .option("--role <role>", "Role principal (ex.: MIDDLE)")
  .option("--rank <rank>", "Elo alvo (ex.: Diamante)")
  .option("--champions <list>", "Champion pool separado por virgula")
  .option("--playstyle <text>", "Estilo de jogo")
  .option("--goals <text>", "Objetivos")
  .action(async (opts) => {
    try {
      const { prefs, path } = await runInit(opts);
      console.log(`\x1b[32mPreferencias salvas em ${path}\x1b[0m`);
      console.log(`  ${prefs.riotId} · ${prefs.platform}${prefs.mainRole ? ` · ${prefs.mainRole}` : ""}`);
      console.log("\x1b[2mAgora `analyze` usa essas preferencias sem precisar de flags.\x1b[0m");
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    }
  });

program
  .command("analyze")
  .argument("[match]", "matchId ou 'latest' (default: ultima partida)")
  .description("Analisa uma partida e gera coaching.")
  .option("--riot-id <id>", "Riot ID no formato Nome#TAG")
  .option("--platform <platform>", "Plataforma (br1, euw1, na1, kr, ...)")
  .option("--queue <id>", "Fila ao pegar 'latest' (default 420 = solo/duo; 'all' = todas)")
  .action(async (match, opts) => {
    try {
      await analyze(match, opts);
    } catch (err) {
      if (err instanceof RiotApiError) fail(err.message);
      fail(err instanceof Error ? err.message : String(err));
    }
  });

program
  .command("profile")
  .argument("[count]", "quantas partidas recentes agregar (default 20, max 50)")
  .description("Agrega tendencias de varias partidas + insight do Claude.")
  .option("--riot-id <id>", "Riot ID no formato Nome#TAG")
  .option("--platform <platform>", "Plataforma (br1, euw1, na1, kr, ...)")
  .option("--queue <id>", "Fila (default 420 = solo/duo; 'all' = todas; ou id especifico)")
  .option("--no-ai", "Apenas estatisticas, sem chamada ao Claude")
  .action(async (count, opts) => {
    try {
      await profile(count, opts);
    } catch (err) {
      if (err instanceof RiotApiError) fail(err.message);
      fail(err instanceof Error ? err.message : String(err));
    }
  });

program.parseAsync().catch((err) => fail(err instanceof Error ? err.message : String(err)));
