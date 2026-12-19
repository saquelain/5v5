// Offline/practice host: runs the authoritative World in a Web Worker (TECH.md "The one important idea").
// The online host (packages/server) runs the same World in Node.
import { BLACKSITE, TICK_DT, World, type ClientMsg, type PlayerSnap, type ServerMsg } from "@echo/shared";

const world = new World(BLACKSITE, { practice: true });
let clientPlayerId = 0;

function post(msg: ServerMsg): void {
  (self as unknown as Worker).postMessage(msg); // DOM lib types; this runs in a worker
}

self.onmessage = (e: MessageEvent<ClientMsg>) => {
  const msg = e.data;
  if (msg.t === "join") {
    const p = world.addPlayer(msg.name, 0);
    clientPlayerId = p.id;
    post({ t: "welcome", id: p.id, tick: world.tick, mapName: world.map.name });
  } else if (msg.t === "input" && clientPlayerId) {
    world.queueInput(clientPlayerId, msg.input);
  }
};

// Fixed-rate tick with an accumulator, so timer jitter doesn't change the sim rate.
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc = Math.min(acc + (now - last) / 1000, 0.25);
  last = now;
  while (acc >= TICK_DT) {
    acc -= TICK_DT;
    world.step();
    const players: PlayerSnap[] = [];
    for (const p of world.players.values()) {
      players.push({ id: p.id, name: p.name, squad: p.squad, isBot: p.isBot, lastSeq: p.lastSeq, hp: p.hp, move: { ...p.move }, gun: structuredClone(p.gun) });
    }
    const targets = world.dummies.map((d) => ({ id: d.id, x: d.x, y: d.y, z: d.z, crouched: d.crouched, alive: d.alive, hp: d.hp }));
    post({ t: "snapshot", tick: world.tick, players, targets, events: world.drainEvents() });
  }
}, 4);
