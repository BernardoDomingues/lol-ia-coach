/**
 * Subconjunto tipado das respostas da Riot que o analista consome.
 * Nao e exaustivo: a Riot inclui muitos campos extras que ignoramos.
 * Validacao rigorosa (Zod) fica reservada para as bordas de confianca que
 * importam: input do usuario (preferencias) e saida do modelo (coaching).
 */

export interface AccountDto {
  puuid: string;
  gameName?: string;
  tagLine?: string;
}

export interface SummonerDto {
  puuid: string;
  summonerLevel?: number;
  profileIconId?: number;
}

export interface LeagueEntryDto {
  queueType: string;
  tier?: string;
  rank?: string;
  leaguePoints?: number;
  wins?: number;
  losses?: number;
}

export interface MatchParticipant {
  puuid: string;
  participantId: number;
  riotIdGameName?: string;
  riotIdTagline?: string;
  championName: string;
  championId?: number;
  teamId: number;
  teamPosition?: string;
  individualPosition?: string;
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  totalMinionsKilled: number;
  neutralMinionsKilled: number;
  goldEarned: number;
  visionScore: number;
  wardsPlaced: number;
  wardsKilled: number;
  detectorWardsPlaced: number;
  totalDamageDealtToChampions: number;
  champLevel: number;
  challenges?: Record<string, number>;
}

export interface MatchInfo {
  gameDuration: number;
  gameVersion?: string;
  queueId?: number;
  gameStartTimestamp?: number;
  gameEndTimestamp?: number;
  participants: MatchParticipant[];
}

export interface MatchDto {
  metadata: { matchId: string; participants: string[] };
  info: MatchInfo;
}

export interface FramePosition {
  x: number;
  y: number;
}

export interface ParticipantFrame {
  participantId: number;
  totalGold: number;
  currentGold: number;
  xp: number;
  level: number;
  minionsKilled: number;
  jungleMinionsKilled: number;
  position?: FramePosition;
}

export interface TimelineEvent {
  type: string;
  timestamp: number;
  participantId?: number;
  killerId?: number;
  victimId?: number;
  assistingParticipantIds?: number[];
  creatorId?: number;
  wardType?: string;
  monsterType?: string;
  monsterSubType?: string;
  buildingType?: string;
  towerType?: string;
  laneType?: string;
  teamId?: number;
  position?: FramePosition;
  itemId?: number;
  killType?: string;
  multiKillLength?: number;
}

export interface TimelineFrame {
  timestamp: number;
  participantFrames: Record<string, ParticipantFrame>;
  events: TimelineEvent[];
}

export interface TimelineInfo {
  frameInterval: number;
  frames: TimelineFrame[];
  participants: { participantId: number; puuid: string }[];
}

export interface TimelineDto {
  metadata: { matchId: string };
  info: TimelineInfo;
}
