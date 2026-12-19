import { BOT, BOT_LEVELS, BTN, BTN_COMBAT, QUIET_STEP_RADIUS, SOUND, TICK_DT, WEAPONS, type BotLevel, type SoundKind } from "../../constants.js";
import type { BoxGrid } from "../../math/aabb.js";
import { hash01 } from "../../math/ray.js";
import type { GameMap } from "../../map/types.js";
import { trace } from "../combat.js";
import { eyeHeight, type PlayerInput } from "../movement.js";
import type { SimPlayer, SoundEvent } from "../world.js";
import { findPath, flatWalkable, nearestNode, type NavGraph } from "./nav.js";

/** Anything a bot can see as a person: a player or a phantom (it can't tell them apart until a ripple). */
export interface Body {
  id: number;
  squad: number;
  alive: boolean;
  move: { x: number; y: number; z: number; crouched: boolean };
}

/** What the World shows a bot this tick: the same things a player could see and hear, nothing more. */
export interface BotView {
  map: GameMap;
  grid: BoxGrid;
  nav: NavGraph;
  tick: number;
  bodies: readonly Body[];
  /** Sounds since the bot last thought (real ones, residual echoes and phantom replays, unlabelled except `echo`). */
  sounds: readonly SoundEvent[];
  squadOf(id: number): number | undefined;
}

export type BotState = "roam" | "investigate" | "fight" | "retreat";

/**
 * Bot brain (B5a, GDD §10). A small state machine: roam → investigate (a sound) → fight (something seen)
 * → retreat (below 35 HP, once per life, to a node the threat can't see). It produces one PlayerInput a
 * tick, queued exactly like a client's, so bots obey every movement and gun rule. Deterministic:
 * all randomness is hash01(id, tick, n).
 */
export interface BotBrain {
  level: BotLevel;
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
  // stuck detection
  stuckT: number;
  stuckX: number;
  stuckZ: number;
  stuckN: number;
  /** Phantom ids this bot has seen ripple: ignored from then on. */
  fakes: Set<number>;
  /** Counters for tests and the debug view: enemy sounds heard, echoes believed, echoes seen through. */
  stats: { heard: number; fooled: number; discerned: number; retreats: number };
}

export function newBrain(level: BotLevel = "normal"): BotBrain {
  return {
    level, state: "roam", seq: 0, yaw: Number.NaN, pitch: 0, prevFire: false,
    path: [], pathI: 0, goalX: 0, goalY: 0, goalZ: 0, hasGoal: false,
    target: 0, trackT: 0, lostT: 0, reaction: 0, lastX: 0, lastY: 0, lastZ: 0, burstT: 0, strafe: 1, strafeT: 0,
    soundPri: 0, soundAt: -1, lookT: 0, lookYaw: 0, alertAt: -1, alertX: 0, alertY: 0, alertZ: 0,
    retreated: false, holdT: 0, threatX: 0, threatY: 0, threatZ: 0,
    stuckT: 0, stuckX: 0, stuckZ: 0, stuckN: 0,
    fakes: new Set(), stats: { heard: 0, fooled: 0, discerned: 0, retreats: 0 },
  };
}

/** A new life: forget everything but the difficulty, the input seq and the lifetime counters. */
export function resetBrain(b: BotBrain): void {
  const { level, seq, stats } = b;
  Object.assign(b, newBrain(level), { seq, stats });
}

const SOUND_RANK: Record<SoundKind, number> = { shot: 3, land: 2, step: 1, reload: 1 };
/** Rank given to a hit from an unseen shooter, and to "where I last saw my target". */
const RANK_HURT = 4;
const RANK_LOST = 5;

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

function canSee(map: GameMap, ex: number, ey: number, ez: number, tx: number, ty: number, tz: number): boolean {
  const dx = tx - ex;
  const dy = ty - ey;
  const dz = tz - ez;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-3) return true;
  const r = trace(map.boxes, [], -1, ex, ey, ez, dx / d, dy / d, dz / d, d);
  return r.t >= d - 0.05;
}

/** Plan a path from where the bot stands to (x, y, z). An unreachable goal leaves an empty path. */
function goTo(p: SimPlayer, b: BotBrain, v: BotView, x: number, y: number, z: number): void {
  b.goalX = x;
  b.goalY = y;
  b.goalZ = z;
  b.hasGoal = true;
  const from = nearestNode(v.nav, p.move.x, p.move.y, p.move.z);
  const to = nearestNode(v.nav, x, y, z);
  b.path = findPath(v.nav, from, to) ?? [];
  b.pathI = 0;
}

function setState(b: BotBrain, s: BotState): void {
  if (b.state === s) return;
  b.state = s;
  b.hasGoal = false;
  b.path = [];
  b.lookT = 0;
  b.holdT = 0;
}

