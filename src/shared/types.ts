export type RoomPhase = "lobby" | "countdown" | "running" | "paused" | "ended";

export type PlayerStatus = "active" | "waiting" | "spectator";

export type PlayerAction = "attack" | "dodge" | "item";

export interface Player {
  id: string;
  nickname: string;
  avatar: string;
  score: number;
  combo: number;
  status: PlayerStatus;
  connected: boolean;
  joinedAt: number;
  disconnectedAt?: number;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  nickname: string;
  avatar: string;
  score: number;
}

export interface BattlePlayer {
  rank: number;
  id: string;
  nickname: string;
  avatar: string;
  score: number;
  combo: number;
  connected: boolean;
  lastAction?: PlayerAction;
  lastActionAt?: number;
  lastDamage?: number;
}

export interface FeedEvent {
  id: string;
  message: string;
  at: number;
}

export interface RoomSnapshot {
  roomCode: string;
  phase: RoomPhase;
  maxPlayers: number;
  activePlayers: number;
  totalPlayers: number;
  waitingPlayers: number;
  bossName: string;
  bossMaxHp: number;
  bossHp: number;
  roundSeconds: number;
  remainingSeconds: number;
  topThree: LeaderboardEntry[];
  players: BattlePlayer[];
  feed: FeedEvent[];
  winnerSummary: LeaderboardEntry[];
  publicBaseUrl: string;
}

export interface JoinResult {
  playerId: string;
  player: Player;
  room: RoomSnapshot;
  status: PlayerStatus;
}

export interface AuthProfile {
  openid: string;
  nickname: string;
  avatar: string;
}

export interface AuthConfig {
  mockAuth: boolean;
  wechatReady: boolean;
  loginUrl: string;
}

export interface HostCommandResult {
  ok: boolean;
  message: string;
  room: RoomSnapshot;
}

export interface ClientToServerEvents {
  "room:watch": (roomCode: string) => void;
  "player:join": (
    payload: { roomCode: string; nickname: string; avatar?: string; existingPlayerId?: string },
    ack: (result: JoinResult | { error: string }) => void
  ) => void;
  "player:action": (
    payload: { roomCode: string; playerId: string; action: PlayerAction },
    ack?: (result: { ok: boolean; score?: number; message?: string }) => void
  ) => void;
  "host:command": (
    payload: {
      roomCode: string;
      pin: string;
      command: "reset" | "start" | "pause" | "end";
      roundSeconds?: number;
    },
    ack: (result: HostCommandResult | { error: string }) => void
  ) => void;
}

export interface ServerToClientEvents {
  "room:snapshot": (snapshot: RoomSnapshot) => void;
  "room:event": (event: FeedEvent) => void;
}
