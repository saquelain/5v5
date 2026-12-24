import {
  BOT,
  BOT_LEVELS,
  BOT_STYLE,
  BTN,
  BTN_ABILITY,
  BTN_COMBAT,
  BTN_INTERACT,
  MAP_EVENT,
  MATCH,
  PHANTOM,
  SLIDE,
  TICK_DT,
  WEAPONS,
  type BotLevel,
  type BotStyle,
  type SoundKind,
} from "../../constants.js";
import type { AABB, BoxGrid } from "../../math/aabb.js";
import { hash01 } from "../../math/ray.js";
import type { GameMap } from "../../map/types.js";
import { scanRadius } from "../abilities.js";
import { trace } from "../combat.js";
import { eyeHeight, type PlayerInput } from "../movement.js";
import { soundRadius } from "../sound.js";
import type { AlarmPing, AbilityEvent, SimPlayer, SoundEvent } from "../world.js";
import type { Match } from "../match.js";
import { coverDir, findPath, flatWalkable, nearestNode, type NavGraph } from "./nav.js";

/** Anything a bot can see as a person: a player or a phantom (it can't tell them apart until a ripple or a scan). */
export interface Body {
  id: number;
  squad: number;
  alive: boolean;
  move: { x: number; y: number; z: number; yaw: number; crouched: boolean };
}

export type ScanMark = Extract<AbilityEvent, { e: "scanMark" }>;

/** What the World shows a bot this tick: the same things a player could see and hear, nothing more. */
export interface BotView {
  map: GameMap;
  grid: BoxGrid;
  nav: NavGraph;
  tick: number;
  bodies: readonly Body[];
  /** Sounds since the bot last thought (real ones and phantom replays, unlabelled). */
  sounds: readonly SoundEvent[];
  /** Scan Pulse marks since last tick (each is only for its `owner`, like on a player's screen). */
  marks: readonly ScanMark[];
  squadOf(id: number): number | undefined;
  /**
   * The BLACKSITE match (B6a), or null. A bot reads only what a player's HUD shows: cores on the floor,
   * its own and its teammates' carried cores, how many cores enemies carry (not where), and the terminals.
   */
  match: Match | null;
  /**
   * B6b map events. `solids`: what blocks sight (the map plus sealed doors; default map.boxes). `blocked`: nav edges
   * a sealed door cuts (key from * nodes + to). `navEpoch` changes when doors do. `sight`: how far the bot can see
   * (short in a Power Failure). `alarm`: an Alarm Sweep is on. `pings`: alarm pings since last tick (everyone sees them).
   */
  solids?: readonly AABB[];
  blocked?: ReadonlySet<number> | null;
  navEpoch?: number;
  sight?: number;
  alarm?: boolean;
  pings?: readonly AlarmPing[];
}

export type BotState = "roam" | "investigate" | "fight" | "retreat" | "objective";

/** Objective roles (B6a): carry a core to the terminal, fetch one, escort a carrying teammate, ambush the terminal. */
export type BotRole = "carry" | "fetch" | "escort" | "ambush";

/**
 * Bot brain (B5a, GDD §10). A small state machine: roam → investigate (a sound) → fight (something seen)
 * → retreat (below 35 HP, once per life, to a node the threat can't see). B5b adds a personality
 * (BOT_STYLE numbers that bias each decision), cover points in fights, and Phantom / Scan Pulse use.
 * It produces one PlayerInput a tick, queued exactly like a client's, so bots obey every movement,
 * gun and ability rule. Deterministic: all randomness is hash01(id, tick, n).
 */
export interface BotBrain {
  level: BotLevel;
  style: BotStyle;
  state: BotState;
  seq: number;
  yaw: number;
  pitch: number;
  prevFire: boolean;
  // path following
  path: number[];
  pathI: number;
  goalX: number;
  goalY: number;
  goalZ: number;
  hasGoal: boolean;
  // fighting
  target: number;
  trackT: number;
  lostT: number;
  reaction: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  burstT: number;
  strafe: number;
  strafeT: number;
  // cover (B5b): rolled once per fight; the node, and where the enemy was when it was picked
  coverWanted: boolean;
  coverSearched: boolean;
  coverNode: number;
  coverFromX: number;
  coverFromZ: number;
  duckT: number;
  // hearing / investigating
  soundPri: number;
  soundAt: number;
  lookT: number;
  lookYaw: number;
  /** Set by the World when this bot is hurt: where the shot came from (-1 tick = none). */
  alertAt: number;
  alertX: number;
  alertY: number;
  alertZ: number;
  // retreat
  retreated: boolean;
  holdT: number;
  threatX: number;
  threatY: number;
  threatZ: number;
  // abilities (B5b)
  scanArmed: boolean;
  // objective (B6a)
  role: BotRole | null;
  /** Ticks until the objective is re-evaluated. */
  roleIn: number;
  /** Ambush spot near the terminal it was picked for. */
  ambushNode: number;
  ambushFor: number;
  // stuck detection
  stuckT: number;
  stuckX: number;
  stuckZ: number;
  stuckN: number;
  /** Phantom ids this bot has seen ripple or scanned: ignored from then on. */
  fakes: Set<number>;
  /** Lifetime counters for tests and tuning. */
  stats: { heard: number; retreats: number; covers: number; phantoms: number; scans: number; pings: number };
  /** The World's navEpoch this bot last planned with: when doors change, it re-plans (B6b). */
  navEpoch: number;
}

