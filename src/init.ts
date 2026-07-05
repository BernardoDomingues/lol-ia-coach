import { createInterface } from "node:readline/promises";
import { parseRiotId } from "./riot/client.js";
import { isPlatform } from "./riot/routing.js";
import {
  PreferencesSchema,
  loadPreferences,
  savePreferences,
  type Preferences,
} from "./store/preferences.js";

export interface RawPrefsInput {
  riotId?: string;
  platform?: string;
  role?: string;
  rank?: string;
  champions?: string; // separado por virgula
  playstyle?: string;
  goals?: string;
  language?: string;
}

function clean(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

/**
 * Normaliza e valida entrada crua (flags ou prompts) em Preferences.
 * Puro: base dos testes. Falha cedo em riotId/platform invalidos.
 */
export function buildPreferences(input: RawPrefsInput): Preferences {
  const riotIdRaw = clean(input.riotId);
  const platformRaw = clean(input.platform)?.toLowerCase();

  if (!riotIdRaw) throw new Error("Riot ID e obrigatorio (formato Nome#TAG).");
  const { gameName, tagLine } = parseRiotId(riotIdRaw); // valida o formato
  if (!platformRaw || !isPlatform(platformRaw)) {
    throw new Error(`Plataforma invalida: ${input.platform ?? "(vazia)"}.`);
  }

  const champions = (input.champions ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);

  return PreferencesSchema.parse({
    riotId: `${gameName}#${tagLine}`,
    platform: platformRaw,
    language: clean(input.language) ?? "pt-BR",
    ...(clean(input.role) ? { mainRole: clean(input.role) } : {}),
    ...(clean(input.rank) ? { targetRank: clean(input.rank) } : {}),
    ...(champions.length ? { championPool: champions } : {}),
    ...(clean(input.playstyle) ? { playstyle: clean(input.playstyle) } : {}),
    ...(clean(input.goals) ? { goals: clean(input.goals) } : {}),
  });
}

function isComplete(input: RawPrefsInput): boolean {
  return Boolean(clean(input.riotId) && clean(input.platform));
}

/** Executa o onboarding: usa flags se completas, senao pergunta interativamente. */
export async function runInit(
  flags: RawPrefsInput,
): Promise<{ prefs: Preferences; path: string }> {
  const existing = await loadPreferences();

  const input = isComplete(flags) ? flags : await gatherInteractive(existing, flags);

  const prefs = buildPreferences(input);
  const path = await savePreferences(prefs);
  return { prefs, path };
}

async function gatherInteractive(
  existing: Preferences | null,
  flags: RawPrefsInput,
): Promise<RawPrefsInput> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (label: string, current?: string): Promise<string> => {
    const suffix = current ? ` \x1b[2m(atual: ${current})\x1b[0m` : "";
    const answer = (await rl.question(`${label}${suffix}: `)).trim();
    return answer || current || "";
  };

  try {
    const riotId = await ask("Riot ID (Nome#TAG)", flags.riotId ?? existing?.riotId);
    const platform = await ask("Plataforma (br1, euw1, na1, kr...)", flags.platform ?? existing?.platform);
    const role = await ask("Role principal (opcional)", flags.role ?? existing?.mainRole);
    const rank = await ask("Elo alvo (opcional)", flags.rank ?? existing?.targetRank);
    const champions = await ask(
      "Champion pool separado por virgula (opcional)",
      flags.champions ?? existing?.championPool?.join(", "),
    );
    const playstyle = await ask("Estilo de jogo (opcional)", flags.playstyle ?? existing?.playstyle);
    const goals = await ask("Objetivos (opcional)", flags.goals ?? existing?.goals);
    return {
      riotId,
      platform,
      role,
      rank,
      champions,
      playstyle,
      goals,
      ...(existing?.language ? { language: existing.language } : {}),
    };
  } finally {
    rl.close();
  }
}
