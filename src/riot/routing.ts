/**
 * Roteamento da Riot API.
 * - `platform` (br1, euw1, kr...) para Summoner-V4 / League-V4.
 * - `regional` (americas, europe, asia, sea) para Account-V1 / Match-V5.
 */

export type RegionalCluster = "americas" | "europe" | "asia" | "sea";

export type Platform =
  | "br1"
  | "na1"
  | "la1"
  | "la2"
  | "euw1"
  | "eun1"
  | "tr1"
  | "ru"
  | "kr"
  | "jp1"
  | "oc1"
  | "ph2"
  | "sg2"
  | "th2"
  | "tw2"
  | "vn2";

const PLATFORM_TO_REGIONAL: Record<Platform, RegionalCluster> = {
  br1: "americas",
  na1: "americas",
  la1: "americas",
  la2: "americas",
  euw1: "europe",
  eun1: "europe",
  tr1: "europe",
  ru: "europe",
  kr: "asia",
  jp1: "asia",
  oc1: "sea",
  ph2: "sea",
  sg2: "sea",
  th2: "sea",
  tw2: "sea",
  vn2: "sea",
};

export const PLATFORMS = Object.keys(PLATFORM_TO_REGIONAL) as Platform[];

export function isPlatform(value: string): value is Platform {
  return value in PLATFORM_TO_REGIONAL;
}

export function regionalFor(platform: Platform): RegionalCluster {
  return PLATFORM_TO_REGIONAL[platform];
}

export function platformHost(platform: Platform): string {
  return `https://${platform}.api.riotgames.com`;
}

export function regionalHost(cluster: RegionalCluster): string {
  return `https://${cluster}.api.riotgames.com`;
}