/** A style for bots added without one: spread by id so a squad isn't all the same. */
export function defaultStyle(id: number): BotStyle {
  const all: BotStyle[] = ["aggressive", "defensive", "patient", "opportunist", "chaotic"];
  return all[id % all.length]!;
}

export function newBrain(level: BotLevel = "normal", style: BotStyle = "opportunist"): BotBrain {
  return {
    level, style, state: "roam", seq: 0, yaw: Number.NaN, pitch: 0, prevFire: false,
    path: [], pathI: 0, goalX: 0, goalY: 0, goalZ: 0, hasGoal: false,
    target: 0, trackT: 0, lostT: 0, reaction: 0, lastX: 0, lastY: 0, lastZ: 0, burstT: 0, strafe: 1, strafeT: 0,
    coverWanted: false, coverSearched: false, coverNode: -1, coverFromX: 0, coverFromZ: 0, duckT: 0,
    soundPri: 0, soundAt: -1, lookT: 0, lookYaw: 0, alertAt: -1, alertX: 0, alertY: 0, alertZ: 0,
    retreated: false, holdT: 0, threatX: 0, threatY: 0, threatZ: 0,
    scanArmed: false, role: null, roleIn: 0, ambushNode: -1, ambushFor: -1,
    stuckT: 0, stuckX: 0, stuckZ: 0, stuckN: 0,
    fakes: new Set(), stats: { heard: 0, retreats: 0, covers: 0, phantoms: 0, scans: 0, pings: 0 },
    navEpoch: 0,
  };
}

/** A new life: forget everything but the difficulty, the personality, the input seq and the lifetime counters. */
export function resetBrain(b: BotBrain): void {
  const { level, style, seq, stats } = b;
  Object.assign(b, newBrain(level, style), { seq, stats });
}

const SOUND_RANK: Record<SoundKind, number> = { shot: 3, land: 2, step: 1, reload: 1, hum: 3, slide: 2 };
/** Rank given to a hit from an unseen shooter or a scanned footstep, and to "where I last saw my target". */
const RANK_HURT = 4;
const RANK_LOST = 5;
/** Half cover: crouched it hides this high, standing it shoots from this high. */
const COVER_HIDE_Y = 0.95;
const COVER_PEEK_Y = 1.5;
const DUCK_UP = 1.4;
/** Rays the retreat search may cast (~5 µs each), once per retreat. */
const RETREAT_RAYS = 400;
const DUCK_DOWN = 0.9;

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Yaw that faces (dx, dz) with the movement convention forward = (-sin yaw, -cos yaw). */
function yawToward(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

function chestY(o: Body): number {
  return o.move.y + (o.move.crouched ? 0.75 : 1.15);
}

function canSee(solids: readonly AABB[], ex: number, ey: number, ez: number, tx: number, ty: number, tz: number): boolean {
  const dx = tx - ex;
  const dy = ty - ey;
  const dz = tz - ez;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-3) return true;
  const r = trace(solids, [], -1, ex, ey, ez, dx / d, dy / d, dz / d, d);
  return r.t >= d - 0.05;
}

/** Plan a path from where the bot stands to (x, y, z). An unreachable goal leaves an empty path. */
function goTo(p: SimPlayer, b: BotBrain, v: BotView, x: number, y: number, z: number): void {
  b.goalX = x;
  b.goalY = y;
  b.goalZ = z;
  b.hasGoal = true;
  const from = nearestNode(v.nav, p.move.x, p.move.y, p.move.z, v.grid);
  const to = nearestNode(v.nav, x, y, z);
  b.path = findPath(v.nav, from, to, v.blocked) ?? [];
  b.pathI = 0;
}

function setState(b: BotBrain, s: BotState): void {
  if (b.state === s) return;
  b.state = s;
  b.hasGoal = false;
  b.path = [];
  b.lookT = 0;
  b.holdT = 0;
  b.coverNode = -1;
  b.coverSearched = false;
  b.scanArmed = false;
  b.role = null;
  b.roleIn = 0;
}

function investigate(p: SimPlayer, b: BotBrain, v: BotView, x: number, y: number, z: number, rank: number): void {
  const fresh = b.state !== "investigate";
  setState(b, "investigate");
  b.soundPri = rank;
  b.soundAt = v.tick;
  b.lookT = 0;
  goTo(p, b, v, x, y, z);
  // Scan Pulse on the way to a sound: it shows phantoms (known fakes from then on) and real steps
  if (fresh && rank <= SOUND_RANK.shot + BOT_STYLE[b.style].shotRank && p.abil.scanCharges > 0 && hash01(p.id, v.tick, 41) < BOT_STYLE[b.style].scan) b.scanArmed = true;
}

