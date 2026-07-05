import { homedir } from "node:os";
import { join } from "node:path";
import { config as loadDotenv } from "dotenv";

loadDotenv({ quiet: true });

export interface Config {
  riotApiKey: string;
  anthropicApiKey: string;
  /** Modelo Claude usado no coaching. */
  model: string;
  /** Diretorio de dados (preferencias, cache). */
  home: string;
}

/** Modelo default de coaching. Opus 4.8; troque via LOL_ANALYST_MODEL. */
export const DEFAULT_MODEL = "claude-opus-4-8";

function required(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === "") {
    throw new Error(
      `Variavel de ambiente ${name} ausente. Copie .env.example para .env e preencha.`,
    );
  }
  return v.trim();
}

/**
 * Carrega a config para comandos que precisam da IA + Riot (ex.: analyze/profile).
 * Falha cedo se faltar chave.
 */
export function loadConfig(opts: { requireAnthropic?: boolean } = {}): Config {
  const requireAnthropic = opts.requireAnthropic ?? true;
  return {
    riotApiKey: required("RIOT_API_KEY"),
    anthropicApiKey: requireAnthropic
      ? required("ANTHROPIC_API_KEY")
      : (process.env.ANTHROPIC_API_KEY?.trim() ?? ""),
    model: process.env.LOL_ANALYST_MODEL?.trim() || DEFAULT_MODEL,
    home: dataHome(),
  };
}

/** Diretorio de dados; nao exige chaves (usado tambem por init). */
export function dataHome(): string {
  return process.env.LOL_ANALYST_HOME?.trim() || join(homedir(), ".lol-analyst");
}
