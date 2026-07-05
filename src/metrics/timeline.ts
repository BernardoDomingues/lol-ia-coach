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
  /**
   * Mortes no early (< 10min) cuja perda de recursos cascateou alem da propria morte
   * (queda acentuada do goldDiff nos 2min seguintes). So dado bruto — a leitura
   * "perdeu wave/deu barricada" fica com o modelo (inferencia hedge).
   */
  earlyDeathCascades: string[];
}

/** Custo minimo (ouro) para considerar um item como "core"/spike. */
const ITEM_SPIKE_MIN_COST = 1600;
/** Janela (ms) ao redor de uma morte para inferir contexto. */
const DEATH_WINDOW_MS = 20000;
/** Janela (min) para medir a cascata de recursos apos uma morte early. */
const CASCADE_WINDOW_MIN = 2;
/** Mortes antes deste minuto entram na analise de cascata (fase de laning). */
const CASCADE_MAX_MIN = 10;
/** Swing minimo de goldDiff (negativo) p/ cascata: alem de uma kill isolada (~300g). */
const CASCADE_MIN_SWING = -350;
/** Multiplicador sobre a media de swing da partida p/ flag de cascata. */
const CASCADE_RATIO = 1.5;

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
    earlyDeathCascades:
      playerPid !== null ? computeEarlyDeathCascades(timeline, playerPid, opponent) : [],
  };
}

/**
 * Cascata de recursos apos morte no early: para cada morte antes de CASCADE_MAX_MIN,
 * mede o quanto o goldDiff vs oponente de rota caiu nos CASCADE_WINDOW_MIN minutos
 * seguintes. Uma morte "normal" custa ~a kill (~300g); uma cascata (recall timing perdido,
 * wave nao coletada, barricada/plates cedidos) faz o goldDiff despencar bem alem disso.
 * So dado bruto: a leitura "perdeu wave" fica com o modelo.
 */
function computeEarlyDeathCascades(
  timeline: TimelineDto,
  playerPid: number,
  oppPid: number | null,
): string[] {
  if (oppPid === null) return [];
  const frames = timeline.info.frames;
  const goldDiffAt = (idx: number): number | null => {
    const f = frames[idx];
    const me = f?.participantFrames[String(playerPid)];
    const opp = f?.participantFrames[String(oppPid)];
    return me && opp ? me.totalGold - opp.totalGold : null;
  };
  const csDiffAt = (idx: number): number | null => {
    const f = frames[idx];
    const me = f?.participantFrames[String(playerPid)];
    const opp = f?.participantFrames[String(oppPid)];
    return me && opp
      ? me.minionsKilled + me.jungleMinionsKilled - (opp.minionsKilled + opp.jungleMinionsKilled)
      : null;
  };

  // Baseline: media do swing absoluto de goldDiff por janela de 2min ao longo da partida.
  const samples: number[] = [];
  for (let i = 0; i < frames.length; i += CASCADE_WINDOW_MIN) {
    const gd = goldDiffAt(i);
    if (gd !== null) samples.push(gd);
  }
  let swingSum = 0;
  let swingN = 0;
  for (let i = 1; i < samples.length; i++) {
    swingSum += Math.abs(samples[i]! - samples[i - 1]!);
    swingN++;
  }
  const baseline = swingN > 0 ? swingSum / swingN : 0;

  const deaths = allEventsOfType(timeline, "CHAMPION_KILL").filter((k) => k.victimId === playerPid);
  const out: string[] = [];
  for (const d of deaths) {
    const minRaw = d.timestamp / 60000;
    if (minRaw >= CASCADE_MAX_MIN) continue;
    const beforeIdx = Math.round(minRaw);
    const afterIdx = Math.min(beforeIdx + CASCADE_WINDOW_MIN, frames.length - 1);
    const before = goldDiffAt(beforeIdx);
    const after = goldDiffAt(afterIdx);
    if (before === null || after === null) continue;
    const swing = after - before;
    // Cascata: caiu alem de uma kill isolada E bem acima do swing tipico da partida.
    if (swing > CASCADE_MIN_SWING || Math.abs(swing) < CASCADE_RATIO * baseline) continue;

    const csBefore = csDiffAt(beforeIdx);
    const csAfter = csDiffAt(afterIdx);
    const min = Math.round(minRaw * 10) / 10;
    const ratio = baseline > 0 ? `, ~${Math.round(Math.abs(swing) / baseline)}x a media` : "";
    const csPart =
      csBefore !== null && csAfter !== null ? ` e o csDiff de ${csBefore} para ${csAfter}` : "";
    out.push(
      `morte ${min}min: em 2min o goldDiff caiu de ${before} para ${after} (swing ${swing}${ratio})${csPart} — cascata de recursos provavel (perda de wave/posicao)`,
    );
  }
  return out;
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
