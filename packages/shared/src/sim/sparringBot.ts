import { BTN, BTN_COMBAT, SPARRING_BOT as B, TICK_DT, WEAPONS } from "../constants.js";
import type { GameMap } from "../map/types.js";
import { hash01 } from "../math/ray.js";
import { trace } from "./combat.js";
import { eyeHeight, type PlayerInput } from "./movement.js";
import type { SimPlayer } from "./world.js";

/** Anything a bot can see as a person: a player or a phantom (it can't tell them apart until a ripple). */
export interface Body {
  id: number;
  squad: number;
  alive: boolean;
  move: { x: number; y: number; z: number; crouched: boolean };
}

/**
 * PLACEHOLDER sparring brain (B3) so the combat loop has someone to fight.
 * It walks a fixed patrol, shoots enemies it can SEE (same inputs as a human: no aimbot, no wallhack),
 * with a reaction delay and aim error that shrinks while it tracks. B5 replaces this with real bots
 * (nav graph, hearing, personalities). Deterministic: randomness comes from hash01(id, tick, n).
 */
export interface BotBrain {
  seq: number;
  /** Patrol waypoint index, -1 = pick the nearest. */
  wp: number;
  dir: 1 | -1;
  target: number;
  trackT: number;
  lostT: number;
  reaction: number;
  lastX: number;
  lastZ: number;
  burstT: number;
  strafe: number;
  strafeT: number;
  stuckT: number;
  stuckX: number;
  stuckZ: number;
  yaw: number;
  pitch: number;
  prevFire: boolean;
  /** Phantom ids this bot has seen ripple: ignored from then on. */
  fakes: Set<number>;
}

export function newBrain(): BotBrain {
  return {
    seq: 0, wp: -1, dir: 1, target: 0, trackT: 0, lostT: 0, reaction: 0, lastX: 0, lastZ: 0,
    burstT: 0, strafe: 1, strafeT: 0, stuckT: 0, stuckX: 0, stuckZ: 0, yaw: Number.NaN, pitch: 0, prevFire: false, fakes: new Set(),
  };
}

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

