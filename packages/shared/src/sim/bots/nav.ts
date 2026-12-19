import { PLAYER, TICK_DT } from "../../constants.js";
import type { AABB, BoxGrid } from "../../math/aabb.js";
import type { GameMap } from "../../map/types.js";
import { rayAABB } from "../../math/ray.js";
import { newMoveState, stepMovement, type PlayerInput } from "../movement.js";

/**
 * Bot navigation graph (B5a), built automatically from the map's boxes:
 * 1. one node per walkable surface per 1 m column (standing room checked against the real boxes);
 * 2. a directed edge to each node in the 8 neighbouring columns that the REAL movement code can walk to
 *    (flat ground: a sampled body sweep; stairs and ledges: stepMovement itself, tick by tick);
 * 3. keep only the strongly connected part that holds the first spawn, so every node can reach every other.
 * A grid graph suits bots that steer with player inputs, and building it from the movement code means
 * a path never asks for a move the player physically can't make. Sources: TECH.md (B5a).
 */
export interface NavGraph {
  readonly spacing: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  /** edges[i] = node ids reachable from i in one straight walk. */
  readonly edges: number[][];
  /** Column key → node ids standing in that column. */
  readonly cols: Map<number, number[]>;
  readonly ox: number;
  readonly oz: number;
  /**
   * Cover (B5b), bit d = something solid within COVER_REACH in direction d (d·45°, see coverDir):
   * `coverLow` at 0.9 m (hides a crouched body), `coverHigh` at 1.7 m (hides a standing head).
   * Low without high = half cover: crouch to hide, stand to shoot over it.
   */
  readonly coverLow: Uint8Array;
  readonly coverHigh: Uint8Array;
}

export const COVER_REACH = 1.2;
const COVER_DIRS: [number, number][] = Array.from({ length: 8 }, (_, d) => [Math.cos((d * Math.PI) / 4), Math.sin((d * Math.PI) / 4)]);

/** Which of the 8 cover directions points along (dx, dz). */
export function coverDir(dx: number, dz: number): number {
  return (((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 8) + 8) % 8);
}

const seg: AABB = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
/** Does a horizontal ray from (x, y, z) along (dx, dz) hit a box within len? */
function rayBlocked(grid: BoxGrid, x: number, y: number, z: number, dx: number, dz: number, len: number): boolean {
  seg.minX = Math.min(x, x + dx * len);
  seg.maxX = Math.max(x, x + dx * len);
  seg.minZ = Math.min(z, z + dz * len);
  seg.maxZ = Math.max(z, z + dz * len);
  seg.minY = y - 0.01;
  seg.maxY = y + 0.01;
  let hit = false;
  grid.forEachOverlap(seg, (b) => {
    if (!hit && rayAABB(x, y, z, dx, 0, dz, b, len)) hit = true;
  });
  return hit;
}

const tmp: AABB = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
function body(x: number, y: number, z: number, h: number): AABB {
  const r = PLAYER.radius;
  tmp.minX = x - r;
  tmp.maxX = x + r;
  tmp.minY = y;
  tmp.maxY = y + h;
  tmp.minZ = z - r;
  tmp.maxZ = z + r;
  return tmp;
}

function colKey(ix: number, iz: number): number {
  return (ix + 512) * 1024 + (iz + 512);
}

/** True if a standing player at height y walks the straight flat line a→b without touching a box or losing ground. */
export function flatWalkable(grid: BoxGrid, ax: number, az: number, bx: number, bz: number, y: number): boolean {
  const d = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(d / 0.25));
  for (let i = 0; i <= n; i++) {
    const px = ax + ((bx - ax) * i) / n;
    const pz = az + ((bz - az) * i) / n;
    if (grid.anyOverlap(body(px, y + 0.01, pz, PLAYER.heightStand))) return false;
    if (!grid.anyOverlap(body(px, y - 0.05, pz, 0.04))) return false; // ground under the feet
  }
  return true;
}

const walkInput: PlayerInput = { seq: 0, moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0, slot: 0 };

/** Walk a→b with the real movement code (run speed). True if it arrives on the ground at b. */
function simWalk(grid: BoxGrid, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const s = newMoveState(ax, ay, az);
  s.onGround = true;
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len;
  const uz = (bz - az) / len;
  for (let t = 0; t < 24; t++) {
    walkInput.yaw = Math.atan2(-(bx - s.x), -(bz - s.z));
    stepMovement(s, walkInput, grid, TICK_DT);
    // sliding along a wall means this isn't a straight walk
    if (Math.abs((s.x - ax) * uz - (s.z - az) * ux) > 0.3) return false;
    if (Math.hypot(bx - s.x, bz - s.z) < 0.2) return s.onGround && Math.abs(s.y - by) < 0.1;
  }
  return false;
}

