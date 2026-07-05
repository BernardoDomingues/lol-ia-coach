import { describe, expect, it } from "vitest";
import { computePlayerMetrics } from "../src/metrics/engine.js";
import { reduceTimeline } from "../src/metrics/timeline.js";
import type {
  MatchDto,
  MatchParticipant,
  TimelineDto,
  TimelineEvent,
  TimelineFrame,
} from "../src/riot/types.js";

const PLAYER = "puuid-player";
const MATE = "puuid-mate";
const OPP = "puuid-opp";

function participant(over: Partial<MatchParticipant> & { puuid: string; participantId: number }): MatchParticipant {
  return {
    riotIdGameName: "X",
    riotIdTagline: "BR1",
    championName: "Ahri",
    teamId: 100,
    teamPosition: "MIDDLE",
    win: true,
    kills: 0,
    deaths: 0,
    assists: 0,
    totalMinionsKilled: 0,
    neutralMinionsKilled: 0,
    goldEarned: 0,
    visionScore: 0,
    wardsPlaced: 0,
    wardsKilled: 0,
    detectorWardsPlaced: 0,
    totalDamageDealtToChampions: 0,
    champLevel: 18,
    ...over,
  };
}

function buildFixture(): { match: MatchDto; timeline: TimelineDto } {
  const match: MatchDto = {
    metadata: { matchId: "BR1_TEST", participants: [PLAYER, MATE, OPP] },
    info: {
      gameDuration: 1200, // 20 min em segundos
      queueId: 420,
      participants: [
        participant({
          puuid: PLAYER,
          participantId: 1,
          championName: "Ahri",
          teamId: 100,
          teamPosition: "MIDDLE",
          win: true,
          kills: 1,
          deaths: 1,
          assists: 2,
          totalMinionsKilled: 160,
          neutralMinionsKilled: 0,
          goldEarned: 12000,
          visionScore: 30,
          wardsPlaced: 12,
          wardsKilled: 4,
          detectorWardsPlaced: 5,
          totalDamageDealtToChampions: 20000,
        }),
        participant({
          puuid: MATE,
          participantId: 2,
          championName: "LeeSin",
          teamId: 100,
          teamPosition: "JUNGLE",
          kills: 4,
          assists: 1,
          totalDamageDealtToChampions: 10000,
        }),
        participant({
          puuid: OPP,
          participantId: 6,
          championName: "Zed",
          teamId: 200,
          teamPosition: "MIDDLE",
          win: false,
          kills: 2,
          totalDamageDealtToChampions: 15000,
        }),
      ],
    },
  };

  const frames: TimelineFrame[] = [];
  for (let i = 0; i <= 15; i++) {
    const events: TimelineEvent[] = [];
    if (i === 8) events.push({ type: "CHAMPION_KILL", timestamp: 8 * 60000, victimId: 1, killerId: 6 });
    if (i === 12) events.push({ type: "CHAMPION_KILL", timestamp: 12 * 60000, victimId: 6, killerId: 1 });
    if (i === 14) {
      events.push({ type: "ELITE_MONSTER_KILL", timestamp: 15 * 60000, killerId: 1, monsterType: "DRAGON" });
      events.push({ type: "BUILDING_KILL", timestamp: 16 * 60000, killerId: 1, buildingType: "TOWER_BUILDING", teamId: 200 });
    }
    frames.push({
      timestamp: i * 60000,
      events,
      participantFrames: {
        "1": {
          participantId: 1,
          totalGold: 500 * i,
          currentGold: 100,
          xp: 300 * i,
          level: 1,
          minionsKilled: 8 * i,
          jungleMinionsKilled: 0,
        },
        "6": {
          participantId: 6,
          totalGold: 400 * i,
          currentGold: 100,
          xp: 250 * i,
          level: 1,
          minionsKilled: 7 * i,
          jungleMinionsKilled: 0,
        },
      },
    });
  }

  const timeline: TimelineDto = {
    metadata: { matchId: "BR1_TEST" },
    info: {
      frameInterval: 60000,
      frames,
      participants: [
        { participantId: 1, puuid: PLAYER },
        { participantId: 2, puuid: MATE },
        { participantId: 6, puuid: OPP },
      ],
    },
  };

  return { match, timeline };
}