/** World-space direction to walk along the path (null = arrived or no path). Skips nodes it can walk straight past. */
function follow(p: SimPlayer, b: BotBrain, v: BotView): [number, number] | null {
  const m = p.move;
  const g = v.nav;
  while (b.pathI < b.path.length) {
    const n = b.path[b.pathI]!;
    if (Math.hypot(g.x[n]! - m.x, g.z[n]! - m.z) < 0.45 && Math.abs(g.y[n]! - m.y) < 0.9) b.pathI++;
    else break;
  }
  if (b.pathI >= b.path.length) return null;
  if ((v.tick + p.id) % 3 === 0 && m.onGround) {
    // string pulling: walk straight to the farthest of the next 5 nodes that's on this floor and in the clear
    for (let k = Math.min(b.pathI + 5, b.path.length - 1); k > b.pathI; k--) {
      let flat = true;
      for (let q = b.pathI; q <= k && flat; q++) flat = Math.abs(g.y[b.path[q]!]! - m.y) < 0.02;
      const n = b.path[k]!;
      if (flat && flatWalkable(v.grid, m.x, m.z, g.x[n]!, g.z[n]!, m.y)) {
        b.pathI = k;
        break;
      }
    }
  }
  const n = b.path[b.pathI]!;
  const dx = g.x[n]! - m.x;
  const dz = g.z[n]! - m.z;
  const d = Math.hypot(dx, dz);
  return d < 1e-4 ? null : [dx / d, dz / d];
}

/** Breadth-first over the graph from where the bot stands, up to `maxDepth` steps. */
function bfs(v: BotView, from: number, maxDepth: number, visit: (node: number, depth: number) => boolean): number {
  const depth = new Map<number, number>([[from, 0]]);
  const queue = [from];
  for (let qi = 0; qi < queue.length; qi++) {
    const c = queue[qi]!;
    const dc = depth.get(c)!;
    if (visit(c, dc)) return c;
    if (dc >= maxDepth) continue;
    for (const j of v.nav.edges[c]!) {
      if (v.blocked?.has(c * v.nav.x.length + j)) continue;
      if (!depth.has(j)) {
        depth.set(j, dc + 1);
        queue.push(j);
      }
    }
  }
  return -1;
}

/**
 * Nearest node (by path) that the threat can't see, searching up to ~25 m of path. Every node is a candidate
 * (the nearest hidden spots are often inside a doorway, far from any wall), so the ray budget is large:
 * it runs once per retreat. 80 rays ran out in the open yard before reaching the rooms (B5b).
 */
function coverFrom(p: SimPlayer, v: BotView, tx: number, ty: number, tz: number): number {
  const g = v.nav;
  const start = nearestNode(g, p.move.x, p.move.y, p.move.z, v.grid);
  if (start < 0) return -1;
  let checks = 0;
  let fallback = start;
  let fallbackD = 0;
  const eyeY = ty + 1.6;
  const found = bfs(v, start, 25, (c, dc) => {
    const away = Math.hypot(g.x[c]! - tx, g.z[c]! - tz);
    if (away > fallbackD) {
      fallbackD = away;
      fallback = c;
    }
    if (dc >= 3 && checks < RETREAT_RAYS) {
      checks++;
      return !canSee(v.solids ?? v.map.boxes, tx, eyeY, tz, g.x[c]!, g.y[c]! + 1.6, g.z[c]!);
    }
    return false;
  });
  return found >= 0 ? found : fallback;
}

/**
 * Half cover against an enemy at (tx, ty, tz), within ~8 m of path: the node's precomputed low cover faces
 * the enemy and its high side is open (nav.ts), then two rays confirm it for real: crouched, the enemy
 * can't see the bot; standing, the bot can shoot (Paull & Darken style annotated cover, TECH.md Sources).
 */
export function findCover(p: SimPlayer, v: BotView, tx: number, ty: number, tz: number): number {
  const g = v.nav;
  const start = nearestNode(g, p.move.x, p.move.y, p.move.z, v.grid);
  if (start < 0) return -1;
  let checks = 0;
  const eyeY = ty + 1.62;
  return bfs(v, start, 8, (c) => {
    const x = g.x[c]!;
    const y = g.y[c]!;
    const z = g.z[c]!;
    const d = coverDir(tx - x, tz - z);
    if (!(g.coverLow[c]! & (1 << d)) || g.coverHigh[c]! & (1 << d)) return false;
    if (Math.hypot(tx - x, tz - z) < 4 || checks >= 30) return false;
    checks++;
    return !canSee(v.solids ?? v.map.boxes, tx, eyeY, tz, x, y + COVER_HIDE_Y, z) && canSee(v.solids ?? v.map.boxes, tx, eyeY, tz, x, y + COVER_PEEK_Y, z);
  });
}

