import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  appendCheckpoint,
  computeDeltas,
  lastCheckpoint,
  loadHistory,
  type CoachingCheckpoint,
  type Snapshot,
} from "../src/store/coachingHistory.js";

const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
  winrate: 45,
  deathsPerGame: 6.7,
  csPerMin: 1.3,
  visionPerMin: 2.1,
  goldDiff10: -19,
  goldDiff14: -41,
  kda: 1.8,
  ...over,
});

const checkpoint = (date: string, over: Partial<CoachingCheckpoint> = {}): CoachingCheckpoint => ({
  date,
  games: 20,
  rank: "GOLD II",
  meta: "baixar mortes para 5.0",
  prioridade: "transicao lane->mid",
  snapshot: snap(),
  ...over,
});

beforeAll(() => {
  process.env.LOL_ANALYST_HOME = mkdtempSync(join(tmpdir(), "lol-hist-"));
});

describe("coachingHistory", () => {
  it("adiciona, substitui no mesmo dia e retorna o ultimo", async () => {
    await appendCheckpoint(checkpoint("2026-07-01T10:00:00.000Z", { meta: "v1" }));
    await appendCheckpoint(checkpoint("2026-07-01T20:00:00.000Z", { meta: "v2" })); // mesmo dia -> substitui
    expect((await loadHistory()).length).toBe(1);
    expect((await lastCheckpoint())?.meta).toBe("v2");

    await appendCheckpoint(checkpoint("2026-07-08T10:00:00.000Z", { meta: "v3" })); // outro dia -> adiciona
    const hist = await loadHistory();
    expect(hist.length).toBe(2);
    expect((await lastCheckpoint())?.meta).toBe("v3");
  });

  it("computa deltas deterministicos entre snapshots", () => {
    const d = computeDeltas(snap({ deathsPerGame: 6.7, winrate: 45, goldDiff14: null }), snap({ deathsPerGame: 5.8, winrate: 50, goldDiff14: -40 }));
    expect(d.deathsPerGame).toEqual({ antes: 6.7, agora: 5.8, delta: -0.9 });
    expect(d.winrate).toEqual({ antes: 45, agora: 50, delta: 5 });
    expect(d.goldDiff14.delta).toBeNull(); // antes null -> sem delta
  });
});