describe("computePlayerMetrics", () => {
  const { match, timeline } = buildFixture();
  const m = computePlayerMetrics(match, timeline, PLAYER);

  it("normaliza duracao e farm", () => {
    expect(m.gameDurationMin).toBe(20);
    expect(m.cs).toBe(160);
    expect(m.csPerMin).toBe(8);
    expect(m.goldPerMin).toBe(600);
  });

  it("calcula KDA, KP e damage share sobre o time", () => {
    expect(m.kda).toBe(3); // (1+2)/1
    expect(m.killParticipation).toBe(0.6); // (1+2)/(1+4) kills do time
    expect(m.damageShare).toBeCloseTo(20000 / 30000, 2);
  });

  it("identifica o oponente de rota e os diffs @10/@14", () => {
    expect(m.laneOpponent).toEqual({ championName: "Zed", role: "MIDDLE" });
    expect(m.snapshots.at10).toEqual({ minute: 10, goldDiff: 1000, xpDiff: 500, csDiff: 10 });
    expect(m.snapshots.at14).toEqual({ minute: 14, goldDiff: 1400, xpDiff: 700, csDiff: 14 });
  });

  it("extrai mortes por fase e objetivos do timeline", () => {
    expect(m.deathMinutes).toEqual([8]);
    expect(m.deathsByPhase).toEqual({ early: 1, mid: 0, late: 0 });
    expect(m.objectives).toEqual({ dragons: 1, heralds: 0, barons: 0, towers: 1, participation: 2 });
  });
});

describe("reduceTimeline", () => {
  const { match, timeline } = buildFixture();
  const digest = reduceTimeline(match, timeline, PLAYER);

  it("gera curva de ouro amostrada e eventos do jogador legiveis", () => {
    expect(digest.goldDiffCurve[5]).toEqual({ min: 10, goldDiff: 1000 });
    expect(digest.playerEvents).toContain("8min morre para Zed");
    expect(digest.playerEvents).toContain("12min abate Zed");
    expect(digest.playerEvents.some((e) => e.includes("dragon"))).toBe(true);
    expect(digest.playerEvents).toContain("16min derruba torre");
  });

  it("classifica o contexto da morte (pick isolado, sem outros abates na janela)", () => {
    expect(digest.deathContext).toEqual(["8min pick isolado"]);
  });

  it("sem mapa de itens, nao lista spikes da ameaca", () => {
    expect(digest.threatItemSpikes).toEqual([]);
  });

  it("lista item core de QUEM MATOU o jogador (nao do oponente de rota), filtrando pelo custo", () => {
    const items = new Map([
      [6672, { name: "Kraken Slayer", cost: 3100 }],
      [1055, { name: "Doran's Blade", cost: 450 }],
    ]);
    const fx = buildFixture();
    // pid 6 (Zed) e quem matou o jogador (evento de morte no minuto 8).
    fx.timeline.info.frames[3]!.events.push({
      type: "ITEM_PURCHASED",
      timestamp: 3 * 60000,
      participantId: 6,
      itemId: 1055, // barato: ignorado
    });
    fx.timeline.info.frames[11]!.events.push({
      type: "ITEM_PURCHASED",
      timestamp: 11 * 60000,
      participantId: 6,
      itemId: 6672, // core: incluido
    });
    const d = reduceTimeline(fx.match, fx.timeline, PLAYER, { items });
    expect(d.threatItemSpikes).toEqual(["Zed (te matou 1x): Kraken Slayer @11min"]);
  });

  it("nao lista spike de item de quem NAO te matou", () => {
    const items = new Map([[6672, { name: "Kraken Slayer", cost: 3100 }]]);
    const fx = buildFixture();
    // Compra do MATE (pid 2), que nao matou o jogador -> nao deve aparecer.
    fx.timeline.info.frames[11]!.events.push({
      type: "ITEM_PURCHASED",
      timestamp: 11 * 60000,
      participantId: 2,
      itemId: 6672,
    });
    const d = reduceTimeline(fx.match, fx.timeline, PLAYER, { items });
    expect(d.threatItemSpikes).toEqual([]);
  });
});