/** One input for this tick. The World queues it exactly like a client's input. */
export function botThink(p: SimPlayer, b: BotBrain, v: BotView): PlayerInput {
  const L = BOT_LEVELS[b.level];
  const S = BOT_STYLE[b.style];
  const m = p.move;
  const g = v.nav;
  const tick = v.tick;
  if (Number.isNaN(b.yaw)) {
    b.yaw = m.yaw;
    b.pitch = 0;
  }
  // doors sealed or opened (Lockdown): the old path may run into a door, so plan again; cover and ambush spots too
  if ((v.navEpoch ?? 0) !== b.navEpoch) {
    b.navEpoch = v.navEpoch ?? 0;
    if (b.hasGoal) goTo(p, b, v, b.goalX, b.goalY, b.goalZ);
    b.ambushFor = -1;
    b.coverNode = -1;
    b.coverSearched = false;
  }
  const ex = m.x;
  const ey = m.y + eyeHeight(m);
  const ez = m.z;
  let buttons = 0;
  let wantYaw = b.yaw;
  let wantPitch = 0;
  /** World-space direction to move in; converted to moveX/moveZ against the final yaw. */
  let dir: [number, number] | null = null;
  let strafe = 0;
  let forward = 0;

  // ---- scan marks (only this bot's): phantoms are known fakes from then on, steps are real
  let stepMark: ScanMark | null = null;
  for (const mk of v.marks) {
    if (mk.owner !== p.id) continue;
    if (mk.kind === "phantom") b.fakes.add(mk.id);
    else stepMark = mk;
  }

  // ---- sight, every 3rd tick, staggered by id
  let target: Body | null = null;
  if ((tick + p.id) % 3 === 0) {
    const sight = v.sight ?? BOT.viewDist;
    let best: number = sight;
    for (const o of v.bodies) {
      if (o === p || !o.alive || o.squad === p.squad || b.fakes.has(o.id)) continue;
      const dx = o.move.x - ex;
      const dz = o.move.z - ez;
      const dist = Math.hypot(dx, dz);
      const tracked = o.id === b.target && b.lostT === 0;
      const facing = (-Math.sin(b.yaw) * dx - Math.cos(b.yaw) * dz) / Math.max(dist, 1e-3);
      if (dist >= sight || (!tracked && facing < BOT.fovCos && dist > 4)) continue;
      // an enemy looking away counts as closer for a backstabber (its forward is (-sin yaw, -cos yaw))
      const away = -Math.sin(o.move.yaw) * dx - Math.cos(o.move.yaw) * dz > 0;
      const score = (tracked ? dist * 0.7 : dist) * (away ? 1 - S.backstab : 1);
      if (score >= best) continue;
      if (!canSee(v.solids ?? v.map.boxes, ex, ey, ez, o.move.x, chestY(o), o.move.z)) continue;
      best = score;
      target = o;
    }
    if (target) {
      if (target.id !== b.target) {
        b.target = target.id;
        b.trackT = 0;
        b.reaction = L.reaction[0] + (L.reaction[1] - L.reaction[0]) * hash01(p.id, tick, 11);
      }
      b.lostT = 0;
    } else if (b.target) {
      b.lostT += TICK_DT * 3;
      if (b.lostT > BOT.memory) b.target = 0;
    }
  } else if (b.target && b.lostT === 0) {
    for (const o of v.bodies) if (o.id === b.target && o.alive && !b.fakes.has(o.id)) target = o;
    if (!target) b.lostT = TICK_DT;
  }
  if (target) {
    b.lastX = target.move.x;
    b.lastY = target.move.y;
    b.lastZ = target.move.z;
  }

  // ---- hearing: enemy sounds in range (a phantom's replayed sounds sound real: only a scan tells)
  let heard: SoundEvent | null = null;
  let heardRank = 0;
  let heardD = Infinity;
  for (let i = 0; i < v.sounds.length; i++) {
    const s = v.sounds[i]!;
    if (s.owner === p.id || v.squadOf(s.owner) === p.squad) continue;
    const radius = soundRadius(s);
    const d = Math.hypot(s.x - m.x, s.y - m.y, s.z - m.z);
    if (d > radius) continue;
    b.stats.heard++;
    const rank = SOUND_RANK[s.kind] + (s.kind === "shot" ? S.shotRank : 0);
    if (rank > heardRank || (rank === heardRank && d < heardD)) {
      heard = s;
      heardRank = rank;
      heardD = d;
    }
  }

  let heardPing = false;
  for (const pg of v.pings ?? []) {
    if (pg.id === p.id || pg.squad === p.squad) continue;
    const d = Math.hypot(pg.x - m.x, pg.y - m.y, pg.z - m.z);
    if (d > MAP_EVENT.pingChase) continue;
    b.stats.pings++;
    if (SOUND_RANK.shot >= heardRank && d < heardD) {
      heard = { e: "sound", kind: "step", owner: pg.id, x: pg.x, y: pg.y, z: pg.z, quiet: false, weapon: null };
      heardRank = SOUND_RANK.shot;
      heardD = d;
      heardPing = true;
    }
  }

  // ---- state transitions
  const hurtNow = b.alertAt >= 0 && tick - b.alertAt <= 1;
  // in a match, sounds across the map don't pull bots off the objective (or it plays as a deathmatch)
  const inMatch = !!v.match && !v.match.over;
  if (!b.retreated && p.hp < BOT.retreatHp && (target || hurtNow)) {
    b.retreated = true;
    b.stats.retreats++;
    setState(b, "retreat");
    if (target) [b.threatX, b.threatY, b.threatZ] = [target.move.x, target.move.y, target.move.z];
    else [b.threatX, b.threatY, b.threatZ] = [b.alertX, b.alertY, b.alertZ];
    const c = coverFrom(p, v, b.threatX, b.threatY, b.threatZ);
    if (c >= 0) goTo(p, b, v, g.x[c]!, g.y[c]!, g.z[c]!);
    // the fake retreat (GDD §10): a phantom replays the last 6 s, i.e. the bot still coming in
    if (p.abil.phantomCharges > 0 && hash01(p.id, tick, 42) < S.fakeRetreat) {
      buttons |= BTN_ABILITY.PHANTOM;
      b.stats.phantoms++;
    }
  }
  if (p.move.carrying && b.state !== "retreat" && b.state !== "objective") setState(b, "objective");
  // a bot about to grab a core commits to it: 1.5 s of holding E beats chasing whoever shows up
  const grabbing = b.state === "objective" && b.role === "fetch" && Math.hypot(b.goalX - m.x, b.goalZ - m.z) < BOT.commitFetch && Math.abs(b.goalY - m.y) < 1.2;
  if (b.state === "objective" && (p.move.carrying || grabbing)) {
    // a carrier delivers: it shoots what it sees on the way, but doesn't stop to fight or chase sounds
  } else if (b.state !== "retreat") {
    const holding = b.state === "fight" && b.coverNode >= 0 && b.target !== 0; // ducked behind cover: still in the fight
    if (target) {
      if (b.state !== "fight") {
        setState(b, "fight");
        b.coverWanted = hash01(p.id, tick, 43) < S.cover;
      }
    } else if (b.state === "fight" && !holding && (!b.target || b.lostT > 0.3)) investigate(p, b, v, b.lastX, b.lastY, b.lastZ, RANK_LOST);
    else if (b.state === "fight" && holding && !b.target) investigate(p, b, v, b.lastX, b.lastY, b.lastZ, RANK_LOST);
    else if (hurtNow && b.state !== "fight") investigate(p, b, v, b.alertX, b.alertY, b.alertZ, RANK_HURT);
    else if (stepMark && b.state !== "fight" && (b.state !== "investigate" || Math.hypot(b.goalX - stepMark.x, b.goalZ - stepMark.z) > 2)) {
      investigate(p, b, v, stepMark.x, stepMark.y, stepMark.z, RANK_HURT);
    } else if (heard && b.state !== "fight" && (!inMatch || heardD < BOT.matchHearing || heardPing)) {
      const stale = tick - b.soundAt > BOT.soundStale / TICK_DT;
      if (b.state === "roam" || b.state === "objective" || heardRank >= b.soundPri || stale) investigate(p, b, v, heard.x, heard.y, heard.z, heardRank);
    }
  }

  const gun = p.gun;
  const def = WEAPONS[gun.loadout[gun.slot]];
  const mag = gun.mag[gun.slot];

  // ---- cover: once per fight, if this personality takes cover, look for half cover facing the enemy
  if (b.state === "fight" && target && b.coverWanted && !b.coverSearched) {
    b.coverSearched = true;
    const c = findCover(p, v, target.move.x, target.move.y, target.move.z);
    if (c >= 0) {
      b.coverNode = c;
      b.coverFromX = target.move.x;
      b.coverFromZ = target.move.z;
      b.duckT = 0;
      b.stats.covers++;
      goTo(p, b, v, g.x[c]!, g.y[c]!, g.z[c]!);
    }
  }
  // the enemy moved round the cover: give it up (and look again once)
  if (b.coverNode >= 0 && Math.hypot(b.lastX - b.coverFromX, b.lastZ - b.coverFromZ) > 6) {
    b.coverNode = -1;
    b.coverSearched = false;
  }
  const inCover = b.coverNode >= 0 && Math.hypot(g.x[b.coverNode]! - m.x, g.z[b.coverNode]! - m.z) < 0.5;
  let duck = false;
  if (inCover) {
    // pop up to shoot, duck to reload and between bursts
    b.duckT = (b.duckT + TICK_DT) % (DUCK_UP + DUCK_DOWN);
    duck = gun.reload > 0 || mag === 0 || b.duckT >= DUCK_UP;
    // B16i: bots don't slide: arriving at a sprint they slow first (a slide would carry them 5 m past the cover)
    if (duck && (m.crouched || Math.hypot(m.vx, m.vz) < SLIDE.minSpeed)) buttons |= BTN.CROUCH;
  }

  // ---- aim and shoot whatever is in sight (fight, or a cornered retreat)
  const shootBack = target && (b.state === "fight" || b.state === "objective" || Math.hypot(target.move.x - ex, target.move.z - ez) < 10);
  if (target && shootBack) {
    b.trackT += TICK_DT;
    b.reaction -= TICK_DT;
    const dx = target.move.x - ex;
    const dz = target.move.z - ez;
    const dist = Math.hypot(dx, dz);
    const err = Math.max(L.aimErrorMin, L.aimErrorStart - ((L.aimErrorStart - L.aimErrorMin) * b.trackT) / L.aimSettle);
    const slow = tick >> 3; // the error drifts every 8 ticks, not every tick
    wantYaw = yawToward(dx, dz) + (hash01(p.id, slow, 1) - 0.5) * 2 * err;
    wantPitch = Math.atan2(chestY(target) - ey, dist) + (hash01(p.id, slow, 2) - 0.5) * err;
    const onTarget = Math.abs(wrapAngle(wantYaw - b.yaw)) < 0.12;
    if (b.reaction <= 0 && onTarget && !duck) {
      b.burstT += TICK_DT;
      const cycle = BOT.burstOn + BOT.burstOff;
      if (b.burstT % cycle < BOT.burstOn || !def.auto) buttons |= BTN_COMBAT.FIRE;
    }
    if (!def.auto && b.prevFire) buttons &= ~BTN_COMBAT.FIRE; // semi-auto: a fresh press per shot
    if (b.prevFire && mag === 0) buttons &= ~BTN_COMBAT.FIRE; // release so the next press reloads
    if (b.state === "fight" && b.coverNode < 0) {
      b.strafeT -= TICK_DT;
      if (b.strafeT <= 0) {
        b.strafeT = BOT.strafeEvery * (0.6 + 0.8 * hash01(p.id, tick, 3));
        b.strafe = hash01(p.id, tick, 4) < 0.5 ? -1 : 1;
        if (hash01(p.id, tick, 44) < S.jumpy) buttons |= BTN.JUMP;
      }
      strafe = b.strafe;
      forward = dist > S.push ? 1 : 0;
    }
  } else if (b.state === "fight" && b.coverNode >= 0) {
    // ducked behind cover: keep the gun on where the enemy was
    wantYaw = yawToward(b.lastX - ex, b.lastZ - ez);
  }

  // ---- move
  // B12 Vent Purge coming or running: a bot in the vent zone gets out first (shooting on the way), whatever its state
  const mt = v.match;
  if (mt && !mt.over && mt.ventOn && mt.inVent(m.x, m.y + 0.5, m.z)) {
    const out = (x: number, y: number, z: number): boolean => !mt.inVent(x, y + 0.5, z);
    if (!b.hasGoal || !b.path.length || !out(b.goalX, b.goalY, b.goalZ)) {
      const from = nearestNode(g, m.x, m.y, m.z, v.grid);
      const exit = from >= 0 ? bfs(v, from, 80, (c) => out(g.x[c]!, g.y[c]!, g.z[c]!)) : -1;
      if (exit >= 0) goTo(p, b, v, g.x[exit]!, g.y[exit]!, g.z[exit]!);
    }
    dir = follow(p, b, v);
    strafe = 0;
    forward = 0;
    if (dir && !shootBack) wantYaw = yawToward(dir[0], dir[1]);
    if (dir && !p.move.carrying && !shootBack) buttons |= BTN.SPRINT;
  } else if (b.state === "fight" && b.coverNode >= 0 && !inCover) {
    dir = follow(p, b, v); // run to the cover point, shooting on the way
  } else if (b.state === "retreat") {
    dir = follow(p, b, v);
    if (dir) {
      if (!shootBack) wantYaw = yawToward(dir[0], dir[1]);
      if (!shootBack) buttons |= BTN.SPRINT;
    } else {
      // in cover: face the way the threat would come, reload, then go back in
      b.holdT += TICK_DT;
      if (!shootBack) wantYaw = yawToward(b.threatX - m.x, b.threatZ - m.z);
      if (mag < def.mag && gun.reload === 0 && !(gun.prevButtons & BTN_COMBAT.RELOAD)) buttons |= BTN_COMBAT.RELOAD;
      if (b.holdT > BOT.retreatHold * S.hold && gun.reload === 0) {
        if (p.move.carrying) setState(b, "objective");
        else if (v.match && !v.match.over) setState(b, "roam"); // back to the objective (or roaming, by personality)
        else investigate(p, b, v, b.threatX, b.threatY, b.threatZ, RANK_HURT);
      }
    }
  } else if (b.state === "investigate" && v.match && !v.match.over && tick - b.soundAt > BOT.matchInvestigate / TICK_DT) {
    setState(b, "roam"); // in a match, a look is short: then back to the objective
  } else if (b.state === "investigate") {
    dir = follow(p, b, v);
    const toGoal = Math.hypot(b.goalX - m.x, b.goalZ - m.z);
    // B10a: a SPECTRE scans from further out; a WRAITH's F is Silent Run, used for the last 12 m of the approach
    const reach = scanRadius(p.abil.character) || 14;
    if (b.scanArmed && toGoal < reach - 2) {
      buttons |= BTN_ABILITY.SCAN;
      b.scanArmed = false;
      b.stats.scans++;
    }
    if (dir) {
      wantYaw = yawToward(dir[0], dir[1]);
      // close in quietly (walking steps can't be heard past 4 m); easy bots and loud personalities just run in
      if ((S.quiet && b.level !== "easy" && toGoal < BOT.quietApproach) || S.roamWalk) buttons |= BTN.WALK;
    } else {
      if (b.lookT === 0) b.lookYaw = yawToward(b.goalX - m.x, b.goalZ - m.z);
      b.lookT += TICK_DT;
      wantYaw = b.lookYaw + Math.sin(b.lookT * 2.2) * 1.3;
      if (b.lookT > BOT.lookAround * S.look) setState(b, "roam");
    }
  } else if (b.state === "objective") {
    const r = objective(p, b, v);
    dir = r.dir;
    buttons |= r.buttons;
    if (r.yaw !== null && !shootBack) wantYaw = r.yaw;
  } else if (b.state === "roam") {
    // in a match, the personality decides how often a free bot plays the objective instead of roaming
    if (!b.hasGoal && v.match && !v.match.over && hash01(p.id, tick, 24) < BOT.matchObjective + (1 - BOT.matchObjective) * S.objective) setState(b, "objective");
    else if (!b.hasGoal) pickRoamGoal(p, b, v);
    dir = follow(p, b, v);
    if (dir) {
      wantYaw = yawToward(dir[0], dir[1]);
      if (S.roamWalk) buttons |= BTN.WALK;
    } else {
      // arrived: watch the area for a while (long for defensive and patient bots), then move on
      if (b.lookT === 0) b.lookYaw = b.yaw;
      b.lookT += TICK_DT;
      wantYaw = b.lookYaw + Math.sin(b.lookT * 1.6) * 1.2;
      if (b.lookT > BOT.lookAround * S.look * 0.6) {
        b.hasGoal = false;
        b.lookT = 0;
      }
    }
  }
  if (b.state !== "fight" && !target && mag < def.mag * 0.4 && gun.reload === 0 && !(gun.prevButtons & BTN_COMBAT.RELOAD)) buttons |= BTN_COMBAT.RELOAD;
  // a chaotic bot throws a phantom now and then while it moves about
  if (S.phantomPerMin > 0 && dir && !target && p.abil.phantomCharges > 0 && p.abil.history.size >= PHANTOM.seconds / TICK_DT && hash01(p.id, tick, 45) < (S.phantomPerMin / 60) * TICK_DT) {
    buttons |= BTN_ABILITY.PHANTOM;
    b.stats.phantoms++;
  }

  // B10a: a GHOST's Long Phantom peels away now and then (about once in 2 s of its life)
  if (p.abil.peelable && hash01(p.id, tick, 46) < 0.5 * TICK_DT) buttons |= BTN_ABILITY.PHANTOM;

  // ---- stuck check (every second): re-plan, then jump, then give up on the goal
  const moving = dir !== null || strafe !== 0 || forward !== 0;
  if (moving) {
    b.stuckT += TICK_DT;
    if (b.stuckT >= 1) {
      if (Math.hypot(m.x - b.stuckX, m.z - b.stuckZ) < 0.4) {
        b.stuckN++;
        if (b.stuckN >= 2) buttons |= BTN.JUMP;
        if (b.hasGoal && b.stuckN < 4) goTo(p, b, v, b.goalX, b.goalY, b.goalZ);
        else if (b.stuckN >= 4 && b.state !== "fight") setState(b, "roam");
        else if (b.stuckN >= 4) b.coverNode = -1;
      } else b.stuckN = 0;
      b.stuckT = 0;
      b.stuckX = m.x;
      b.stuckZ = m.z;
    }
  }

  // ---- turn toward the wanted view at a limited rate (bots can't snap)
  const maxTurn = BOT.turnRate * TICK_DT;
  const dyaw = wrapAngle(wantYaw - b.yaw);
  b.yaw = wrapAngle(b.yaw + Math.max(-maxTurn, Math.min(maxTurn, dyaw)));
  b.pitch += Math.max(-maxTurn, Math.min(maxTurn, wantPitch - b.pitch));

  // world direction → stick input relative to where the bot looks
  let moveX = strafe;
  let moveZ = forward;
  if (dir) {
    const sin = Math.sin(b.yaw);
    const cos = Math.cos(b.yaw);
    moveZ = dir[0] * -sin + dir[1] * -cos;
    moveX = dir[0] * cos + dir[1] * -sin;
    // sprint only works going forward; a sideways retreat just runs
    if (moveZ < 0.7) buttons &= ~BTN.SPRINT;
  }
  if (v.alarm && S.quiet && b.state !== "fight") {
    buttons |= BTN.WALK;
    buttons &= ~BTN.SPRINT;
  }
  b.prevFire = (buttons & BTN_COMBAT.FIRE) !== 0;
  b.seq = Math.max(b.seq, p.lastSeq) + 1;
  return { seq: b.seq, moveX, moveZ, yaw: b.yaw, pitch: b.pitch, buttons, slot: 0 };
}

