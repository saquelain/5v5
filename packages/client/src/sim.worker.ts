// Offline host: runs the authoritative World in a Web Worker (TECH.md "The one important idea").
// The online host (packages/server) runs the same World in Node.
import { BLACKSITE, MAPS, cleanMapId, cleanTarget, type MapId, LagQueue, ViewState, cleanLag, cleanPrimary, type WeaponId, TICK_DT, World, fillWithBots, seatHuman, snapshotFor, type BotLevel, type ClientMsg, type LocalMode, type ServerMsg } from "@echo/shared";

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

/** The last join, so a watcher's `enter` (B9a) and an automatic rematch know who and how. */
let joined: { mode: LocalMode; name: string; level: BotLevel; target: number; primary: WeaponId; map: MapId } | null = null;

/**
 * Skirmish (R1): a team deathmatch, you + 2 [BOT]s (blue) vs 3 [BOT]s (tan), first to the target (?target=, default 50).
 * Range and training: the B2 practice dummies, nobody shoots back.
 * B9a: a watcher (the menu) gets the match without a seat: every slot a [BOT], snapshots as to a spectator.
 */
function start(mode: LocalMode, name: string, level: BotLevel, target: number, watch: boolean, primary: WeaponId, mapId: MapId = "blacksite"): void {
  primary = mode === "tutorial" ? "carbine" : primary; // B11a: training teaches the carbine
  // B14a: the range and training are built round the Blacksite's dummies: only a skirmish takes the map pick
  const map = mode === "skirmish" ? MAPS[mapId] : BLACKSITE;
  joined = { mode, name, level, target, primary, map: mode === "skirmish" ? mapId : "blacksite" };
  const w = new World(map, { practice: mode !== "skirmish", match: mode === "skirmish", target });
  const me = watch ? null : w.addPlayer(name, 0, false, primary);
  if (mode === "skirmish") fillWithBots(w, level); // the same roster code as the server (B7a)
  world = w;
  clientPlayerId = me?.id ?? 0;
  view = new ViewState();
  post({ t: "welcome", id: clientPlayerId, tick: w.tick, mapName: w.map.name, map: joined.map, ...(watch ? { watching: true } : {}) });
}

/** B9a: the watcher takes a seat in the match on screen, in place of a [BOT] in team 0 (blue). */
function enter(primary?: WeaponId): void {
  if (!world || clientPlayerId || !joined) return;
  if (primary && joined.mode !== "tutorial") joined.primary = primary;
  clientPlayerId = seatHuman(world, joined.name, 0, joined.primary).id;
  post({ t: "welcome", id: clientPlayerId, tick: world.tick, mapName: world.map.name, map: joined.map, entered: true });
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
    start(msg.mode ?? "skirmish", msg.name, msg.bots ?? "normal", cleanTarget(msg.target), msg.watch === true, cleanPrimary(msg.primary), cleanMapId(msg.map));
  } else if (msg.t === "enter") {
    enter(msg.primary === undefined ? undefined : cleanPrimary(msg.primary));
  } else if (msg.t === "loadout") {
    const w = cleanPrimary(msg.primary); // B11a: kept for the next match too
    if (joined && joined.mode !== "tutorial") joined.primary = w;
    if (world && clientPlayerId && joined?.mode !== "tutorial") world.setPrimary(clientPlayerId, w);
  } else if (!world) {
    return;
  } else if (msg.t === "dev" && msg.cmd === "holdBots") {
    world.holdBots = msg.on === true; // test hook: bots stand still and hold fire (as on a dev server)
  } else if (msg.t === "dev" && msg.cmd === "endMatch") {
    world.match?.end(world); // the team ahead wins, level is a draw
  } else if (!clientPlayerId) {
    return; // the rest needs a seat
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
  } else if (msg.t === "dev" && msg.cmd === "frag") {
    // test hook (B13b): a kill with your current gun, through the real damage path (kill event, score row)
    const p = world.players.get(clientPlayerId);
    if (!p) return;
    let best: (typeof p) | null = null;
    let bestD = Infinity;
    for (const o of world.players.values()) {
      if (o === p || o.squad === p.squad || !o.alive) continue;
      const d = Math.hypot(o.move.x - p.move.x, o.move.z - p.move.z);
      if (d < bestD) [best, bestD] = [o, d];
    }
    if (best) {
      best.protectT = 0;
      world.damagePlayer(best, 999, p, p.gun.loadout[p.gun.slot], msg.head === true);
    }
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
    // B9a: a match that ends while you only watch restarts by itself (the menu never shows someone else's results)
    if (!clientPlayerId && world.match?.over && joined) {
      start(joined.mode, joined.name, joined.level, joined.target, true, joined.primary, joined.map);
      continue;
    }
    // the same per-viewer snapshot the server sends (B7a); postMessage clones it right away
    post(snapshotFor(world, clientPlayerId, world.drainEvents(), view));
  }
  if (lagOut) for (const m of lagOut.take(now)) (self as unknown as Worker).postMessage(m);
}, 4);
