import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { dataHome } from "../config.js";
import { PLATFORMS, type Platform } from "../riot/routing.js";

/**
 * Preferencias do jogador. Borda de confianca = input do usuario, portanto
 * validada com Zod na leitura/escrita.
 */
export const PreferencesSchema = z.object({
  riotId: z.string().min(3),
  platform: z.enum(PLATFORMS as [Platform, ...Platform[]]),
  mainRole: z.string().optional(),
  targetRank: z.string().optional(),
  championPool: z.array(z.string()).optional(),
  playstyle: z.string().optional(),
  goals: z.string().optional(),
  language: z.string().default("pt-BR"),
});

export type Preferences = z.infer<typeof PreferencesSchema>;

function prefsPath(): string {
  return join(dataHome(), "preferences.json");
}

export async function loadPreferences(): Promise<Preferences | null> {
  try {
    const raw = await readFile(prefsPath(), "utf8");
    return PreferencesSchema.parse(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function savePreferences(prefs: Preferences): Promise<string> {
  const validated = PreferencesSchema.parse(prefs);
  const path = prefsPath();
  await mkdir(dataHome(), { recursive: true });
  await writeFile(path, JSON.stringify(validated, null, 2), "utf8");
  return path;
}
