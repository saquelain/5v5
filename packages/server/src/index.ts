// B7 turns this into the WebSocket game server. For now it proves the shared World runs in Node unchanged.
import { BLACKSITE, TICK_DT, World } from "@echo/shared";

const world = new World(BLACKSITE);
const p = world.addPlayer("node-check", 0);
for (let i = 1; i <= 60; i++) {
  world.queueInput(p.id, { seq: i, moveX: 0, moveZ: 1, yaw: p.move.yaw, pitch: 0, buttons: 0, slot: 0 });
  world.step();
}
const m = p.move;
console.log(`[echo-server] World ran ${world.tick} ticks (${(world.tick * TICK_DT).toFixed(1)} s) in Node: player at (${m.x.toFixed(2)}, ${m.y.toFixed(2)}, ${m.z.toFixed(2)})`);