export function buildNav(map: GameMap, grid: BoxGrid, spacing = 1): NavGraph {
  const b = map.bounds;
  const ox = b.minX + spacing / 2;
  const oz = b.minZ + spacing / 2;
  const nx = Math.floor((b.maxX - b.minX) / spacing);
  const nz = Math.floor((b.maxZ - b.minZ) / spacing);
  const X: number[] = [];
  const Y: number[] = [];
  const Z: number[] = [];
  const col: number[] = [];
  const probe: AABB = { minX: 0, minY: b.minY, minZ: 0, maxX: 0, maxY: b.maxY, maxZ: 0 };

  // 1. nodes: every box top under the column centre with standing room above it
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const x = ox + ix * spacing;
      const z = oz + iz * spacing;
      probe.minX = x - 0.01;
      probe.maxX = x + 0.01;
      probe.minZ = z - 0.01;
      probe.maxZ = z + 0.01;
      const tops = new Set<number>();
      grid.forEachOverlap(probe, (bx) => tops.add(bx.maxY));
      const seen = new Set<number>();
      for (const top of [...tops].sort((p, q) => p - q)) {
        // on stairs the footprint overlaps the next tread: stand where the movement code would put us
        let h = top;
        for (let k = 0; k < 4; k++) {
          let up = h;
          grid.forEachOverlap(body(x, h + 0.01, z, PLAYER.heightStand), (bx) => {
            if (bx.maxY - h <= PLAYER.stepHeight) up = Math.max(up, bx.maxY);
          });
          if (up === h) break;
          h = up;
        }
        if (seen.has(h) || grid.anyOverlap(body(x, h + 0.01, z, PLAYER.heightStand))) continue;
        seen.add(h);
        X.push(x);
        Y.push(h);
        Z.push(z);
        col.push(colKey(ix, iz));
      }
    }
  }
  const byCol = new Map<number, number[]>();
  col.forEach((k, i) => {
    let l = byCol.get(k);
    if (!l) byCol.set(k, (l = []));
    l.push(i);
  });

  // 2. edges, each checked with the movement rules
  const out: number[][] = X.map(() => []);
  for (let i = 0; i < X.length; i++) {
    const ix = Math.round((X[i]! - ox) / spacing);
    const iz = Math.round((Z[i]! - oz) / spacing);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0) continue;
        for (const j of byCol.get(colKey(ix + dx, iz + dz)) ?? []) {
          const dy = Y[j]! - Y[i]!;
          if (dy > 1.2 || dy < -1.2) continue;
          const ok =
            Math.abs(dy) < 0.01
              ? flatWalkable(grid, X[i]!, Z[i]!, X[j]!, Z[j]!, Y[i]!)
              : simWalk(grid, X[i]!, Y[i]!, Z[i]!, X[j]!, Y[j]!, Z[j]!);
          if (ok) out[i]!.push(j);
        }
      }
    }
  }

  // 3. strongly connected part holding the first spawn: reachable from it AND able to reach it
  const inc: number[][] = X.map(() => []);
  out.forEach((l, i) => l.forEach((j) => inc[j]!.push(i)));
  const sp = map.spawns[0]?.[0] ?? { x: 0, y: 0, z: 0 };
  let seed = -1;
  let best = Infinity;
  for (let i = 0; i < X.length; i++) {
    const d = Math.hypot(X[i]! - sp.x, (Y[i]! - sp.y) * 3, Z[i]! - sp.z);
    if (d < best) {
      best = d;
      seed = i;
    }
  }
  const reach = (adj: number[][]): Uint8Array => {
    const seen = new Uint8Array(X.length);
    if (seed < 0) return seen;
    const stack = [seed];
    seen[seed] = 1;
    while (stack.length) {
      for (const j of adj[stack.pop()!]!) {
        if (!seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    return seen;
  };
  const fwd = reach(out);
  const bwd = reach(inc);
  const remap = new Int32Array(X.length).fill(-1);
  let n = 0;
  for (let i = 0; i < X.length; i++) if (fwd[i] && bwd[i]) remap[i] = n++;

  const gx = new Float64Array(n);
  const gy = new Float64Array(n);
  const gz = new Float64Array(n);
  const edges: number[][] = [];
  const cols = new Map<number, number[]>();
  for (let i = 0; i < X.length; i++) {
    const k = remap[i]!;
    if (k < 0) continue;
    gx[k] = X[i]!;
    gy[k] = Y[i]!;
    gz[k] = Z[i]!;
    edges[k] = out[i]!.filter((j) => remap[j]! >= 0).map((j) => remap[j]!);
    let l = cols.get(col[i]!);
    if (!l) cols.set(col[i]!, (l = []));
    l.push(k);
  }
  const coverLow = new Uint8Array(n);
  const coverHigh = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    COVER_DIRS.forEach(([dx, dz], d) => {
      if (rayBlocked(grid, gx[k]!, gy[k]! + 0.9, gz[k]!, dx, dz, COVER_REACH)) coverLow[k]! |= 1 << d;
      if (rayBlocked(grid, gx[k]!, gy[k]! + 1.7, gz[k]!, dx, dz, COVER_REACH)) coverHigh[k]! |= 1 << d;
    });
  }
  return { spacing, x: gx, y: gy, z: gz, edges, cols, ox, oz, coverLow, coverHigh };
}

/** Graph is a pure function of the map: build once per map and share it across Worlds (tests build many). */
const cache = new WeakMap<GameMap, NavGraph>();
export function navFor(map: GameMap, grid: BoxGrid): NavGraph {
  let g = cache.get(map);
  if (!g) cache.set(map, (g = buildNav(map, grid)));
  return g;
}

/**
 * Nearest node to a position, preferring the surface the feet are on and a node it can walk straight to
 * (a pillar or wall can stand between a bot and the closest column). Pass `grid` to check that.
 */
export function nearestNode(g: NavGraph, x: number, y: number, z: number, grid?: BoxGrid): number {
  const ix = Math.round((x - g.ox) / g.spacing);
  const iz = Math.round((z - g.oz) / g.spacing);
  const cand: { i: number; d: number }[] = [];
  for (let r = 2; r <= 6 && cand.length === 0; r += 2) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        for (const i of g.cols.get(colKey(ix + dx, iz + dz)) ?? []) {
          const dy = g.y[i]! - y;
          // a node well above the feet is on another floor: heavily penalised
          cand.push({ i, d: Math.hypot(g.x[i]! - x, g.z[i]! - z) + Math.abs(dy) * (dy > 0.5 ? 8 : 2) });
        }
      }
    }
  }
  if (cand.length === 0) return -1;
  cand.sort((a, b) => a.d - b.d || a.i - b.i);
  if (grid) {
    for (const c of cand.slice(0, 8)) {
      const ny = g.y[c.i]!;
      if (Math.abs(ny - y) > 0.05 || flatWalkable(grid, x, z, g.x[c.i]!, g.z[c.i]!, ny)) return c.i;
    }
  }
  return cand[0]!.i;
}

