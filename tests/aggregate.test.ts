import { describe, expect, it } from "vitest";
import { aggregateProfile } from "../src/metrics/aggregate.js";
import type { PlayerMetrics } from "../src/metrics/engine.js";

function metric(over: Partial<PlayerMetrics>): PlayerMetrics {
  return {
    matchId: "M",
    championName: "Ahri",
    role: "MIDDLE",
    win: true,
    puuid: "p",
    gameDurationMin: 25,
    queueId: 420,
    kills: 5,
    deaths: 2,
    assists: 6,
    kda: 5.5,
    killParticipation: 0.5,
    cs: 200,
    csPerMin: 8,
    goldEarned: 12000,
    goldPerMin: 480,
    damageToChampions: 20000,
    damageShare: 0.3,
    damagePerMin: 800,
    visionScore: 25,
    visionPerMin: 1,
    wardsPlaced: 10,
    wardsKilled: 3,
    controlWards: 4,
    laneOpponent: null,
    snapshots: {
      at10: { minute: 10, goldDiff: 0, xpDiff: 0, csDiff: 0 },
      at14: { minute: 14, goldDiff: 0, xpDiff: 0, csDiff: 0 },
    },
    deathMinutes: [],
    deathsByPhase: { early: 0, mid: 0, late: 0 },
    objectives: { dragons: 0, heralds: 0, barons: 0, towers: 0, participation: 0 },
    ...over,
  };
}

describe("aggregateProfile", () => {
  const games = [
    metric({
      championName: "Ahri",
      win: true,
      kills: 5,
      deaths: 2,
      assists: 6,
      csPerMin: 8,
      snapshots: {
        at10: { minute: 10, goldDiff: 100, xpDiff: 0, csDiff: 3 },
        at14: { minute: 14, goldDiff: 0, xpDiff: 0, csDiff: 0 },
      },
    }),
    metric({
      championName: "Ahri",
      win: false,
      kills: 3,
      deaths: 5,
      assists: 4,
      csPerMin: 6,
      snapshots: {
        at10: { minute: 10, goldDiff: -50, xpDiff: 0, csDiff: -3 },
        at14: { minute: 14, goldDiff: 0, xpDiff: 0, csDiff: 0 },
      },
    }),
    metric({
      championName: "Zed",
      win: true,
      kills: 7,
      deaths: 1,
      assists: 9,
      csPerMin: 7,
      snapshots: {
        at10: { minute: 10, goldDiff: null, xpDiff: null, csDiff: null },
        at14: { minute: 14, goldDiff: 0, xpDiff: 0, csDiff: 0 },
      },
    }),
  ];
  const s = aggregateProfile(games);

  it("computa winrate e forma recente", () => {
    expect(s.games).toBe(3);
    expect(s.wins).toBe(2);
    expect(s.winrate).toBe(67);
    expect(s.recentForm).toEqual([true, false, true]);
  });

  it("computa medias e KDA agregado", () => {
    expect(s.avg.csPerMin).toBe(7); // (8+6+7)/3
    expect(s.avg.kda).toBe(4.25); // (15+19)/8
    expect(s.avg.goldDiff10).toBe(25); // media de [100,-50] (ignora null)
  });

  it("computa sinais de tilt (streak e performance por resultado)", () => {
    expect(s.tilt.longestLossStreak).toBe(1);
    expect(s.tilt.lossStreaks3Plus).toBe(0);
    expect(s.tilt.kdaInWins).toBe(9); // (12+15)/3
    expect(s.tilt.kdaInLosses).toBe(1.4); // (3+4)/5
    expect(s.tilt.deathsInWins).toBe(1.5);
    expect(s.tilt.deathsInLosses).toBe(5);
  });

  it("agrupa por campeao e role", () => {
    expect(s.byChampion[0]).toEqual({
      champion: "Ahri",
      games: 2,
      wins: 1,
      winrate: 50,
      avgKda: 5.5,
    });
    expect(s.byChampion[1]?.champion).toBe("Zed");
    expect(s.byRole).toEqual([{ role: "MIDDLE", games: 3, winrate: 67 }]);
  });
});
