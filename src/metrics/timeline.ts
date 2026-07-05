import type { ItemMap } from "../riot/ddragon.js";
import type { MatchDto, TimelineDto, TimelineEvent } from "../riot/types.js";

/**
 * Resumo compacto e token-eficiente do timeline para o Claude.
 * A reducao acontece ANTES do modelo: enviamos curva de ouro amostrada +
 * eventos-chave do jogador, contexto de cada morte e spikes de item do
 * oponente em linguagem curta, nao o timeline cru (grande).
 */
export interface TimelineDigest {
  goldDiffCurve: { min: number; goldDiff: number | null }[];
  playerEvents: string[];
  /** Para cada morte: se foi pick isolado ou teamfight, e o que houve ao redor. */
  deathContext: string[];
  /**
   * Spikes de item de QUEM MATOU o jogador (nao do oponente de rota) — a ameaca
   * causalmente ligada as mortes. Ex.: "Vayne (te matou 3x): Kraken Slayer @11min".
   */
  threatItemSpikes: string[];
}

/** Custo minimo (ouro) para considerar um item como "core"/spike. */
const ITEM_SPIKE_MIN_COST = 1600;
/** Janela (ms) ao redor de uma morte para inferir contexto. */
const DEATH_WINDOW_MS = 20000;

function teamOf(participantId: number): 100 | 200 {
  return participantId <= 5 ? 100 : 200;
}

function championByParticipantId(match: MatchDto, timeline: TimelineDto): Map<number, string> {
  const puuidToChamp = new Map<string, string>();
  for (const p of match.info.participants) puuidToChamp.set(p.puuid, p.championName);
  const map = new Map<number, string>();
  for (const tp of timeline.info.participants) {
    map.set(tp.participantId, puuidToChamp.get(tp.puuid) ?? `#${tp.participantId}`);
  }
  return map;
}

export function reduceTimeline(
  match: MatchDto,
  timeline: TimelineDto,
  puuid: string,
  opts: { items?: ItemMap } = {},
): TimelineDigest {
  const self = timeline.info.participants.find((p) => p.puuid === puuid);
  const playerPid = self?.participantId ?? null;
  const champById = championByParticipantId(match, timeline);
  const opponent = opponentPid(match, timeline, puuid);

  const goldDiffCurve: TimelineDigest["goldDiffCurve"] = [];
  for (let min = 0; min < timeline.info.frames.length; min += 2) {
    const frame = timeline.info.frames[min];
    if (!frame || playerPid === null) continue;
    const me = frame.participantFrames[String(playerPid)];
    const opp = opponent !== null ? frame.participantFrames[String(opponent)] : undefined;
    goldDiffCurve.push({
      min,
      goldDiff: me && opp ? me.totalGold - opp.totalGold : null,
    });
  }

  const events: { at: number; text: string }[] = [];
  if (playerPid !== null) {
    for (const frame of timeline.info.frames) {
      for (const ev of frame.events) {
        const at = Math.round((ev.timestamp / 60000) * 10) / 10;
        if (ev.type === "CHAMPION_KILL") {
          if (ev.killerId === playerPid && ev.victimId !== undefined) {
            events.push({ at, text: `${at}min abate ${champById.get(ev.victimId) ?? "?"}` });
          } else if (ev.victimId === playerPid && ev.killerId !== undefined) {
            events.push({ at, text: `${at}min morre para ${champById.get(ev.killerId) ?? "?"}` });
          } else if (ev.assistingParticipantIds?.includes(playerPid) && ev.victimId !== undefined) {
            events.push({ at, text: `${at}min assist em ${champById.get(ev.victimId) ?? "?"}` });
          }
        } else if (ev.type === "ELITE_MONSTER_KILL") {
          const involved =
            ev.killerId === playerPid || (ev.assistingParticipantIds?.includes(playerPid) ?? false);
          if (involved) {
            events.push({ at, text: `${at}min participa de ${(ev.monsterType ?? "objetivo").toLowerCase()}` });
          }
        } else if (ev.type === "BUILDING_KILL") {
          const involved =
            ev.killerId === playerPid || (ev.assistingParticipantIds?.includes(playerPid) ?? false);
          if (involved && (ev.buildingType ?? "").toUpperCase().includes("TOWER")) {
            events.push({ at, text: `${at}min derruba torre` });
          }
        }
      }
    }
  }

  events.sort((a, b) => a.at - b.at);

  return {
    goldDiffCurve,
    playerEvents: events.map((e) => e.text),
    deathContext: playerPid !== null ? computeDeathContext(timeline, playerPid) : [],
    threatItemSpikes:
      playerPid !== null && opts.items
        ? computeThreatItemSpikes(timeline, playerPid, opts.items, champById)
        : [],
  };
}

