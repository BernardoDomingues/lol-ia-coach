import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { dataHome } from "../config.js";

/**
 * Data Dragon: dados estaticos e publicos do LoL (sem chave). Usado para
 * traduzir itemId -> nome/custo e identificar spikes de item do oponente.
 */

export interface ItemInfo {
  name: string;
  cost: number;
}
export type ItemMap = Map<number, ItemInfo>;

interface CachedItems {
  version: string;
  items: Record<string, ItemInfo>;
}

function cachePath(): string {
  return join(dataHome(), "cache", "ddragon", "items.json");
}

async function readCache(): Promise<CachedItems | undefined> {
  try {
    return JSON.parse(await readFile(cachePath(), "utf8")) as CachedItems;
  } catch {
    return undefined;
  }
}

async function writeCache(value: CachedItems): Promise<void> {
  const path = cachePath();
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value), "utf8");
}

function toMap(items: Record<string, ItemInfo>): ItemMap {
  const map: ItemMap = new Map();
  for (const [id, info] of Object.entries(items)) map.set(Number(id), info);
  return map;
}

/**
 * Carrega o mapa de itens (cache-first). Falha de rede retorna mapa vazio:
 * o coaching continua, apenas sem os spikes de item nomeados.
 */
export async function loadItemMap(): Promise<ItemMap> {
  const cached = await readCache();
  if (cached) return toMap(cached.items);

  try {
    const versions = (await (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")).json()) as string[];
    const version = versions[0];
    if (!version) return new Map();

    const raw = (await (
      await fetch(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/item.json`)
    ).json()) as { data: Record<string, { name: string; gold?: { total?: number } }> };

    const items: Record<string, ItemInfo> = {};
    for (const [id, item] of Object.entries(raw.data)) {
      items[id] = { name: item.name, cost: item.gold?.total ?? 0 };
    }
    await writeCache({ version, items });
    return toMap(items);
  } catch {
    return new Map();
  }
}
