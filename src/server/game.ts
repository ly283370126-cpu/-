import type {
  BattlePlayer,
  FeedEvent,
  HostCommandResult,
  JoinResult,
  LeaderboardEntry,
  Player,
  PlayerAction,
  PlayerStatus,
  RoomPhase,
  RoomSnapshot
} from "../shared/types.js";

interface RoomOptions {
  roomCode: string;
  maxPlayers: number;
  roundSeconds: number;
  publicBaseUrl: string;
}

const bossNames = ["压力怪", "赖皮老板", "周一魔王", "拖稿大王"];
const avatarPalette = ["🔥", "⚡", "🍋", "🎯", "💥", "🌈", "🥤", "🧃", "🕹️", "🎤"];
const itemNames = ["快乐水", "摸鱼护盾", "加班锤", "好运贴纸", "老板克星"];

export class GameRoom {
  private readonly roomCode: string;
  private readonly maxPlayers: number;
  private readonly publicBaseUrl: string;
  private readonly defaultRoundSeconds: number;
  private players = new Map<string, Player>();
  private phase: RoomPhase = "lobby";
  private bossName = bossNames[0];
  private bossMaxHp = 9000;
  private bossHp = 9000;
  private roundSeconds: number;
  private remainingSeconds: number;
  private roundStartedAt = 0;
  private winnerSummary: LeaderboardEntry[] = [];
  private feed: FeedEvent[] = [];
  private actionHistory = new Map<string, number[]>();
  private lastActions = new Map<string, { action: PlayerAction; at: number; damage: number }>();

  constructor(options: RoomOptions) {
    this.roomCode = options.roomCode;
    this.maxPlayers = options.maxPlayers;
    this.publicBaseUrl = options.publicBaseUrl;
    this.defaultRoundSeconds = options.roundSeconds;
    this.roundSeconds = options.roundSeconds;
    this.remainingSeconds = options.roundSeconds;
    this.addFeed(`扫码加入，一起打爆${this.bossName}`);
  }

  join(nickname: string, avatar?: string, existingPlayerId?: string): JoinResult {
    if (existingPlayerId) {
      const existing = this.players.get(existingPlayerId);
      if (existing) {
        existing.connected = true;
        existing.disconnectedAt = undefined;
        if (nickname.trim()) existing.nickname = this.cleanNickname(nickname);
        if (avatar) existing.avatar = avatar;
        return { playerId: existing.id, player: existing, room: this.snapshot(), status: existing.status };
      }
    }

    this.cleanupDisconnectedLobbyPlayers();
    const cleanName = this.cleanNickname(nickname);
    const activeCount = this.activePlayers().length;
    const status: PlayerStatus =
      this.phase === "lobby" && activeCount < this.maxPlayers ? "active" : "spectator";
    const id = crypto.randomUUID();
    const player: Player = {
      id,
      nickname: cleanName,
      avatar: avatar || avatarPalette[this.players.size % avatarPalette.length],
      score: 0,
      combo: 0,
      status,
      connected: true,
      joinedAt: Date.now()
    };
    this.players.set(id, player);
    if (status === "active") {
      this.addFeed(`${player.nickname} 加入战斗`);
    } else {
      this.addFeed(`${player.nickname} 来晚一步，进入观战`);
    }
    return { playerId: id, player, room: this.snapshot(), status };
  }

  reconnect(playerId: string): void {
    const player = this.players.get(playerId);
    if (player) {
      player.connected = true;
      player.disconnectedAt = undefined;
    }
  }

  disconnect(playerId: string): void {
    const player = this.players.get(playerId);
    if (player) {
      player.connected = false;
      player.disconnectedAt = Date.now();
    }
  }

