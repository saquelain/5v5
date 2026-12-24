import { HITBOX } from "../constants.js";
import { aabb, type AABB } from "../math/aabb.js";
import { rayAABB } from "../math/ray.js";

export interface Target {
  id: number;
  kind: "dummy" | "player";
  x: number;
  y: number;
  z: number;
  crouched: boolean;
  alive: boolean;
}

export function hitboxes(t: Pick<Target, "x" | "y" | "z" | "crouched">): { head: AABB; body: AABB } {
  const bodyTop = t.crouched ? HITBOX.crouchBodyTop : HITBOX.standBodyTop;
  const headTop = t.crouched ? HITBOX.crouchHeadTop : HITBOX.standHeadTop;
  const b = HITBOX.bodyHalf;
  const h = HITBOX.headHalf;
  return {
    body: aabb(t.x - b, t.y, t.z - b, t.x + b, t.y + bodyTop, t.z + b),
    head: aabb(t.x - h, t.y + bodyTop, t.z - h, t.x + h, t.y + headTop, t.z + h),
  };
}

export interface TraceResult {
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  target: Target | null;
  head: boolean;
  /** 2026-12-24: a body hit below the hips (HITBOX.*LegTop): only the Longline cares (`legMult`). */
  leg: boolean;
}

/** Nearest hit along a ray: map geometry or a target's head/body. */
export function trace(
  boxes: readonly AABB[],
  targets: readonly Target[],
  ignoreId: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  range: number,
): TraceResult {
  let best = range;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (const b of boxes) {
    const h = rayAABB(ox, oy, oz, dx, dy, dz, b, best);
    if (h && h.t < best) {
      best = h.t;
      nx = h.nx;
      ny = h.ny;
      nz = h.nz;
    }
  }
  let target: Target | null = null;
  let head = false;
  let leg = false;
  for (const t of targets) {
    if (!t.alive || t.id === ignoreId) continue;
    const hb = hitboxes(t);
    const hh = rayAABB(ox, oy, oz, dx, dy, dz, hb.head, best);
    if (hh && hh.t < best) {
      best = hh.t;
      target = t;
      head = true;
      leg = false;
    }
    const bh = rayAABB(ox, oy, oz, dx, dy, dz, hb.body, best);
    if (bh && bh.t < best) {
      best = bh.t;
      target = t;
      head = false;
      leg = oy + dy * best - t.y < (t.crouched ? HITBOX.crouchLegTop : HITBOX.standLegTop);
    }
  }
  return { t: best, x: ox + dx * best, y: oy + dy * best, z: oz + dz * best, nx, ny, nz, target, head, leg };
}