/** Timeline sintetico com goldDiff (player - opp) controlado por frame + morte no min 4. */
function cascadeFixture(
  goldDiff: number[],
  opts: { pmin?: number[]; omin?: number[] } = {},
): { match: MatchDto; timeline: TimelineDto } {
  const OPP_GOLD = 1000;
  const frames: TimelineFrame[] = goldDiff.map((gd, i) => ({
    timestamp: i * 60000,
    events:
      i === 4
        ? [{ type: "CHAMPION_KILL", timestamp: 4 * 60000, victimId: 1, killerId: 6 } as TimelineEvent]
        : [],
    participantFrames: {
      "1": {
        participantId: 1,
        totalGold: OPP_GOLD + gd,
        currentGold: 0,
        xp: 0,
        level: 1,
        minionsKilled: opts.pmin?.[i] ?? 8 * i,
        jungleMinionsKilled: 0,
      },
      "6": {
        participantId: 6,
        totalGold: OPP_GOLD,
        currentGold: 0,
        xp: 0,
        level: 1,
        minionsKilled: opts.omin?.[i] ?? 8 * i,
        jungleMinionsKilled: 0,
      },
    },
  }));

  const match: MatchDto = {
    metadata: { matchId: "BR1_CAS", participants: [PLAYER, OPP] },
    info: {
      gameDuration: 900,
      queueId: 420,
      participants: [
        participant({ puuid: PLAYER, participantId: 1, teamId: 100, teamPosition: "MIDDLE" }),
        participant({
          puuid: OPP,
          participantId: 6,
          championName: "Zed",
          teamId: 200,
          teamPosition: "MIDDLE",
          win: false,
        }),
      ],
    },
  };
  const timeline: TimelineDto = {
    metadata: { matchId: "BR1_CAS" },
    info: {
      frameInterval: 60000,
      frames,
      participants: [
        { participantId: 1, puuid: PLAYER },
        { participantId: 6, puuid: OPP },
      ],
    },
  };
  return { match, timeline };
}

describe("computeEarlyDeathCascades (via reduceTimeline)", () => {
  it("flaga a cascata quando o goldDiff despenca nos 2min apos a morte early", () => {
    const gd = [0, 0, -20, -50, -80, -300, -540, -560, -580, -600, -620, -640, -660, -680, -700, -720];
    // csDiff@4 = 30-32 = -2 ; csDiff@6 = 36-48 = -12
    const pmin = gd.map((_, i) => (i === 4 ? 30 : i === 6 ? 36 : 8 * i));
    const { match, timeline } = cascadeFixture(gd, { pmin });
    const digest = reduceTimeline(match, timeline, PLAYER);
    expect(digest.earlyDeathCascades).toEqual([
      "morte 4min: em 2min o goldDiff caiu de -80 para -540 (swing -460, ~5x a media) e o csDiff de -2 para -12 — cascata de recursos provavel (perda de wave/posicao)",
    ]);
  });

  it("nao flaga quando o swing pos-morte e pequeno (morte comum, nao cascata)", () => {
    const gd = [0, 0, -20, -40, -60, -90, -120, -140, -160, -180, -200, -220, -240, -260, -280, -300];
    const { match, timeline } = cascadeFixture(gd);
    const digest = reduceTimeline(match, timeline, PLAYER);
    expect(digest.earlyDeathCascades).toEqual([]);
  });
});