/**
 * Pick the bot's role from the match state, like CTF team AI (TECH.md Sources): carrying → the terminal;
 * a teammate carrying → escort it (or, by personality, go for the other core); a core on the floor → fetch it;
 * enemies carrying → ambush the terminal they must use. Returns where to go, or null (nothing to do: roam).
 */
function chooseRole(p: SimPlayer, b: BotBrain, v: BotView, mt: Match): { x: number; y: number; z: number } | null {
  if (mt.carried(p)) {
    b.role = "carry";
    return mt.activeTerminal;
  }
  const mates = mt.cores.filter((c) => c.state === "carried" && v.squadOf(c.carrier) === p.squad);
  // B12: while a Vent Purge is coming or running, a core in the vent zone isn't worth the walk
  const free = mt.cores.filter((c) => c.state !== "carried" && !(mt.ventOn && mt.inVent(c.x, c.y + 0.5, c.z)));
  const enemyCarries = mt.cores.some((c) => c.state === "carried" && v.squadOf(c.carrier) !== p.squad);
  const mateCore = mates[0];
  // stable per (bot, carried core): no flip-flopping between escort and fetch every second
  if (mateCore && (free.length === 0 || hash01(p.id, mateCore.id, 47) < BOT_STYLE[b.style].escort)) {
    const mate = v.bodies.find((o) => o.id === mateCore.carrier);
    if (mate) {
      b.role = "escort";
      return mate.move;
    }
  }
  if (free.length) {
    let best = free[0]!;
    for (const c of free) if (Math.hypot(c.x - p.move.x, c.y - p.move.y, c.z - p.move.z) < Math.hypot(best.x - p.move.x, best.y - p.move.y, best.z - p.move.z)) best = c;
    b.role = "fetch";
    return best;
  }
  if (enemyCarries) {
    // the terminal they'll have to use when we get there
    const idx = mt.nextTerminal >= 0 && mt.terminalT < 8 ? mt.nextTerminal : mt.terminal;
    const n = ambushSpot(p, b, v, idx);
    if (n >= 0) {
      b.role = "ambush";
      return { x: v.nav.x[n]!, y: v.nav.y[n]!, z: v.nav.z[n]! };
    }
  }
  return null;
}

