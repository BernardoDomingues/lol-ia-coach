import type {
  MatchDto,
  MatchParticipant,
  ParticipantFrame,
  TimelineDto,
  TimelineFrame,
} from "../riot/types.js";

export interface PhaseSnapshot {
  minute: number;
  goldDiff: number | null;
  xpDiff: number | null;
  csDiff: number | null;
}

export interface PlayerMetrics {
  matchId: string;
  championName: string;
  role: string;
  win: boolean;
  puuid: string;
  gameDurationMin: number;
  queueId: number | undefined;

  kills: number;
  deaths: number;
  assists: number;
  kda: number;
  killParticipation: number | null;

  cs: number;
  csPerMin: number;

  goldEarned: number;
  goldPerMin: number;

  damageToChampions: number;
  damageShare: number | null;
  damagePerMin: number;

  visionScore: number;
  visionPerMin: number;
  wardsPlaced: number;
  wardsKilled: number;
  controlWards: number;

  laneOpponent: { championName: string; role: string } | null;
  snapshots: { at10: PhaseSnapshot; at14: PhaseSnapshot };

  deathMinutes: number[];
  deathsByPhase: { early: number; mid: number; late: number };

  objectives: {
    dragons: number;
    heralds: number;
    barons: number;
    towers: number;
    participation: number;
  };
}

