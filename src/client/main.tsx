import { Activity, Clock3, Crown, Flame, Gamepad2, Monitor, QrCode, Smartphone, Sparkles, Target, Trophy, Users, Zap } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { io, Socket } from "socket.io-client";
import type {
  AuthConfig,
  AuthProfile,
  ClientToServerEvents,
  HostCommandResult,
  JoinResult,
  LeaderboardEntry,
  PlayerAction,
  RoomSnapshot,
  ServerToClientEvents
} from "../shared/types";
import "./styles.css";

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type PageMode = "screen" | "mobile" | "host";

const roomCode = getRoomCode();
const mode = getMode();
const avatarOptions = ["🔥", "⚡", "🍋", "🎯", "💥", "🌈", "🥤", "🧃", "🕹️", "🎤"];
const fighterColors = ["#60e2d0", "#ffd166", "#ff6b6b", "#a78bfa", "#45d483", "#f472b6", "#38bdf8", "#fb923c"];

function getMode(): PageMode {
  const first = window.location.pathname.split("/").filter(Boolean)[0];
  if (first === "m") return "mobile";
  if (first === "host") return "host";
  return "screen";
}

function getRoomCode(): string {
  const parts = window.location.pathname.split("/").filter(Boolean);
  const maybeRoom = parts[1] || parts[0];
  if (["m", "host", "screen"].includes(parts[0])) {
    return (parts[1] || "MAIN").toUpperCase();
  }
  return (maybeRoom || "MAIN").toUpperCase();
}

function joinUrl(snapshot?: RoomSnapshot): string {
  const base = snapshot?.publicBaseUrl || window.location.origin;
  return `${base.replace(/\/$/, "")}/api/wechat/login/${roomCode}`;
}

function hostFromUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function useGameSocket() {
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<AppSocket | null>(null);

  useEffect(() => {
    const socket: AppSocket = io();
    socketRef.current = socket;
    socket.on("connect", () => {
      setConnected(true);
      socket.emit("room:watch", roomCode);
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("room:snapshot", setSnapshot);
    return () => {
      socket.disconnect();
    };
  }, []);

  return { socket: socketRef, snapshot, connected };
}

function App() {
  const game = useGameSocket();
  if (mode === "mobile") return <MobileApp {...game} />;
  if (mode === "host") return <HostApp {...game} />;
  return <ScreenApp {...game} />;
}

function ScreenApp({
  snapshot,
  connected
}: {
  snapshot: RoomSnapshot | null;
  connected: boolean;
}) {
  const [sceneNow, setSceneNow] = useState(Date.now());
  const hpPercent = snapshot ? Math.max(0, Math.min(100, (snapshot.bossHp / snapshot.bossMaxHp) * 100)) : 100;
  const phaseText = snapshot ? phaseLabel(snapshot.phase) : "连接中";
  const winners = snapshot?.winnerSummary.length ? snapshot.winnerSummary : snapshot?.topThree ?? [];
  const scanUrl = joinUrl(snapshot ?? undefined);
  const isLocalScanUrl = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(scanUrl);
  const scanHost = hostFromUrl(scanUrl);
  const totalDamage = snapshot ? snapshot.bossMaxHp - snapshot.bossHp : 0;
  const activePercent = snapshot ? Math.min(100, (snapshot.activePlayers / snapshot.maxPlayers) * 100) : 0;
  const bossHpText = snapshot ? `${snapshot.bossHp.toLocaleString()}/${snapshot.bossMaxHp.toLocaleString()}` : "准备中";
  const moodText =
    snapshot?.phase === "running"
      ? "火力全开"
      : snapshot?.phase === "ended"
        ? "胜负已定"
        : snapshot?.phase === "paused"
          ? "中场暂停"
          : "等待集结";
  const latestFeed = snapshot?.feed[0]?.message ?? "等待玩家扫码入场";
  const battlePlayers = snapshot?.players ?? [];
  const leadScore = battlePlayers[0]?.score ?? 0;
  const attackPulse = snapshot?.feed[0]?.at ?? 0;

  useEffect(() => {
    const interval = window.setInterval(() => setSceneNow(Date.now()), 300);
    return () => window.clearInterval(interval);
  }, []);
  const crowdSlots = useMemo(() => {
    const max = snapshot?.maxPlayers ?? 50;
    const active = snapshot?.activePlayers ?? 0;
    const waiting = snapshot?.waitingPlayers ?? 0;
    return Array.from({ length: max }, (_, index) => {
      if (index < active) return "active";
      if (index < active + waiting) return "waiting";
      return "empty";
    });
  }, [snapshot?.activePlayers, snapshot?.maxPlayers, snapshot?.waitingPlayers]);

  return (
    <main className="screen-shell">
      <section className="screen-stage">
        <header className="screen-masthead">
          <div className="title-lockup">
            <p className="eyebrow">LIVE RAID · 房间 {roomCode}</p>
            <h1>
              <span>全场打 Boss</span>
              <strong>{snapshot?.bossName ?? "压力怪"} 登场</strong>
            </h1>
            <div className="masthead-meta">
              <span className={`phase-chip phase-${snapshot?.phase ?? "loading"}`}>
                <Activity />
                {phaseText}
              </span>
              <span>
                <Monitor />
                {connected ? "实时同步" : "重连中"}
              </span>
              <span>
                <Sparkles />
                {moodText}
              </span>
            </div>
          </div>

          <div className="screen-kpis">
            <MetricTile icon={<Users />} label="参战人数" value={`${snapshot?.activePlayers ?? 0}/${snapshot?.maxPlayers ?? 50}`} detail={`${Math.round(activePercent)}% 入场`} tone="cyan" />
            <MetricTile icon={<Clock3 />} label="倒计时" value={`${snapshot?.remainingSeconds ?? 0}s`} detail={`本轮 ${snapshot?.roundSeconds ?? 0}s`} tone="amber" />
            <MetricTile icon={<Target />} label="累计伤害" value={totalDamage.toLocaleString()} detail={`最高 ${winners[0]?.score ?? 0}`} tone="red" />
          </div>
        </header>

        <div className="show-grid">
          <section className="arena-card">
            <div className="arena-grid" />
            <div className="arena-rails" />
            <div className="boss-intel">
              <span>
                <Flame />
                BOSS 目标
              </span>
              <strong>{snapshot?.bossName ?? "压力怪"}</strong>
              <em>{moodText}</em>
            </div>

            <div className="boss-scene">
              <div className="boss-shockwave" />
              <div className="fighter-ring">
                {battlePlayers.map((player, index) => {
                  const slot = fighterSlot(index, battlePlayers.length);
                  const isAttacking = player.lastActionAt ? sceneNow - player.lastActionAt < 1600 : false;
                  const leaderGap = Math.max(0, leadScore - player.score);
                  const color = fighterColors[index % fighterColors.length];
                  return (
                    <div
                      className={`fighter fighter-rank-${Math.min(player.rank, 4)} ${isAttacking ? "is-attacking" : ""} ${player.connected ? "" : "is-offline"}`}
                      key={player.id}
                      style={{
                        "--x": `${slot.x}%`,
                        "--y": `${slot.y}%`,
                        "--beam-angle": `${slot.angle}deg`,
                        "--beam-length": `${slot.length}px`,
                        "--delay": `${(index % 8) * 0.12}s`,
                        "--fighter-color": color
                      } as React.CSSProperties}
                    >
                      <span className="attack-beam" />
                      <span className="damage-pop" key={`${player.id}-${player.lastActionAt ?? 0}`}>
                        {player.lastDamage ? `-${player.lastDamage}` : "READY"}
                      </span>
                      <span className="fighter-sprite">
                        <span className="fighter-avatar">{player.avatar}</span>
                        <span className="fighter-weapon" />
                      </span>
                      <span className="fighter-name">{player.nickname}</span>
                      <span className="fighter-score">
                        #{player.rank} · {player.score}
                        {leaderGap > 0 && player.rank <= 8 ? <em>差 {leaderGap}</em> : null}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="impact-mark impact-one" key={`hit-${attackPulse}`}>HIT</div>
              <div className="impact-mark impact-two" key={`damage-${attackPulse}`}>+{winners[0]?.score ?? 0}</div>
              <div className={`boss-monster cute-boss ${snapshot?.phase === "running" ? "boss-running" : ""}`}>
                <span className="boss-ear ear-left" />
                <span className="boss-ear ear-right" />
                <div className="boss-face">
                  <span className="boss-eye" />
                  <span className="boss-eye" />
                </div>
                <span className="boss-cheek cheek-left" />
                <span className="boss-cheek cheek-right" />
                <div className="boss-mouth" />
                <span className="boss-label">{snapshot?.bossName ?? "Boss"}</span>
              </div>
            </div>

            <div className="arena-bottom">
              <div className="boss-hp-card">
                <div className="hp-row">
                  <span>Boss 血量</span>
                  <strong>{bossHpText}</strong>
                </div>
                <div className="hp-track">
                  <span style={{ width: `${hpPercent}%` }} />
                </div>
                <div className="hp-subgrid">
                  <span>已造成 {totalDamage.toLocaleString()}</span>
                  <span>剩余 {Math.round(hpPercent)}%</span>
                </div>
              </div>

              <div className="battle-meter">
                <span>全场能量</span>
                <strong>{Math.round(activePercent)}%</strong>
                <div className="energy-track">
                  <i style={{ width: `${activePercent}%` }} />
                </div>
              </div>
            </div>
          </section>

          <aside className="command-deck">
            <section className="scan-card">
              <div className="scan-copy">
                <p className="eyebrow">玩家入口</p>
                <h2>
                  <QrCode />
                  扫码开打
                </h2>
                <strong>{roomCode}</strong>
                <span>{scanHost}</span>
              </div>
              <div className="qr-frame">
                <QRCodeSVG value={joinUrl(snapshot ?? undefined)} size={158} bgColor="transparent" fgColor="#10131c" />
              </div>
            </section>
            {isLocalScanUrl ? <div className="local-warning">当前二维码是本机地址，正式现场请配置公网 HTTPS 域名。</div> : null}

            <section className="crowd-card">
              <div className="panel-heading">
                <h2>
                  <Users />
                  全场席位
                </h2>
                <strong>{snapshot?.activePlayers ?? 0}</strong>
              </div>
              <div className="crowd-meter" aria-hidden="true">
                {crowdSlots.map((status, index) => (
                  <span key={index} className={`crowd-dot ${status}`} />
                ))}
              </div>
            </section>

            <TopThree entries={winners} final={snapshot?.phase === "ended"} />

            <section className="rival-card">
              <div className="panel-heading">
                <h2>
                  <Flame />
                  追分战
                </h2>
              </div>
              <ol>
                {battlePlayers.slice(0, 5).map((player) => (
                  <li key={player.id}>
                    <Avatar value={player.avatar} />
                    <span>{player.nickname}</span>
                    <strong>{player.score}</strong>
                    <i style={{ width: `${leadScore ? Math.max(8, (player.score / leadScore) * 100) : 8}%` }} />
                  </li>
                ))}
              </ol>
            </section>

            <div className="feed-panel screen-feed">
              <h2>
                <Zap />
                现场战报
              </h2>
              <ul>
                {(snapshot?.feed ?? []).map((event) => (
                  <li key={event.id}>{event.message}</li>
                ))}
              </ul>
            </div>
          </aside>
        </div>

        <section className="battle-ticker">
          <span>ROOM {roomCode}</span>
          <strong>{snapshot?.phase === "ended" ? "最终前三名已锁定" : "实时战况"}</strong>
          <p>{latestFeed}</p>
        </section>
      </section>
    </main>
  );
}

function fighterSlot(index: number, total: number) {
  if (total <= 0) return { x: 50, y: 72 };
  const columns = 10;
  const col = index % columns;
  const row = Math.floor(index / columns);
  const rows = Math.max(1, Math.ceil(total / columns));
  const side = index % 2 === 0 ? 1 : -1;
  const centerBias = Math.abs(col - (columns - 1) / 2) / ((columns - 1) / 2);
  const x = 9 + col * 9.1 + side * (row % 2) * 1.8;
  const y = 72 - row * (44 / Math.max(1, rows - 1 || 1)) - centerBias * 12;
  const safeX = Math.max(5, Math.min(94, x));
  const safeY = Math.max(12, Math.min(86, y));
  const dx = 50 - safeX;
  const dy = 48 - safeY;
  const angle = Math.atan2(dy, dx) * (180 / Math.PI);
  const length = Math.max(120, Math.min(260, Math.hypot(dx, dy) * 4.2));
  return { x: safeX, y: safeY, angle, length };
}

function MobileApp({
  socket,
  snapshot,
  connected
}: {
  socket: React.MutableRefObject<AppSocket | null>;
  snapshot: RoomSnapshot | null;
  connected: boolean;
}) {
  const [nickname, setNickname] = useState(localStorage.getItem("boss.nickname") || "");
  const [avatar, setAvatar] = useState(localStorage.getItem("boss.avatar") || avatarOptions[0]);
  const [storedPlayerId] = useState(localStorage.getItem(`boss.player.${roomCode}`) || "");
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [playerId, setPlayerId] = useState("");
  const [playerStatus, setPlayerStatus] = useState<JoinResult["status"] | "">("");
  const [lastMessage, setLastMessage] = useState("");
  const [localScore, setLocalScore] = useState(0);
  const [swipeStart, setSwipeStart] = useState<{ x: number; y: number } | null>(null);

  const joined = Boolean(playerId);
  const canAct = joined && playerStatus === "active" && snapshot?.phase === "running";
  const isWechat = /MicroMessenger/i.test(navigator.userAgent);

  useEffect(() => {
    let alive = true;
    async function loadAuth() {
      const [configResponse, profileResponse] = await Promise.all([
        fetch(`/api/auth/config?room=${roomCode}`),
        fetch("/api/auth/me")
      ]);
      const nextConfig = (await configResponse.json()) as AuthConfig;
      const me = (await profileResponse.json()) as { authenticated: boolean; profile: AuthProfile | null };
      if (!alive) return;
      setAuthConfig(nextConfig);
      setProfile(me.profile);
      if (me.profile) {
        setNickname(me.profile.nickname);
        setAvatar(me.profile.avatar);
      }
      if (!nextConfig.mockAuth && !me.authenticated && isWechat) {
        window.location.href = nextConfig.loginUrl;
      }
    }
    loadAuth().catch(() => setLastMessage("微信授权配置读取失败"));
    return () => {
      alive = false;
    };
  }, [isWechat]);

  useEffect(() => {
    if (!socket.current || !connected || !authConfig || playerId || !storedPlayerId) return;
    if (!authConfig.mockAuth && !profile) return;
    socket.current.emit(
      "player:join",
      {
        roomCode,
        nickname: profile?.nickname || nickname || "微信玩家",
        avatar: profile?.avatar || avatar,
        existingPlayerId: storedPlayerId
      },
      (result) => {
        if ("error" in result) {
          setLastMessage(result.error);
          return;
        }
        setPlayerId(result.playerId);
        setPlayerStatus(result.status);
        setLocalScore(result.player.score);
        localStorage.setItem(`boss.player.${roomCode}`, result.playerId);
        setLastMessage(result.status === "active" ? "已恢复参战身份" : "已恢复观战身份");
      }
    );
  }, [authConfig, connected, storedPlayerId, playerId, profile, nickname, avatar, socket]);

  function join() {
    if (!socket.current) return;
    socket.current.emit("player:join", { roomCode, nickname: profile?.nickname || nickname, avatar: profile?.avatar || avatar }, (result) => {
      if ("error" in result) {
        setLastMessage(result.error);
        return;
      }
      setPlayerId(result.playerId);
      setPlayerStatus(result.status);
      setLocalScore(result.player.score);
      localStorage.setItem(`boss.player.${roomCode}`, result.playerId);
      localStorage.setItem("boss.nickname", nickname);
      localStorage.setItem("boss.avatar", avatar);
      setLastMessage(result.status === "active" ? "加入成功，等主持人开始" : "本轮已满，进入观战");
    });
  }

  function act(action: PlayerAction) {
    if (!socket.current || !playerId) return;
    socket.current.emit("player:action", { roomCode, playerId, action }, (result) => {
      if (!result.ok) {
        setLastMessage(result.message || "现在不能操作");
        return;
      }
      if (typeof result.score === "number") setLocalScore(result.score);
    });
  }

  function handleTouchEnd(event: React.TouchEvent<HTMLDivElement>) {
    if (!swipeStart) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - swipeStart.x;
    const dy = touch.clientY - swipeStart.y;
    setSwipeStart(null);
    if (Math.hypot(dx, dy) > 48) act("dodge");
  }

  if (!joined) {
    if (authConfig && !authConfig.mockAuth && !profile) {
      return (
        <main className="mobile-shell">
          <section className="join-panel">
            <p className="eyebrow">微信扫码进入 · {roomCode}</p>
            <h1>请用微信打开</h1>
            <p className="muted">
              正式模式需要通过大屏二维码进入微信网页授权。请返回现场大屏，用微信扫码加入本轮游戏。
            </p>
          </section>
        </main>
      );
    }

    return (
      <main className="mobile-shell">
        <section className="join-panel">
          <p className="eyebrow">扫码参战 · {roomCode}</p>
          <h1>打爆压力怪</h1>
          {profile ? (
            <div className="wechat-profile">
              <Avatar value={profile.avatar} />
              <div>
                <span>微信授权成功</span>
                <strong>{profile.nickname}</strong>
              </div>
            </div>
          ) : (
            <>
              <label>
                昵称
                <input value={nickname} maxLength={12} onChange={(event) => setNickname(event.target.value)} placeholder="输入昵称" />
              </label>
              <div className="avatar-picker">
                {avatarOptions.map((item) => (
                  <button
                    className={item === avatar ? "selected" : ""}
                    key={item}
                    type="button"
                    onClick={() => setAvatar(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </>
          )}
          <button className="primary-button" type="button" onClick={join} disabled={!connected}>
            <Smartphone />
            加入游戏
          </button>
          <p className="muted">
            {authConfig?.mockAuth ? "彩排模式：二维码会模拟微信入口，正式模式关闭 MOCK_AUTH 后走微信授权。" : "正式模式：玩家必须微信扫码授权后加入。"}
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="mobile-shell">
      <section
        className="controller-panel"
        onTouchStart={(event) => setSwipeStart({ x: event.touches[0].clientX, y: event.touches[0].clientY })}
        onTouchEnd={handleTouchEnd}
      >
        <div className="mobile-status">
          <div>
            <p className="eyebrow">{playerStatus === "active" ? "参战中" : "观战中"}</p>
            <h1>{snapshot?.phase === "running" ? "疯狂攻击" : phaseLabel(snapshot?.phase ?? "lobby")}</h1>
          </div>
          <strong>{snapshot?.remainingSeconds ?? 0}s</strong>
        </div>

        <div className="score-badge">
          <span>我的分数</span>
          <strong>{localScore}</strong>
        </div>

        <button className="attack-button" type="button" disabled={!canAct} onClick={() => act("attack")}>
          <Zap />
          点我攻击
        </button>

        <div className="action-row">
          <button type="button" disabled={!canAct} onClick={() => act("dodge")}>
            滑动躲避
          </button>
          <button type="button" disabled={!canAct} onClick={() => act("item")}>
            随机道具
          </button>
        </div>

        <TopThree entries={snapshot?.topThree ?? []} compact />
        <p className="mobile-message">{lastMessage || "向任意方向滑动也可以躲避 Boss 反击"}</p>
      </section>
    </main>
  );
}

function HostApp({
  socket,
  snapshot,
  connected
}: {
  socket: React.MutableRefObject<AppSocket | null>;
  snapshot: RoomSnapshot | null;
  connected: boolean;
}) {
  const [pin, setPin] = useState(localStorage.getItem("boss.hostPin") || "2468");
  const [roundSeconds, setRoundSeconds] = useState(snapshot?.roundSeconds ?? 75);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (snapshot) setRoundSeconds(snapshot.roundSeconds);
  }, [snapshot?.roundSeconds]);

  function command(commandName: "reset" | "start" | "pause" | "end") {
    if (!socket.current) return;
    localStorage.setItem("boss.hostPin", pin);
    socket.current.emit(
      "host:command",
      { roomCode, pin, command: commandName, roundSeconds },
      (result: HostCommandResult | { error: string }) => {
        if ("error" in result) setMessage(result.error);
        else setMessage(result.message);
      }
    );
  }

  const phase = snapshot?.phase ?? "lobby";
  const hasPlayers = Boolean(snapshot?.activePlayers);
  const canStart = connected && hasPlayers && phase !== "running";
  const canPause = connected && phase === "running";
  const canEnd = connected && (phase === "running" || phase === "paused");
  const canReset = connected;
  const hostScanUrl = joinUrl(snapshot ?? undefined);
  const isLocalScanUrl = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(hostScanUrl);

  return (
    <main className="host-shell">
      <section className="host-panel">
        <div className="screen-topbar">
          <div>
            <p className="eyebrow">主持人控制台 · {roomCode}</p>
            <h1>全场打Boss</h1>
          </div>
          <StatusPill icon={<Gamepad2 />} label={connected ? "已连接" : "重连中"} />
        </div>

        <div className="host-grid">
          <label>
            主持人口令
            <input value={pin} onChange={(event) => setPin(event.target.value)} />
          </label>
          <label>
            每局秒数
            <input
              type="number"
              min={30}
              max={120}
              value={roundSeconds}
              onChange={(event) => setRoundSeconds(Number(event.target.value))}
            />
          </label>
          <div className="host-stat">
            <span>玩家</span>
            <strong>
              {snapshot?.activePlayers ?? 0}/{snapshot?.maxPlayers ?? 50}
            </strong>
          </div>
          <div className="host-stat">
            <span>状态</span>
            <strong>{phaseLabel(snapshot?.phase ?? "lobby")}</strong>
          </div>
        </div>

        <div className="host-actions">
          <button type="button" disabled={!canStart} onClick={() => command("start")}>
            开始
          </button>
          <button type="button" disabled={!canPause} onClick={() => command("pause")}>
            暂停
          </button>
          <button type="button" disabled={!canEnd} onClick={() => command("end")}>
            结束
          </button>
          <button type="button" disabled={!canReset} onClick={() => command("reset")}>
            重置
          </button>
        </div>

        <TopThree entries={snapshot?.phase === "ended" ? snapshot.winnerSummary : snapshot?.topThree ?? []} final={snapshot?.phase === "ended"} />
        <div className={isLocalScanUrl ? "host-message warning" : "host-message"}>
          扫码地址：{hostScanUrl}
          {isLocalScanUrl ? "。正式现场请把 PUBLIC_BASE_URL 改成公网 HTTPS 域名。" : ""}
        </div>
        <p className="host-message">{message || "把大屏页投到现场屏幕，玩家扫码进入手机端。"}</p>
      </section>
    </main>
  );
}

function TopThree({ entries, final = false, compact = false }: { entries: LeaderboardEntry[]; final?: boolean; compact?: boolean }) {
  const placeholders = [0, 1, 2].map((index) => entries[index]);
  return (
    <section className={compact ? "top-three compact" : "top-three"}>
      <h2>
        <Trophy />
        {final ? "最终前三名" : "实时前三名"}
      </h2>
      <ol>
        {placeholders.map((entry, index) => (
          <li key={entry?.id ?? index} className={`rank-${index + 1}`}>
            <span className="rank-medal">{index === 0 ? <Crown /> : index + 1}</span>
            <Avatar value={entry?.avatar ?? "?"} />
            <span className="rank-name">{entry?.nickname ?? "等待玩家"}</span>
            <strong>{entry?.score ?? 0}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}

function MetricTile({
  icon,
  label,
  value,
  detail,
  tone
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  tone: "cyan" | "amber" | "red";
}) {
  return (
    <div className={`metric-tile tone-${tone}`}>
      <span className="metric-icon">{icon}</span>
      <span>{label}</span>
      <strong>{value}</strong>
      <em>{detail}</em>
    </div>
  );
}

function StatusPill({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="status-pill">
      {icon}
      {label}
    </span>
  );
}

function Avatar({ value }: { value: string }) {
  if (/^https?:\/\//.test(value)) {
    return <img className="rank-avatar avatar-image" src={value} alt="" referrerPolicy="no-referrer" />;
  }
  return <span className="rank-avatar">{value}</span>;
}

function phaseLabel(phase: string) {
  if (phase === "running") return "进行中";
  if (phase === "ended") return "已结束";
  if (phase === "paused") return "已暂停";
  if (phase === "countdown") return "倒计时";
  return "等待开始";
}

createRoot(document.getElementById("root")!).render(<App />);
