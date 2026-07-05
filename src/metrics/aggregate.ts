import type { PlayerMetrics } from "./engine.js";

export interface ChampionStat {
  champion: string;
  games: number;
  wins: number;
  winrate: number;
  avgKda: number;
}

export interface RoleStat {
  role: string;
  games: number;
  winrate: number;
}

export interface ProfileStats {
  games: number;
  wins: number;
  winrate: number;
  avg: {
    kills: number;
    deaths: number;
    assists: number;
    kda: number; // (somaK+somaA)/max(somaD,1)
    killParticipation: number | null;
    csPerMin: number;
    goldPerMin: number;
    damageShare: number | null;
    visionPerMin: number;
    goldDiff10: number | null;
    goldDiff14: number | null;
    csDiff10: number | null;
    csDiff14: number | null;
  };
  deathsByPhase: { early: number; mid: number; late: number };
  byChampion: ChampionStat[];
  byRole: RoleStat[];
  /** Forma recente: true=vitoria, mais recente primeiro (mesma ordem da lista de entrada). */
  recentForm: boolean[];
  /**
   * Sinais objetivos para distinguir tilt de variancia. Tilt so deve ser sugerido
   * se a sequencia for longa E a performance cair nas derrotas.
   */
  tilt: {
    longestLossStreak: number;
    lossStreaks3Plus: number;
    kdaInWins: number;
    kdaInLosses: number;
    deathsInWins: number;
    deathsInLosses: number;
  };
}

function round(n: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function mean(values: number[], digits = 1): number {
  if (values.length === 0) return 0;
  return round(values.reduce((s, v) => s + v, 0) / values.length, digits);
}

function meanNullable(values: (number | null)[], digits = 2): number | null {
  const present = values.filter((v): v is number => v !== null);
  return present.length ? mean(present, digits) : null;
}

/**
 * Agrega uma lista de metricas por partida em tendencias. Puro e deterministico.
 * A lista deve vir da mais recente para a mais antiga (ordem da Match-V5 ids).
 */
export function aggregateProfile(metrics: PlayerMetrics[]): ProfileStats {
  if (metrics.length === 0) {
    throw new Error("Nenhuma partida para agregar.");
  }

  const games = metrics.length;
  const wins = metrics.filter((m) => m.win).length;

  const sumK = metrics.reduce((s, m) => s + m.kills, 0);
  const sumD = metrics.reduce((s, m) => s + m.deaths, 0);
  const sumA = metrics.reduce((s, m) => s + m.assists, 0);

  const winList = metrics.filter((m) => m.win);
  const lossList = metrics.filter((m) => !m.win);
  const aggKda = (list: PlayerMetrics[]): number => {
    const k = list.reduce((s, m) => s + m.kills, 0);
    const d = list.reduce((s, m) => s + m.deaths, 0);
    const a = list.reduce((s, m) => s + m.assists, 0);
    return round((k + a) / Math.max(d, 1), 2);
  };

  const byChampion = summarizeBy(metrics, (m) => m.championName).map(
    ([champion, list]): ChampionStat => ({
      champion,
      games: list.length,
      wins: list.filter((m) => m.win).length,
      winrate: round((list.filter((m) => m.win).length / list.length) * 100, 0),
      avgKda: mean(list.map((m) => m.kda), 2),
    }),
  );

  const byRole = summarizeBy(metrics, (m) => m.role).map(
    ([role, list]): RoleStat => ({
      role,
      games: list.length,
      winrate: round((list.filter((m) => m.win).length / list.length) * 100, 0),
    }),
  );

  return {
    games,
    wins,
    winrate: round((wins / games) * 100, 0),
    avg: {
      kills: mean(metrics.map((m) => m.kills)),
      deaths: mean(metrics.map((m) => m.deaths)),
      assists: mean(metrics.map((m) => m.assists)),
      kda: round((sumK + sumA) / Math.max(sumD, 1), 2),
      killParticipation: meanNullable(metrics.map((m) => m.killParticipation)),
      csPerMin: mean(metrics.map((m) => m.csPerMin)),
      goldPerMin: mean(metrics.map((m) => m.goldPerMin), 0),
      damageShare: meanNullable(metrics.map((m) => m.damageShare)),
      visionPerMin: mean(metrics.map((m) => m.visionPerMin), 2),
      goldDiff10: meanNullable(metrics.map((m) => m.snapshots.at10.goldDiff), 0),
      goldDiff14: meanNullable(metrics.map((m) => m.snapshots.at14.goldDiff), 0),
      csDiff10: meanNullable(metrics.map((m) => m.snapshots.at10.csDiff), 1),
      csDiff14: meanNullable(metrics.map((m) => m.snapshots.at14.csDiff), 1),
    },
    deathsByPhase: {
      early: mean(metrics.map((m) => m.deathsByPhase.early), 2),
      mid: mean(metrics.map((m) => m.deathsByPhase.mid), 2),
      late: mean(metrics.map((m) => m.deathsByPhase.late), 2),
    },
    byChampion,
    byRole,
    recentForm: metrics.map((m) => m.win),
    tilt: {
      ...lossStreaks(metrics.map((m) => m.win)),
      kdaInWins: aggKda(winList),
      kdaInLosses: aggKda(lossList),
      deathsInWins: mean(winList.map((m) => m.deaths), 2),
      deathsInLosses: mean(lossList.map((m) => m.deaths), 2),
    },
  };
}

/** Maior sequencia de derrotas e quantas sequencias de 3+ derrotas houve. */
function lossStreaks(form: boolean[]): { longestLossStreak: number; lossStreaks3Plus: number } {
  let longest = 0;
  let count3 = 0;
  let run = 0;
  for (const win of form) {
    if (!win) {
      run++;
      longest = Math.max(longest, run);
    } else {
      if (run >= 3) count3++;
      run = 0;
    }
  }
  if (run >= 3) count3++;
  return { longestLossStreak: longest, lossStreaks3Plus: count3 };
}

function summarizeBy(
  metrics: PlayerMetrics[],
  key: (m: PlayerMetrics) => string,
): [string, PlayerMetrics[]][] {
  const groups = new Map<string, PlayerMetrics[]>();
  for (const m of metrics) {
    const k = key(m);
    const list = groups.get(k);
    if (list) list.push(m);
    else groups.set(k, [m]);
  }
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
}