function allEventsOfType(timeline: TimelineDto, type: string): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  for (const frame of timeline.info.frames) {
    for (const ev of frame.events) if (ev.type === type) out.push(ev);
  }
  return out;
}

/** Classifica cada morte do jogador como pick isolado vs teamfight, com contexto. */
function computeDeathContext(timeline: TimelineDto, playerPid: number): string[] {
  const kills = allEventsOfType(timeline, "CHAMPION_KILL");
  const playerTeam = teamOf(playerPid);
  const deaths = kills.filter((k) => k.victimId === playerPid);

  return deaths.map((death) => {
    const t = death.timestamp;
    const window = kills.filter((k) => Math.abs(k.timestamp - t) <= DEATH_WINDOW_MS);
    const min = Math.round((t / 60000) * 10) / 10;
    const allyKillBefore = window.some(
      (k) =>
        k.timestamp < t &&
        k.killerId !== undefined &&
        teamOf(k.killerId) === playerTeam &&
        k.victimId !== undefined &&
        teamOf(k.victimId) !== playerTeam,
    );
    const label = window.length > 1 ? "teamfight" : "pick isolado";
    const extra = window.length > 1 ? ` (${window.length} abates +/-20s${allyKillBefore ? ", apos troca" : ""})` : "";
    return `${min}min ${label}${extra}`;
  });
}

/** Itens core (custo >= limiar) comprados por um participante, com timing. */
function coreItemsOf(timeline: TimelineDto, participantId: number, items: ItemMap): string[] {
  const purchases = allEventsOfType(timeline, "ITEM_PURCHASED").filter(
    (e) => e.participantId === participantId,
  );
  const seen = new Set<number>();
  const spikes: { at: number; text: string }[] = [];
  for (const ev of purchases) {
    if (ev.itemId === undefined || seen.has(ev.itemId)) continue;
    seen.add(ev.itemId);
    const info = items.get(ev.itemId);
    if (!info || info.cost < ITEM_SPIKE_MIN_COST) continue;
    const at = Math.round((ev.timestamp / 60000) * 10) / 10;
    spikes.push({ at, text: `${info.name} @${at}min` });
  }
  return spikes.sort((a, b) => a.at - b.at).map((s) => s.text);
}

/**
 * Spikes de item de QUEM MATOU o jogador (ate 2 principais assassinos), nao do
 * oponente de rota. Isso liga o item a causa real das mortes.
 */
function computeThreatItemSpikes(
  timeline: TimelineDto,
  playerPid: number,
  items: ItemMap,
  champById: Map<number, string>,
): string[] {
  const deaths = allEventsOfType(timeline, "CHAMPION_KILL").filter((k) => k.victimId === playerPid);
  const killerCounts = new Map<number, number>();
  for (const d of deaths) {
    if (d.killerId !== undefined && d.killerId !== 0) {
      killerCounts.set(d.killerId, (killerCounts.get(d.killerId) ?? 0) + 1);
    }
  }

  const topKillers = [...killerCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2);

  const lines: string[] = [];
  for (const [killerId, count] of topKillers) {
    const coreItems = coreItemsOf(timeline, killerId, items);
    if (coreItems.length === 0) continue;
    const who = champById.get(killerId) ?? `#${killerId}`;
    lines.push(`${who} (te matou ${count}x): ${coreItems.join(", ")}`);
  }
  return lines;
}

function opponentPid(match: MatchDto, timeline: TimelineDto, puuid: string): number | null {
  const player = match.info.participants.find((p) => p.puuid === puuid);
  if (!player) return null;
  const roleOf = (r: typeof player) => r.teamPosition || r.individualPosition || "UNKNOWN";
  const opp = match.info.participants.find(
    (p) => p.teamId !== player.teamId && roleOf(p) === roleOf(player),
  );
  if (!opp) return null;
  return timeline.info.participants.find((p) => p.puuid === opp.puuid)?.participantId ?? null;
}
