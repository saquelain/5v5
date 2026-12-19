// Offline host: runs the authoritative World in a Web Worker (TECH.md "The one important idea").
// The online host (packages/server) runs the same World in Node.
import { BLACKSITE, BOT_STYLES, SQUADS, SQUAD_SIZE, TICK_DT, World, snapPhantom, snapPlayer, type BotLevel, type ClientMsg, type LocalMode, type ServerMsg } from "@echo/shared";

/** Placeholder bot names (original, not from any game). Every bot name gets the `[BOT]` tag in the sim. */
const BOT_NAMES = ["Kestrel", "Moth", "Rook", "Vane", "Sable", "Quill", "Ember", "Flint"];

let world: World | null = null;
let clientPlayerId = 0;

function post(msg: ServerMsg): void {
  (self as unknown as Worker).postMessage(msg); // DOM lib types; this runs in a worker
}

/** Skirmish (B3): you + a [BOT] teammate vs 3 [BOT] duos. Range: the B2 practice dummies, nobody shoots back. */
function start(mode: LocalMode, name: string, level: BotLevel): void {
  const w = new World(BLACKSITE, { practice: mode === "range" });
  const me = w.addPlayer(name, 0);
  if (mode === "skirmish") {
    let n = 0;
    for (let squad = 0; squad < SQUADS; squad++) {
      for (let k = squad === 0 ? 1 : 0; k < SQUAD_SIZE; k++) {
        // every personality plays: one each, then round again (deterministic)
        w.addBot(BOT_NAMES[n % BOT_NAMES.length]!, squad, level, BOT_STYLES[n % BOT_STYLES.length]);
        n++;
      }
    }
  }
  world = w;
  clientPlayerId = me.id;
  post({ t: "welcome", id: me.id, tick: w.tick, mapName: w.map.name });
}

self.onmessage = (e: MessageEvent<ClientMsg>) => {
  const msg = e.data;
  if (msg.t === "join") {
    start(msg.mode ?? "skirmish", msg.name, msg.bots ?? "normal");
  } else if (!world || !clientPlayerId) {
    return;
  } else if (msg.t === "input") {
    world.queueInput(clientPlayerId, msg.input);
  } else if (msg.t === "dev" && msg.cmd === "die") {
    const p = world.players.get(clientPlayerId);
    if (p) {
      p.protectT = 0;
      world.damagePlayer(p, 9999, null, null, false);
    }
  }
};

// Fixed-rate tick with an accumulator, so timer jitter doesn't change the sim rate.
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc = Math.min(acc + (now - last) / 1000, 0.25);
  last = now;
  while (world && acc >= TICK_DT) {
    acc -= TICK_DT;
    world.step();
    const players = [...world.players.values()].map(snapPlayer); // postMessage clones it right away
    const targets = world.dummies.map((d) => ({ id: d.id, x: d.x, y: d.y, z: d.z, crouched: d.crouched, alive: d.alive, hp: d.hp }));
    const phantoms = world.phantoms.map(snapPhantom);
    post({ t: "snapshot", tick: world.tick, players, phantoms, targets, events: world.drainEvents() });
  }
}, 4);
