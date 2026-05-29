import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "../shared/types.js";
import { registerAuthRoutes } from "./auth.js";
import { config } from "./config.js";
import { GameRegistry } from "./game.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = Fastify({ logger: true });
const io = new Server<ClientToServerEvents, ServerToClientEvents>(app.server, {
  cors: {
    origin: true
  }
});

const registry = new GameRegistry({
  maxPlayers: config.maxPlayers,
  roundSeconds: config.roundSeconds,
  publicBaseUrl: config.publicBaseUrl
});

function broadcast(roomCode: string) {
  const room = registry.get(roomCode);
  io.to(room.snapshot().roomCode).emit("room:snapshot", room.snapshot());
}

app.get("/api/health", async () => ({
  ok: true,
  publicBaseUrl: config.publicBaseUrl,
  detectedLanIp: config.detectedLanIp,
  maxPlayers: config.maxPlayers,
  mockAuth: config.mockAuth,
  wechatReady: Boolean(config.wechatAppId && config.wechatAppSecret)
}));

registerAuthRoutes(app, config);

app.get("/api/rooms/:roomCode", async (request) => {
  const { roomCode } = request.params as { roomCode: string };
  return registry.get(roomCode).snapshot();
});

const clientDist = path.resolve(process.cwd(), "dist/client");
if (fs.existsSync(clientDist)) {
  app.register(fastifyStatic, {
    root: clientDist,
    wildcard: false
  });
}

app.setNotFoundHandler(async (_request, reply) => {
  if (!fs.existsSync(path.join(clientDist, "index.html"))) {
    return reply.code(404).send({
      error: "前端文件不存在。开发时请访问 Vite 地址 http://localhost:5173，生产前请先运行 npm run build。"
    });
  }
  return reply.sendFile("index.html");
});

io.on("connection", (socket) => {
  socket.on("room:watch", (roomCode) => {
    const room = registry.get(roomCode);
    const normalized = room.snapshot().roomCode;
    socket.join(normalized);
    socket.emit("room:snapshot", room.snapshot());
  });

  socket.on("player:join", (payload, ack) => {
    if (!payload || typeof payload.roomCode !== "string" || typeof payload.nickname !== "string") {
      ack({ error: "加入参数不正确" });
      return;
    }
    const room = registry.get(payload.roomCode);
    const result = room.join(payload.nickname, payload.avatar, payload.existingPlayerId);
    socket.join(result.room.roomCode);
    socket.data.playerId = result.playerId;
    socket.data.roomCode = result.room.roomCode;
    ack(result);
    broadcast(result.room.roomCode);
  });

  socket.on("player:action", (payload, ack) => {
    if (!payload || typeof payload.roomCode !== "string" || !["attack", "dodge", "item"].includes(payload.action)) {
      ack?.({ ok: false, message: "操作参数不正确" });
      return;
    }
    const socketPlayerId = socket.data.playerId as string | undefined;
    const socketRoomCode = socket.data.roomCode as string | undefined;
    if (!socketPlayerId || socketRoomCode !== registry.get(payload.roomCode).snapshot().roomCode || payload.playerId !== socketPlayerId) {
      ack?.({ ok: false, message: "玩家身份不匹配，请重新扫码进入" });
      return;
    }
    const room = registry.get(payload.roomCode);
    const result = room.applyAction(socketPlayerId, payload.action);
    ack?.(result);
    if (result.ok) broadcast(room.snapshot().roomCode);
  });

  socket.on("host:command", (payload, ack) => {
    const room = registry.get(payload.roomCode);
    if (payload.pin !== config.hostPin) {
      ack({ error: "主持人口令不正确" });
      return;
    }
    const result = room.command(payload.command, payload.roundSeconds);
    ack(result);
    broadcast(result.room.roomCode);
  });

  socket.on("disconnect", () => {
    const playerId = socket.data.playerId as string | undefined;
    const roomCode = socket.data.roomCode as string | undefined;
    if (!playerId || !roomCode) return;
    const room = registry.get(roomCode);
    room.disconnect(playerId);
    broadcast(roomCode);
  });
});

setInterval(() => {
  for (const room of registry.tickAll()) {
    io.to(room.snapshot().roomCode).emit("room:snapshot", room.snapshot());
  }
}, 500);

await app.listen({ port: config.port, host: "0.0.0.0" });
app.log.info(`Boss party game server listening on http://localhost:${config.port}`);
app.log.info(`Public player entry resolved to ${config.publicBaseUrl}`);
