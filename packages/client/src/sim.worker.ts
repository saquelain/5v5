// Offline host: runs the authoritative World in a Web Worker (TECH.md "The one important idea").
// The online host (packages/server) runs the same World in Node.
import { BLACKSITE, LagQueue, ViewState, cleanLag, TICK_DT, World, fillWithBots, snapshotFor, type BotLevel, type ClientMsg, type LocalMode, type MapEventKind, type ServerMsg } from "@echo/shared";

let world: World | null = null;
let clientPlayerId = 0;
let view = new ViewState();

/** B7c lag simulator (?lag=): both directions wait here; this thread isn't held up by rendering. */
let lagIn: LagQueue<ClientMsg> | null = null;
let lagOut: LagQueue<ServerMsg> | null = null;

function post(msg: ServerMsg): void {
  if (lagOut) lagOut.push(structuredClone(msg), performance.now()); // a snapshot points at live state: copy it now
  else (self as unknown as Worker).postMessage(msg); // DOM lib types; this runs in a worker
}

/** Skirmish (B3): you + a [BOT] teammate vs 3 [BOT] duos. Range: the B2 practice dummies, nobody shoots back. */
function start(mode: LocalMode, name: string, level: BotLevel, event?: MapEventKind): void {
  // skirmish = a BLACKSITE match (B6a); a new seed per match picks the core sites and terminal moves
  const w = new World(BLACKSITE, { practice: mode === "range", match: mode === "skirmish", seed: Math.floor(Math.random() * 1e9), ...(event ? { event } : {}) });
  const me = w.addPlayer(name, 0);
  if (mode === "skirmish") fillWithBots(w, level); // the same roster code as the server (B7a)
  world = w;
  clientPlayerId = me.id;
  view = new ViewState();
  post({ t: "welcome", id: me.id, tick: w.tick, mapName: w.map.name });
}

self.onmessage = (e: MessageEvent<ClientMsg>) => {
  const msg = e.data;
  if (msg.t === "join" && !lagIn) {
    const lag = cleanLag(msg.lag);
    if (lag) {
      lagIn = new LagQueue<ClientMsg>(lag, 11);
      lagOut = new LagQueue<ServerMsg>(lag, 23);
    }
  } else if (lagIn) {
    lagIn.push(msg, performance.now());
    return;
  }
  handle(msg);
};

function handle(msg: ClientMsg): void {
  if (msg.t === "ping") {
    post({ t: "pong", t0: msg.t0 }); // offline ping: ~0 ms (the lag simulator adds its own)
  } else if (msg.t === "join") {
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
  } else if (msg.t === "dev" && msg.cmd === "holdBots") {
    world.holdBots = msg.on === true; // test hook: bots stand still and hold fire (as on a dev server)
  } else if (msg.t === "dev" && msg.cmd === "endMatch") {
    if (world.match) world.match.timeLeft = 0; // the next step ends it on time
  }
}

// Fixed-rate tick with an accumulator, so timer jitter doesn't change the sim rate.
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  if (lagIn) for (const m of lagIn.take(now)) handle(m);
  acc = Math.min(acc + (now - last) / 1000, 0.25);
  last = now;
  while (world && acc >= TICK_DT) {
    acc -= TICK_DT;
    world.step();
    // the same per-viewer snapshot the server sends (B7a); postMessage clones it right away
    post(snapshotFor(world, clientPlayerId, world.drainEvents(), view));
  }
  if (lagOut) for (const m of lagOut.take(now)) (self as unknown as Worker).postMessage(m);
}, 4);
