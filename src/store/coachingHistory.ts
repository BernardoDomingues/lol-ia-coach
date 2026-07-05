import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { dataHome } from "../config.js";
import type { ProfileStats } from "../metrics/aggregate.js";

/**
 * Historico de coaching: checkpoints por rodada de `profile` (meta + snapshot).
 * Fecha o loop entre sessoes — o proximo profile compara o progresso da meta anterior.
 */

const SnapshotSchema = z.object({
  winrate: z.number(),
  deathsPerGame: z.number(),
  csPerMin: z.number(),
  visionPerMin: z.number(),
  goldDiff10: z.number().nullable(),
  goldDiff14: z.number().nullable(),
  kda: z.number(),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

const CheckpointSchema = z.object({
  date: z.string(),
  games: z.number(),
  rank: z.string().nullable(),
  meta: z.string(),
  prioridade: z.string(),
  snapshot: SnapshotSchema,
});
export type CoachingCheckpoint = z.infer<typeof CheckpointSchema>;

const HistorySchema = z.array(CheckpointSchema);

function historyPath(): string {
  return join(dataHome(), "coaching-history.json");
}

export function snapshotFromStats(stats: ProfileStats): Snapshot {
  return {
    winrate: stats.winrate,
    deathsPerGame: stats.avg.deaths,
    csPerMin: stats.avg.csPerMin,
    visionPerMin: stats.avg.visionPerMin,
    goldDiff10: stats.avg.goldDiff10,
    goldDiff14: stats.avg.goldDiff14,
    kda: stats.avg.kda,
  };
}

export async function loadHistory(): Promise<CoachingCheckpoint[]> {
  try {
    return HistorySchema.parse(JSON.parse(await readFile(historyPath(), "utf8")));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    console.error("\x1b[2m(coaching-history ilegivel; iniciando novo)\x1b[0m");
    return [];
  }
}

export async function lastCheckpoint(): Promise<CoachingCheckpoint | null> {
  const hist = await loadHistory();
  return hist.length ? hist[hist.length - 1]! : null;
}

/** Adiciona um checkpoint; substitui o do mesmo dia; mantem os ultimos 30. */
export async function appendCheckpoint(cp: CoachingCheckpoint): Promise<void> {
  const hist = await loadHistory();
  const last = hist[hist.length - 1];
  if (last && last.date.slice(0, 10) === cp.date.slice(0, 10)) {
    hist[hist.length - 1] = cp;
  } else {
    hist.push(cp);
  }
  const trimmed = hist.slice(-30);
  await mkdir(dataHome(), { recursive: true });
  await writeFile(historyPath(), JSON.stringify(trimmed, null, 2), "utf8");
}

export interface SnapshotDelta {
  antes: number | null;
  agora: number | null;
  delta: number | null;
}

/** Deltas deterministicos entre dois snapshots (para o modelo nao errar a conta). */
export function computeDeltas(
  prior: Snapshot,
  current: Snapshot,
): Record<keyof Snapshot, SnapshotDelta> {
  const keys = Object.keys(current) as (keyof Snapshot)[];
  const digits: Partial<Record<keyof Snapshot, number>> = {
    winrate: 0,
    deathsPerGame: 1,
    csPerMin: 1,
    visionPerMin: 2,
    goldDiff10: 0,
    goldDiff14: 0,
    kda: 2,
  };
  const out = {} as Record<keyof Snapshot, SnapshotDelta>;
  for (const k of keys) {
    const a = prior[k];
    const b = current[k];
    const d = a === null || b === null ? null : roundTo(b - a, digits[k] ?? 1);
    out[k] = { antes: a, agora: b, delta: d };
  }
  return out;
}

function roundTo(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