function round(n: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** gameDuration da Riot vem em segundos (moderno) ou ms (legado). Normaliza p/ min. */
function durationMinutes(gameDuration: number): number {
  const seconds = gameDuration > 30000 ? gameDuration / 1000 : gameDuration;
  return seconds / 60;
}

function role(p: MatchParticipant): string {
  return p.teamPosition || p.individualPosition || "UNKNOWN";
}

function participantIdFor(timeline: TimelineDto, puuid: string): number | null {
  const entry = timeline.info.participants.find((x) => x.puuid === puuid);
  return entry ? entry.participantId : null;
}

function frameAt(timeline: TimelineDto, minute: number): TimelineFrame | undefined {
  // Frames a cada ~1 min; frames[minute] aproxima o snapshot desse minuto.
  return timeline.info.frames[minute];
}

function pFrame(
  frame: TimelineFrame | undefined,
  participantId: number,
): ParticipantFrame | undefined {
  return frame?.participantFrames[String(participantId)];
}

function csOf(pf: ParticipantFrame | undefined): number | undefined {
  if (!pf) return undefined;
  return pf.minionsKilled + pf.jungleMinionsKilled;
}

function snapshotAt(
  timeline: TimelineDto,
  minute: number,
  playerPid: number,
  oppPid: number | null,
): PhaseSnapshot {
  const frame = frameAt(timeline, minute);
  const me = pFrame(frame, playerPid);
  const opp = oppPid !== null ? pFrame(frame, oppPid) : undefined;
  const diff = (a?: number, b?: number): number | null =>
    a === undefined || b === undefined ? null : a - b;
  return {
    minute,
    goldDiff: diff(me?.totalGold, opp?.totalGold),
    xpDiff: diff(me?.xp, opp?.xp),
    csDiff: diff(csOf(me), csOf(opp)),
  };
}

/**
 * Extrai metricas deterministicas de uma partida para o jogador `puuid`.
 * Puro: mesma entrada -> mesma saida (base dos testes).
 */
export function computePlayerMetrics(
  match: MatchDto,
  timeline: TimelineDto,
  puuid: string,
): PlayerMetrics {
  const player = match.info.participants.find((p) => p.puuid === puuid);
  if (!player) {
    throw new Error(`Jogador ${puuid} nao encontrado na partida ${match.metadata.matchId}.`);
  }

  const durMin = durationMinutes(match.info.gameDuration);
  const team = match.info.participants.filter((p) => p.teamId === player.teamId);
  const teamKills = team.reduce((s, p) => s + p.kills, 0);
  const teamDamage = team.reduce((s, p) => s + p.totalDamageDealtToChampions, 0);

  const opponent =
    match.info.participants.find(
      (p) => p.teamId !== player.teamId && role(p) === role(player),
    ) ?? null;

  const playerPid = participantIdFor(timeline, puuid);
  const oppPid = opponent ? participantIdFor(timeline, opponent.puuid) : null;

  // Mortes e objetivos a partir dos eventos do timeline.
  const deathMinutes: number[] = [];
  let dragons = 0;
  let heralds = 0;
  let barons = 0;
  let towers = 0;
  let objectiveParticipation = 0;

  if (playerPid !== null) {
    for (const frame of timeline.info.frames) {
      for (const ev of frame.events) {
        if (ev.type === "CHAMPION_KILL" && ev.victimId === playerPid) {
          deathMinutes.push(round(ev.timestamp / 60000, 1));
        }
        const involved =
          ev.killerId === playerPid ||
          (ev.assistingParticipantIds?.includes(playerPid) ?? false);
        if (ev.type === "ELITE_MONSTER_KILL") {
          const isTeam = ev.killerId !== undefined && sameTeam(match, timeline, ev.killerId, player.teamId);
          const sub = (ev.monsterType ?? "").toUpperCase();
          if (isTeam) {
            if (sub.includes("DRAGON")) dragons++;
            else if (sub.includes("RIFTHERALD") || sub.includes("HERALD")) heralds++;
            else if (sub.includes("BARON")) barons++;
          }
          if (involved) objectiveParticipation++;
        }
        if (ev.type === "BUILDING_KILL") {
          const isTeamTower =
            (ev.buildingType ?? "").toUpperCase().includes("TOWER") &&
            ev.teamId !== undefined &&
            ev.teamId !== player.teamId; // teamId no BUILDING_KILL = time da estrutura destruida
          if (isTeamTower) towers++;
          if (involved && (ev.buildingType ?? "").toUpperCase().includes("TOWER")) {
            objectiveParticipation++;
          }
        }
      }
    }
  }

  const cs = player.totalMinionsKilled + player.neutralMinionsKilled;
  const kda =
    player.deaths === 0
      ? player.kills + player.assists
      : round((player.kills + player.assists) / player.deaths, 2);

  return {
    matchId: match.metadata.matchId,
    championName: player.championName,
    role: role(player),
    win: player.win,
    puuid,
    gameDurationMin: round(durMin, 1),
    queueId: match.info.queueId,

    kills: player.kills,
    deaths: player.deaths,
    assists: player.assists,
    kda,
    killParticipation:
      teamKills > 0 ? round((player.kills + player.assists) / teamKills, 2) : null,

    cs,
    csPerMin: round(cs / durMin, 1),

    goldEarned: player.goldEarned,
    goldPerMin: round(player.goldEarned / durMin, 0),

    damageToChampions: player.totalDamageDealtToChampions,
    damageShare:
      teamDamage > 0 ? round(player.totalDamageDealtToChampions / teamDamage, 2) : null,
    damagePerMin: round(player.totalDamageDealtToChampions / durMin, 0),

    visionScore: player.visionScore,
    visionPerMin: round(player.visionScore / durMin, 2),
    wardsPlaced: player.wardsPlaced,
    wardsKilled: player.wardsKilled,
    controlWards: player.detectorWardsPlaced,

    laneOpponent: opponent
      ? { championName: opponent.championName, role: role(opponent) }
      : null,
    snapshots: {
      at10: playerPid !== null ? snapshotAt(timeline, 10, playerPid, oppPid) : emptySnap(10),
      at14: playerPid !== null ? snapshotAt(timeline, 14, playerPid, oppPid) : emptySnap(14),
    },

    deathMinutes,
    deathsByPhase: {
      early: deathMinutes.filter((m) => m < 14).length,
      mid: deathMinutes.filter((m) => m >= 14 && m < 25).length,
      late: deathMinutes.filter((m) => m >= 25).length,
    },

    objectives: { dragons, heralds, barons, towers, participation: objectiveParticipation },
  };
}

function emptySnap(minute: number): PhaseSnapshot {
  return { minute, goldDiff: null, xpDiff: null, csDiff: null };
}

function sameTeam(
  _match: MatchDto,
  timeline: TimelineDto,
  participantId: number,
  teamId: number,
): boolean {
  // participantIds 1-5 = time 100, 6-10 = time 200.
  const evTeam = participantId <= 5 ? 100 : 200;
  void timeline;
  return evTeam === teamId;
}