/** Min-heap A*. Returns node ids from start to goal (inclusive), or null when unreachable. `blocked`: edges cut (from * nodes + to). */
export function findPath(g: NavGraph, start: number, goal: number, blocked?: ReadonlySet<number> | null): number[] | null {
  if (start < 0 || goal < 0) return null;
  if (start === goal) return [start];
  const n = g.x.length;
  const gs = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const heap: number[] = [];
  const f: number[] = [];
  const push = (id: number, fv: number): void => {
    heap.push(id);
    f.push(fv);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (f[p]! <= f[i]!) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      [f[p], f[i]] = [f[i]!, f[p]!];
      i = p;
    }
  };
  const pop = (): number => {
    const top = heap[0]!;
    const lastId = heap.pop()!;
    const lastF = f.pop()!;
    if (heap.length) {
      heap[0] = lastId;
      f[0] = lastF;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && f[l]! < f[m]!) m = l;
        if (r < heap.length && f[r]! < f[m]!) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        [f[m], f[i]] = [f[i]!, f[m]!];
        i = m;
      }
    }
    return top;
  };
  const h = (i: number): number => Math.hypot(g.x[i]! - g.x[goal]!, g.y[i]! - g.y[goal]!, g.z[i]! - g.z[goal]!);
  gs[start] = 0;
  push(start, h(start));
  while (heap.length) {
    const c = pop();
    if (c === goal) {
      const path = [c];
      let k = c;
      while (from[k]! >= 0) path.push((k = from[k]!));
      return path.reverse();
    }
    if (closed[c]) continue;
    closed[c] = 1;
    for (const j of g.edges[c]!) {
      if (blocked?.has(c * n + j)) continue; // a sealed door (B6b) cuts this edge
      const cost = gs[c]! + Math.hypot(g.x[j]! - g.x[c]!, g.y[j]! - g.y[c]!, g.z[j]! - g.z[c]!);
      if (cost < gs[j]!) {
        gs[j] = cost;
        from[j] = c;
        push(j, cost + h(j));
      }
    }
  }
  return null;
}