  command(command: "reset" | "start" | "pause" | "end", roundSeconds?: number): HostCommandResult {
    if (command === "reset") {
      this.reset(roundSeconds);
      return { ok: true, message: "已重置房间", room: this.snapshot() };
    }

    if (command === "start") {
      if (this.phase === "running") {
        return { ok: false, message: "本轮已经在进行中", room: this.snapshot() };
      }
      if (this.phase === "paused") {
        this.resume();
        return { ok: true, message: "游戏继续", room: this.snapshot() };
      }
      if (this.activePlayers().length === 0) {
        return { ok: false, message: "至少需要 1 名玩家加入", room: this.snapshot() };
      }
      this.start(roundSeconds);
      return { ok: true, message: "游戏开始", room: this.snapshot() };
    }

    if (command === "pause") {
      if (this.phase !== "running") {
        return { ok: false, message: "只有进行中才能暂停", room: this.snapshot() };
      }
      this.tick();
      this.phase = "paused";
      this.addFeed("主持人暂停了本轮");
      return { ok: true, message: "已暂停", room: this.snapshot() };
    }

    this.endRound();
    return { ok: true, message: "已结束本轮", room: this.snapshot() };
  }

  applyAction(playerId: string, action: PlayerAction): { ok: boolean; score?: number; message?: string } {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, message: "玩家不存在" };
    if (player.status !== "active") return { ok: false, message: "观战玩家不能计分" };
    if (this.phase !== "running") return { ok: false, message: "游戏还没开始" };
    if (!this.acceptAction(playerId)) return { ok: false, message: "操作太快啦" };

    const damage = this.damageFor(player, action);
    player.score += damage;
    player.combo = action === "dodge" ? Math.max(0, player.combo - 1) : player.combo + 1;
    this.bossHp = Math.max(0, this.bossHp - damage);
    this.lastActions.set(playerId, { action, at: Date.now(), damage });

    if (action === "item") {
      const item = itemNames[Math.floor(Math.random() * itemNames.length)];
      this.addFeed(`${player.nickname} 扔出${item}，Boss 掉了 ${damage} 点血`);
    } else if (damage >= 120) {
      this.addFeed(`${player.nickname} 暴击 ${damage} 点`);
    }

    if (this.bossHp <= 0) {
      this.endRound(`${this.bossName} 被全场打趴了`);
    }

