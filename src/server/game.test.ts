import assert from "node:assert/strict";
import { GameRoom } from "./game.js";

const room = new GameRoom({
  roomCode: "TEST",
  maxPlayers: 50,
  roundSeconds: 60,
  publicBaseUrl: "http://localhost:5173"
});

const joined = Array.from({ length: 55 }, (_, index) => room.join(`玩家${index + 1}`));
assert.equal(joined.filter((entry) => entry.status === "active").length, 50);
assert.equal(joined.filter((entry) => entry.status === "spectator").length, 5);

let command = room.command("start", 60);
assert.equal(command.ok, true);
assert.equal(command.room.phase, "running");

for (const entry of joined.slice(0, 50)) {
  for (let i = 0; i < 3; i += 1) {
    room.applyAction(entry.playerId, "attack");
  }
}

const spectatorResult = room.applyAction(joined[54].playerId, "attack");
assert.equal(spectatorResult.ok, false);

command = room.command("end");
assert.equal(command.room.phase, "ended");
assert.equal(command.room.topThree.length, 3);
assert.deepEqual(
  command.room.topThree.map((entry) => entry.rank),
  [1, 2, 3]
);

command = room.command("reset", 75);
assert.equal(command.room.activePlayers, 0);
assert.equal(command.room.remainingSeconds, 75);

console.log("game tests passed");
