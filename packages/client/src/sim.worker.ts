// Offline host: runs the authoritative World in a Web Worker (TECH.md "The one important idea").
// The online host (packages/server) runs the same World in Node.
import { BLACKSITE, BOT_STYLES, SQUADS, SQUAD_SIZE, TICK_DT, World, snapMatch, snapPhantom, snapPlayer, type BotLevel, type ClientMsg, type LocalMode, type MapEventKind, type ServerMsg } from "@echo/shared";

/** Placeholder bot names (original, not from any game). Every bot name gets the `[BOT]` tag in the sim. */
const BOT_NAMES = ["Kestrel", "Moth", "Rook", "Vane", "Sable", "Quill", "Ember", "Flint"];

let world: World | null = null;
let clientPlayerId = 0;

function post(msg: ServerMsg): void {
  (self as unknown as Worker).postMessage(msg); // DOM lib types; this runs in a worker
}

/** Skirmish (B3): you + a [BOT] teammate vs 3 [BOT] duos. Range: the B2 practice dummies, nobody shoots back. */
function start(mode: LocalMode, name: string, level: BotLevel, event?: MapEventKind): void {
  // skirmish = a BLACKSITE match (B6a); a new seed per match picks the core sites and terminal moves
  const w = new World(BLACKSITE, { practice: mode === "range", match: mode === "skirmish", seed: Math.floor(Math.random() * 1e9), ...(event ? { event } : {}) });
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
    start(msg.mode ?? "skirmish", msg.name, msg.bots ?? "normal", msg.event);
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
  } else if (msg.t === "dev" && msg.cmd === "teleport") {
    const p = world.players.get(clientPlayerId);
    if (p) Object.assign(p.move, { x: msg.x, y: msg.y, z: msg.z, vx: 0, vy: 0, vz: 0 });
  } else if (msg.t === "dev" && msg.cmd === "shield") {
    const p = world.players.get(clientPlayerId);
    if (p) p.protectT = 600; // test hook: spawn protection for 10 min (ends when you fire, like the real one)
  } else if (msg.t === "dev" && msg.cmd === "event") {
    world.match?.forceEvent(msg.kind, 1); // test hook: the event starts in 1 s
  } else if (msg.t === "dev" && msg.cmd === "endMatch") {
    if (world.match) world.match.timeLeft = 0; // the next step ends it on time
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
    const m = world.match;
    const players = [...world.players.values()].map((p) => snapPlayer(p, m)); // postMessage clones it right away
    const targets = world.dummies.map((d) => ({ id: d.id, x: d.x, y: d.y, z: d.z, crouched: d.crouched, alive: d.alive, hp: d.hp }));
    const phantoms = world.phantoms.map(snapPhantom);
    post({ t: "snapshot", tick: world.tick, players, phantoms, targets, match: m ? snapMatch(m) : null, events: world.drainEvents() });
  }
}, 4);