/** One input for this tick. The World queues it exactly like a client's input. */
export function botThink(p: SimPlayer, b: BotBrain, bodies: Iterable<Body>, map: GameMap, tick: number): PlayerInput {
  const m = p.move;
  if (Number.isNaN(b.yaw)) {
    b.yaw = m.yaw;
    b.pitch = 0;
  }
  const ex = m.x;
  const ey = m.y + eyeHeight(m);
  const ez = m.z;
  let buttons = 0;
  let moveX = 0;
  let moveZ = 0;
  let wantYaw = b.yaw;
  let wantPitch = 0;

  // ---- perception (sight only), every 3rd tick, staggered by id
  let target: Body | null = null;
  if ((tick + p.id) % 3 === 0) {
    let best: number = B.viewDist;
    for (const o of bodies) {
      if (o === p || !o.alive || o.squad === p.squad || b.fakes.has(o.id)) continue;
      const dx = o.move.x - ex;
      const dz = o.move.z - ez;
      const dist = Math.hypot(dx, dz);
      if (dist >= best) continue;
      const tracked = o.id === b.target && b.lostT === 0;
      const facing = (-Math.sin(b.yaw) * dx - Math.cos(b.yaw) * dz) / Math.max(dist, 1e-3);
      if (!tracked && facing < B.fovCos && dist > 4) continue;
      if (!canSee(map, ex, ey, ez, o.move.x, chestY(o), o.move.z)) continue;
      best = dist;
      target = o;
    }
    if (target) {
      if (target.id !== b.target) {
        b.target = target.id;
        b.trackT = 0;
        b.reaction = B.reaction[0] + (B.reaction[1] - B.reaction[0]) * hash01(p.id, tick, 11);
      }
      b.lostT = 0;
      b.lastX = target.move.x;
      b.lastZ = target.move.z;
    } else if (b.target) {
      b.lostT += TICK_DT * 3;
      if (b.lostT > B.memory) b.target = 0;
    }
  } else if (b.target && b.lostT === 0) {
    for (const o of bodies) if (o.id === b.target && o.alive && !b.fakes.has(o.id)) target = o;
    if (!target) b.lostT = TICK_DT;
  }

  const gun = p.gun;
  const def = WEAPONS[gun.loadout[gun.slot]];
  const mag = gun.mag[gun.slot];

  if (target) {
    // ---- fight: aim with error that shrinks while tracking, fire in bursts, strafe
    b.trackT += TICK_DT;
    b.reaction -= TICK_DT;
    const dx = target.move.x - ex;
    const dz = target.move.z - ez;
    const dist = Math.hypot(dx, dz);
    const err = Math.max(B.aimErrorMin, B.aimErrorStart - ((B.aimErrorStart - B.aimErrorMin) * b.trackT) / B.aimSettle);
    const slow = tick >> 3; // the error drifts every 8 ticks, not every tick
    wantYaw = yawToward(dx, dz) + (hash01(p.id, slow, 1) - 0.5) * 2 * err;
    wantPitch = Math.atan2(chestY(target) - ey, dist) + (hash01(p.id, slow, 2) - 0.5) * err;
    b.strafeT -= TICK_DT;
    if (b.strafeT <= 0) {
      b.strafeT = B.strafeEvery * (0.6 + 0.8 * hash01(p.id, tick, 3));
      b.strafe = hash01(p.id, tick, 4) < 0.5 ? -1 : 1;
    }
    moveX = b.strafe;
    moveZ = dist > 14 ? 1 : 0;
    const onTarget = Math.abs(wrapAngle(wantYaw - b.yaw)) < 0.12;
    if (b.reaction <= 0 && onTarget) {
      b.burstT += TICK_DT;
      const cycle = B.burstOn + B.burstOff;
      if (b.burstT % cycle < B.burstOn || !def.auto) buttons |= BTN_COMBAT.FIRE;
    }
    // semi-auto guns need a fresh press per shot
    if (!def.auto && b.prevFire) buttons &= ~BTN_COMBAT.FIRE;
    if (b.prevFire && mag === 0) buttons &= ~BTN_COMBAT.FIRE; // release so the next press reloads
  } else if (b.target && b.lostT > 0) {
    // ---- lost sight: go to where it was last seen
    const dx = b.lastX - m.x;
    const dz = b.lastZ - m.z;
    if (Math.hypot(dx, dz) > 1) {
      wantYaw = yawToward(dx, dz);
      moveZ = 1;
    }
  } else {
    // ---- patrol, back and forth along the squad's route
    const route = map.patrols[p.squad % map.patrols.length] ?? [];
    if (route.length > 0) {
      if (b.wp < 0 || b.wp >= route.length) {
        let bestD = Infinity;
        route.forEach((w, i) => {
          const d = Math.hypot(w.x - m.x, w.z - m.z);
          if (d < bestD) {
            bestD = d;
            b.wp = i;
          }
        });
      }
      const w = route[b.wp]!;
      if (Math.hypot(w.x - m.x, w.z - m.z) < 0.6) {
        if (b.wp + b.dir < 0 || b.wp + b.dir >= route.length) b.dir = b.dir === 1 ? -1 : 1;
        b.wp += b.dir;
      }
      const w2 = route[b.wp]!;
      wantYaw = yawToward(w2.x - m.x, w2.z - m.z);
      moveZ = 1;
    }
    if (mag < def.mag * 0.4 && gun.reload === 0 && !(gun.prevButtons & BTN_COMBAT.RELOAD)) buttons |= BTN_COMBAT.RELOAD;
  }

  // ---- stuck check (every second): jump, and skip to the next waypoint
  if (moveZ !== 0 || moveX !== 0) {
    b.stuckT += TICK_DT;
    if (b.stuckT >= 1) {
      if (Math.hypot(m.x - b.stuckX, m.z - b.stuckZ) < 0.5) {
        buttons |= BTN.JUMP;
        if (!target) b.wp = -1;
        if (b.target && !target) b.target = 0;
      }
      b.stuckT = 0;
      b.stuckX = m.x;
      b.stuckZ = m.z;
    }
  }

  // ---- turn toward the wanted view at a limited rate (bots can't snap)
  const maxTurn = B.turnRate * TICK_DT;
  const dyaw = wrapAngle(wantYaw - b.yaw);
  b.yaw = wrapAngle(b.yaw + Math.max(-maxTurn, Math.min(maxTurn, dyaw)));
  b.pitch += Math.max(-maxTurn, Math.min(maxTurn, wantPitch - b.pitch));
  b.prevFire = (buttons & BTN_COMBAT.FIRE) !== 0;
  b.seq = Math.max(b.seq, p.lastSeq) + 1;
  return { seq: b.seq, moveX, moveZ, yaw: b.yaw, pitch: b.pitch, buttons, slot: 0 };
}