/** A node 5–9 steps from the terminal that can see it, picked per bot so a squad spreads out. */
function ambushSpot(p: SimPlayer, b: BotBrain, v: BotView, terminal: number): number {
  if (b.ambushFor === terminal && b.ambushNode >= 0) return b.ambushNode;
  const t = v.map.terminals[terminal]!;
  const g = v.nav;
  const start = nearestNode(g, t.x, t.y, t.z, v.grid);
  if (start < 0) return -1;
  const cands: number[] = [];
  bfs(v, start, 9, (c, d) => {
    if (d >= 5 && cands.length < 12 && canSee(v.solids ?? v.map.boxes, g.x[c]!, g.y[c]! + 1.62, g.z[c]!, t.x, t.y + 1, t.z)) cands.push(c);
    return false;
  });
  b.ambushFor = terminal;
  b.ambushNode = cands.length ? cands[Math.floor(hash01(p.id, terminal, 48) * cands.length)]! : start;
  return b.ambushNode;
}

/** One tick of the objective state: walk to the role's goal, then hold E / wait for the upload / watch. */
function objective(p: SimPlayer, b: BotBrain, v: BotView): { dir: [number, number] | null; buttons: number; yaw: number | null } {
  const out: { dir: [number, number] | null; buttons: number; yaw: number | null } = { dir: null, buttons: 0, yaw: null };
  const mt = v.match;
  if (!mt || mt.over) {
    setState(b, "roam");
    return out;
  }
  const m = p.move;
  if (b.roleIn-- <= 0) {
    b.roleIn = Math.round(1 / TICK_DT); // re-think once a second
    const goal = chooseRole(p, b, v, mt);
    if (!goal) {
      setState(b, "roam");
      return out;
    }
    // re-plan only when the goal moved (an escort follows a moving teammate)
    if (!b.hasGoal || Math.hypot(goal.x - b.goalX, goal.z - b.goalZ) > 1.5 || Math.abs(goal.y - b.goalY) > 1) goTo(p, b, v, goal.x, goal.y, goal.z);
  }
  const dx = b.goalX - m.x;
  const dz = b.goalZ - m.z;
  const toGoal = Math.hypot(dx, dz);
  const sameFloor = Math.abs(b.goalY - m.y) < 1.2;
  const reach = b.role === "escort" ? 3.5 : b.role === "fetch" ? MATCH.pickupRadius - 0.6 : b.role === "carry" ? MATCH.terminalRadius - 0.8 : 0.6;
  if (!(sameFloor && toGoal < reach)) {
    out.dir = follow(p, b, v);
    // the path ends at the nearest node: walk the last bit straight
    if (!out.dir && sameFloor && toGoal > 0.2) out.dir = [dx / toGoal, dz / toGoal];
  }
  if (out.dir) {
    out.yaw = yawToward(out.dir[0], out.dir[1]);
    b.lookT = 0;
  } else {
    if (b.role === "fetch") out.buttons |= BTN_INTERACT; // hold E on the core
    if (b.lookT === 0) {
      const t = mt.activeTerminal;
      // an ambusher watches the terminal; a carrier uploading watches away from it, for whoever comes
      b.lookYaw = b.role === "ambush" ? yawToward(t.x - m.x, t.z - m.z) : b.role === "carry" ? yawToward(m.x - t.x, m.z - t.z) : b.yaw;
    }
    b.lookT += TICK_DT;
    out.yaw = b.lookYaw + Math.sin(b.lookT * 1.6) * (b.role === "ambush" ? 0.6 : 1.2);
  }
  if (BOT_STYLE[b.style].roamWalk && b.role !== "carry") out.buttons |= BTN.WALK; // patient bots move quietly
  return out;
}

/** Somewhere worth walking to: a core site or terminal (share set by personality), otherwise any node on the map. */
function pickRoamGoal(p: SimPlayer, b: BotBrain, v: BotView): void {
  const pts = [...v.map.coreSites, ...v.map.terminals];
  const r = hash01(p.id, v.tick, 21);
  if (r < BOT_STYLE[b.style].objective && pts.length) {
    const q = pts[Math.floor(hash01(p.id, v.tick, 22) * pts.length)]!;
    goTo(p, b, v, q.x, q.y, q.z);
  } else {
    const n = Math.floor(hash01(p.id, v.tick, 23) * v.nav.x.length);
    goTo(p, b, v, v.nav.x[n]!, v.nav.y[n]!, v.nav.z[n]!);
  }
  b.lookT = 0;
  if (b.path.length === 0) b.hasGoal = false;
}
