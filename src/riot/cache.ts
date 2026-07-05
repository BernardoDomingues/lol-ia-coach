import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { dataHome } from "../config.js";

/**
 * Cache-aside em disco. Match e Timeline sao imutaveis (invariante do projeto):
 * uma vez em cache, nunca re-buscar.
 */

function cacheDir(): string {
  return join(dataHome(), "cache", "matches");
}

async function readJsonFile<T>(path: string): Promise<T | undefined> {
  try {
    const raw = await readFile(path, "utf8");
    return JSON.parse(raw) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value), "utf8");
}

/** Le do cache ou executa `load`, persistindo o resultado. */
export async function cachedJson<T>(
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  const path = join(cacheDir(), `${key}.json`);
  const hit = await readJsonFile<T>(path);
  if (hit !== undefined) return hit;
  const value = await load();
  await writeJsonFile(path, value);
  return value;
}

/** True se ha entrada em cache para a chave (usado em verificacao). */
export async function hasCached(key: string): Promise<boolean> {
  const path = join(cacheDir(), `${key}.json`);
  return (await readJsonFile(path)) !== undefined;
}

/** Le do cache SEM buscar na rede (undefined se ausente). */
export async function readCached<T>(key: string): Promise<T | undefined> {
  return readJsonFile<T>(join(cacheDir(), `${key}.json`));
}

/** Lista os matchIds ja em cache (exclui os arquivos .timeline). */
export async function listCachedMatchIds(): Promise<string[]> {
  try {
    const files = await readdir(cacheDir());
    return files
      .filter((f) => f.endsWith(".json") && !f.endsWith(".timeline.json"))
      .map((f) => f.slice(0, -".json".length));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}
