import { io } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "../src/shared/types.js";

type SimSocket = ReturnType<typeof io<ServerToClientEvents, ClientToServerEvents>>;

const target = process.env.SIM_TARGET ?? "http://localhost:3001";
const roomCode = process.env.SIM_ROOM ?? "MAIN";
const playerCount = Number.parseInt(process.env.SIM_PLAYERS ?? "50", 10);
const pin = process.env.HOST_PIN ?? "2468";
const sockets: SimSocket[] = [];
const playerIds: string[] = [];

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectPlayer(index: number): Promise<void> {
  const socket = io(target);
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.on("connect", resolve);
    socket.on("connect_error", reject);
  });

  await new Promise<void>((resolve, reject) => {
    socket.emit("player:join", { roomCode, nickname: `测试玩家${index + 1}` }, (result) => {
      if ("error" in result) {
        reject(new Error(result.error));
        return;
      }
      if (result.status === "active") playerIds.push(result.playerId);
      resolve();
    });
  });
}

async function hostCommand(command: "reset" | "start" | "end") {
  const socket = io(target);
  await new Promise<void>((resolve, reject) => {
    socket.on("connect", resolve);
    socket.on("connect_error", reject);
  });
  await new Promise<void>((resolve, reject) => {
    socket.emit("host:command", { roomCode, pin, command, roundSeconds: 60 }, (result) => {
      socket.disconnect();
      if ("error" in result) {
        reject(new Error(result.error));
        return;
      }
      if (!result.ok) {
        reject(new Error(result.message));
        return;
      }
      resolve();
    });
  });
}

try {
  await hostCommand("reset");
  await Promise.all(Array.from({ length: playerCount }, (_, index) => connectPlayer(index)));
  await hostCommand("start");

  const endAt = Date.now() + 8000;
  while (Date.now() < endAt) {
    for (let index = 0; index < playerIds.length; index += 1) {
      const socket = sockets[index];
      const playerId = playerIds[index];
      const action = Math.random() > 0.9 ? "item" : Math.random() > 0.8 ? "dodge" : "attack";
      socket.emit("player:action", { roomCode, playerId, action });
    }
    await delay(180);
  }

  await hostCommand("end");
  console.log(`simulation passed: ${playerIds.length} active players joined and sent actions`);
} finally {
  for (const socket of sockets) socket.disconnect();
}