function investigate(p: SimPlayer, b: BotBrain, v: BotView, x: number, y: number, z: number, rank: number): void {
  setState(b, "investigate");
  b.soundPri = rank;
  b.soundAt = v.tick;
  b.lookT = 0;
  goTo(p, b, v, x, y, z);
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

/** Nearest node (by path) that the threat can't see, searching up to ~25 m of path. */
function coverFrom(p: SimPlayer, v: BotView, tx: number, ty: number, tz: number): number {
  const g = v.nav;
  const start = nearestNode(g, p.move.x, p.move.y, p.move.z);
  if (start < 0) return -1;
  const depth = new Map<number, number>([[start, 0]]);
  const queue = [start];
  let checks = 0;
  let fallback = start;
  let fallbackD = 0;
  const eyeY = ty + 1.6;
  for (let qi = 0; qi < queue.length; qi++) {
    const c = queue[qi]!;
    const dc = depth.get(c)!;
    const away = Math.hypot(g.x[c]! - tx, g.z[c]! - tz);
    if (away > fallbackD) {
      fallbackD = away;
      fallback = c;
    }
    if (dc >= 3 && dc % 2 === 1 && checks < 80) {
      checks++;
      if (!canSee(v.map, tx, eyeY, tz, g.x[c]!, g.y[c]! + 1.6, g.z[c]!)) return c;
    }
    if (dc >= 25) continue;
    for (const j of g.edges[c]!) {
      if (!depth.has(j)) {
        depth.set(j, dc + 1);
        queue.push(j);
      }
    }
  }
  return fallback;
}

/** One input for this tick. The World queues it exactly like a client's input. */
export function botThink(p: SimPlayer, b: BotBrain, v: BotView): PlayerInput {
  const L = BOT_LEVELS[b.level];
  const m = p.move;
  const tick = v.tick;
  if (Number.isNaN(b.yaw)) {
    b.yaw = m.yaw;
    b.pitch = 0;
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

  // ---- sight, every 3rd tick, staggered by id
  let target: Body | null = null;
  if ((tick + p.id) % 3 === 0) {
    let best: number = BOT.viewDist;
    for (const o of v.bodies) {
      if (o === p || !o.alive || o.squad === p.squad || b.fakes.has(o.id)) continue;
      const dx = o.move.x - ex;
      const dz = o.move.z - ez;
      const dist = Math.hypot(dx, dz);
      if (dist >= best) continue;
      const tracked = o.id === b.target && b.lostT === 0;
      const facing = (-Math.sin(b.yaw) * dx - Math.cos(b.yaw) * dz) / Math.max(dist, 1e-3);
      if (!tracked && facing < BOT.fovCos && dist > 4) continue;
      if (!canSee(v.map, ex, ey, ez, o.move.x, chestY(o), o.move.z)) continue;
      best = dist;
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

  // ---- hearing: enemy sounds in range. Echoes are believed unless the bot sees through them (difficulty).
  let heard: SoundEvent | null = null;
  let heardRank = 0;
  let heardD = Infinity;
  for (let i = 0; i < v.sounds.length; i++) {
    const s = v.sounds[i]!;
    if (s.owner === p.id || v.squadOf(s.owner) === p.squad) continue;
    const radius = s.quiet ? QUIET_STEP_RADIUS : s.echo ? SOUND[s.kind].echo : SOUND[s.kind].real;
    const d = Math.hypot(s.x - m.x, s.y - m.y, s.z - m.z);
    if (d > radius) continue;
    b.stats.heard++;
    if (s.echo) {
      if (hash01(p.id, tick, 31 + i) < L.discern) {
        b.stats.discerned++;
        continue;
      }
      b.stats.fooled++;
    }
    const rank = SOUND_RANK[s.kind];
    if (rank > heardRank || (rank === heardRank && d < heardD)) {
      heard = s;
      heardRank = rank;
      heardD = d;
    }
  }

  // ---- state transitions
  const hurtNow = b.alertAt >= 0 && tick - b.alertAt <= 1;
  if (!b.retreated && p.hp < BOT.retreatHp && (target || hurtNow)) {
    b.retreated = true;
    b.stats.retreats++;
    setState(b, "retreat");
    if (target) [b.threatX, b.threatY, b.threatZ] = [target.move.x, target.move.y, target.move.z];
    else [b.threatX, b.threatY, b.threatZ] = [b.alertX, b.alertY, b.alertZ];
    const c = coverFrom(p, v, b.threatX, b.threatY, b.threatZ);
    if (c >= 0) goTo(p, b, v, v.nav.x[c]!, v.nav.y[c]!, v.nav.z[c]!);
  }
  if (b.state !== "retreat") {
    if (target) setState(b, "fight");
    else if (b.state === "fight" && (!b.target || b.lostT > 0.3)) investigate(p, b, v, b.lastX, b.lastY, b.lastZ, RANK_LOST);
    else if (hurtNow && b.state !== "fight") investigate(p, b, v, b.alertX, b.alertY, b.alertZ, RANK_HURT);
    else if (heard && b.state !== "fight") {
      const stale = tick - b.soundAt > BOT.soundStale / TICK_DT;
      if (b.state === "roam" || heardRank >= b.soundPri || stale) investigate(p, b, v, heard.x, heard.y, heard.z, heardRank);
    }
  }

  const gun = p.gun;
  const def = WEAPONS[gun.loadout[gun.slot]];
  const mag = gun.mag[gun.slot];

  // ---- aim and shoot whatever is in sight (fight, or a cornered retreat)
  const shootBack = target && (b.state === "fight" || Math.hypot(target.move.x - ex, target.move.z - ez) < 10);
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
    if (b.reaction <= 0 && onTarget) {
      b.burstT += TICK_DT;
      const cycle = BOT.burstOn + BOT.burstOff;
      if (b.burstT % cycle < BOT.burstOn || !def.auto) buttons |= BTN_COMBAT.FIRE;
    }
    if (!def.auto && b.prevFire) buttons &= ~BTN_COMBAT.FIRE; // semi-auto: a fresh press per shot
    if (b.prevFire && mag === 0) buttons &= ~BTN_COMBAT.FIRE; // release so the next press reloads
    if (b.state === "fight") {
      b.strafeT -= TICK_DT;
      if (b.strafeT <= 0) {
        b.strafeT = BOT.strafeEvery * (0.6 + 0.8 * hash01(p.id, tick, 3));
        b.strafe = hash01(p.id, tick, 4) < 0.5 ? -1 : 1;
      }
      strafe = b.strafe;
      forward = dist > 14 ? 1 : 0;
    }
  }

  // ---- move
  if (b.state === "retreat") {
    dir = follow(p, b, v);
    if (dir) {
      if (!shootBack) wantYaw = yawToward(dir[0], dir[1]);
      if (!shootBack) buttons |= BTN.SPRINT;
    } else {
      // in cover: face the way the threat would come, reload, then go back in
      b.holdT += TICK_DT;
      if (!shootBack) wantYaw = yawToward(b.threatX - m.x, b.threatZ - m.z);
      if (mag < def.mag && gun.reload === 0 && !(gun.prevButtons & BTN_COMBAT.RELOAD)) buttons |= BTN_COMBAT.RELOAD;
      if (b.holdT > BOT.retreatHold && gun.reload === 0) investigate(p, b, v, b.threatX, b.threatY, b.threatZ, RANK_HURT);
    }
  } else if (b.state === "investigate") {
    dir = follow(p, b, v);
    if (dir) {
      wantYaw = yawToward(dir[0], dir[1]);
      // close in quietly (walking steps can't be heard past 4 m); easy bots just run in
      if (b.level !== "easy" && Math.hypot(b.goalX - m.x, b.goalZ - m.z) < BOT.quietApproach) buttons |= BTN.WALK;
    } else {
      if (b.lookT === 0) b.lookYaw = yawToward(b.goalX - m.x, b.goalZ - m.z);
      b.lookT += TICK_DT;
      wantYaw = b.lookYaw + Math.sin(b.lookT * 2.2) * 1.3;
      if (b.lookT > BOT.lookAround) setState(b, "roam");
    }
  } else if (b.state === "roam") {
    if (!b.hasGoal) pickRoamGoal(p, b, v);
    dir = follow(p, b, v);
    if (dir) wantYaw = yawToward(dir[0], dir[1]);
    else b.hasGoal = false;
  }
  if (b.state !== "fight" && !target && mag < def.mag * 0.4 && gun.reload === 0 && !(gun.prevButtons & BTN_COMBAT.RELOAD)) buttons |= BTN_COMBAT.RELOAD;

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
  b.prevFire = (buttons & BTN_COMBAT.FIRE) !== 0;
  b.seq = Math.max(b.seq, p.lastSeq) + 1;
  return { seq: b.seq, moveX, moveZ, yaw: b.yaw, pitch: b.pitch, buttons, slot: 0 };
}

/** Somewhere worth walking to: a core site or terminal half the time, otherwise any node on the map. */
function pickRoamGoal(p: SimPlayer, b: BotBrain, v: BotView): void {
  const pts = [...v.map.coreSites, ...v.map.terminals];
  const r = hash01(p.id, v.tick, 21);
  if (r < 0.5 && pts.length) {
    const q = pts[Math.floor(hash01(p.id, v.tick, 22) * pts.length)]!;
    goTo(p, b, v, q.x, q.y, q.z);
  } else {
    const n = Math.floor(hash01(p.id, v.tick, 23) * v.nav.x.length);
    goTo(p, b, v, v.nav.x[n]!, v.nav.y[n]!, v.nav.z[n]!);
  }
  if (b.path.length === 0) b.hasGoal = false;
}