    return { ok: true, score: player.score };
  }

  tick(now = Date.now()): boolean {
    if (this.phase !== "running") return false;
    const elapsed = Math.floor((now - this.roundStartedAt) / 1000);
    const remaining = Math.max(0, this.roundSeconds - elapsed);
    const changed = remaining !== this.remainingSeconds;
    this.remainingSeconds = remaining;
    if (remaining <= 0) {
      this.endRound("倒计时结束");
      return true;
    }
    return changed;
  }

  snapshot(): RoomSnapshot {
    const active = this.activePlayers();
    return {
      roomCode: this.roomCode,
      phase: this.phase,
      maxPlayers: this.maxPlayers,
      activePlayers: active.length,
      totalPlayers: this.players.size,
      waitingPlayers: Math.max(0, this.players.size - active.length),
      bossName: this.bossName,
      bossMaxHp: this.bossMaxHp,
      bossHp: this.bossHp,
      roundSeconds: this.roundSeconds,
      remainingSeconds: this.remainingSeconds,
      topThree: this.topThree(),
      players: this.battlePlayers(),
      feed: [...this.feed],
      winnerSummary: [...this.winnerSummary],
      publicBaseUrl: this.publicBaseUrl
    };
  }

  private reset(roundSeconds?: number): void {
    this.phase = "lobby";
    this.players.clear();
    this.actionHistory.clear();
    this.lastActions.clear();
    this.bossName = bossNames[Math.floor(Math.random() * bossNames.length)];
    this.roundSeconds = this.clampRoundSeconds(roundSeconds ?? this.defaultRoundSeconds);
    this.remainingSeconds = this.roundSeconds;
    this.bossMaxHp = Math.max(6000, this.maxPlayers * this.roundSeconds * 3);
    this.bossHp = this.bossMaxHp;
    this.winnerSummary = [];
    this.feed = [];
    this.addFeed(`新 Boss ${this.bossName} 登场`);
  }

  private start(roundSeconds?: number): void {
    this.roundSeconds = this.clampRoundSeconds(roundSeconds ?? this.roundSeconds);
    this.remainingSeconds = this.roundSeconds;
    this.roundStartedAt = Date.now();
    this.phase = "running";
    this.winnerSummary = [];
    this.bossMaxHp = Math.max(6000, this.activePlayers().length * this.roundSeconds * 5);
    this.bossHp = this.bossMaxHp;
    for (const player of this.activePlayers()) {
      player.score = 0;
      player.combo = 0;
    }
    this.lastActions.clear();
    this.addFeed(`${this.bossName} 出现，全场开打`);
  }

  private resume(): void {
    this.roundStartedAt = Date.now() - (this.roundSeconds - this.remainingSeconds) * 1000;
    this.phase = "running";
    this.addFeed("本轮继续，全场接着打");
  }

  private endRound(reason?: string): void {
    if (this.phase === "ended") return;
    this.phase = "ended";
    this.remainingSeconds = 0;
    this.winnerSummary = this.topThree();
    this.addFeed(reason ?? "本轮结束，前三名出炉");
  }

  private topThree(): LeaderboardEntry[] {
    return this.activePlayers()
      .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt)
      .slice(0, 3)
      .map((player, index) => ({
        rank: index + 1,
        id: player.id,
        nickname: player.nickname,
        avatar: player.avatar,
        score: player.score
      }));
  }

  private battlePlayers(): BattlePlayer[] {
    return this.activePlayers()
      .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt)
      .map((player, index) => {
        const lastAction = this.lastActions.get(player.id);
        return {
          rank: index + 1,
          id: player.id,
          nickname: player.nickname,
          avatar: player.avatar,
          score: player.score,
          combo: player.combo,
          connected: player.connected,
          lastAction: lastAction?.action,
          lastActionAt: lastAction?.at,
          lastDamage: lastAction?.damage
        };
      });
  }

  private activePlayers(): Player[] {
    return [...this.players.values()].filter((player) => player.status === "active");
  }

  private cleanupDisconnectedLobbyPlayers(): void {
    if (this.phase !== "lobby") return;
    const now = Date.now();
    for (const player of this.players.values()) {
      if (player.status === "active" && !player.connected && player.disconnectedAt && now - player.disconnectedAt > 30_000) {
        this.players.delete(player.id);
      }
    }
  }

  private cleanNickname(nickname: string): string {
    const trimmed = nickname.trim().replace(/\s+/g, " ");
    return trimmed.slice(0, 12) || `玩家${this.players.size + 1}`;
  }

  private clampRoundSeconds(value: number): number {
    if (!Number.isFinite(value)) return this.defaultRoundSeconds;
    return Math.max(30, Math.min(120, Math.round(value)));
  }

  private damageFor(player: Player, action: PlayerAction): number {
    if (action === "dodge") return 18 + Math.min(player.combo, 10) * 2;
    if (action === "item") return 80 + Math.floor(Math.random() * 80);
    const comboBonus = Math.min(player.combo, 20) * 2;
    const crit = Math.random() > 0.88 ? 70 : 0;
    return 28 + comboBonus + crit;
  }

  private acceptAction(playerId: string): boolean {
    const now = Date.now();
    const history = this.actionHistory.get(playerId) ?? [];
    const recent = history.filter((time) => now - time < 1000);
    if (recent.length >= 10) {
      this.actionHistory.set(playerId, recent);
      return false;
    }
    recent.push(now);
    this.actionHistory.set(playerId, recent);
    return true;
  }

  private addFeed(message: string): FeedEvent {
    const event = {
      id: crypto.randomUUID(),
      message,
      at: Date.now()
    };
    this.feed = [event, ...this.feed].slice(0, 8);
    return event;
  }
}

export class GameRegistry {
  private rooms = new Map<string, GameRoom>();

  constructor(
    private readonly options: {
      maxPlayers: number;
      roundSeconds: number;
      publicBaseUrl: string;
    }
  ) {}

  get(roomCode = "main"): GameRoom {
    const normalized = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "MAIN";
    let room = this.rooms.get(normalized);
    if (!room) {
      room = new GameRoom({
        roomCode: normalized,
        maxPlayers: this.options.maxPlayers,
        roundSeconds: this.options.roundSeconds,
        publicBaseUrl: this.options.publicBaseUrl
      });
      this.rooms.set(normalized, room);
    }
    return room;
  }

  tickAll(): GameRoom[] {
    const changed: GameRoom[] = [];
    for (const room of this.rooms.values()) {
      if (room.tick()) changed.push(room);
    }
    return changed;
  }
}
