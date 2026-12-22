// B16a: ambient occlusion baked into the map's vertex colours at load (TECH.md "Look B16a"). Pure math, no WebGL,
// so it is unit-tested (packages/client/test/bake.test.ts). Real-time AO (SSAO) is too slow for low-end browsers;
// the level is static, so this costs nothing per frame.

export interface Box {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/** How far occluders count (m), and how dark full occlusion gets (0 = black, 1 = no AO). */
export const AO = { range: 1.6, floor: 0.22, rays: 16, cell: 2 };

type V3 = [number, number, number];

/** A fixed, evenly spread set of cosine-weighted directions around +Z (a golden-angle spiral). */
function hemisphere(k: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < k; i++) {
    const u = (i + 0.5) / k;
    const r = Math.sqrt(u);
    const a = i * 2.399963229728653; // golden angle
    out.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - u)]);
  }
  return out;
}

/** The ray set turned to face along an axis-aligned normal (the map is boxes: only 6 normals exist). */
function aligned(dirs: V3[], n: V3): V3[] {
  // pick two tangents perpendicular to n
  const t: V3 = Math.abs(n[1]) > 0.5 ? [1, 0, 0] : [0, 1, 0];
  const b: V3 = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  const t2: V3 = [b[1] * n[2] - b[2] * n[1], b[2] * n[0] - b[0] * n[2], b[0] * n[1] - b[1] * n[0]];
  return dirs.map(([x, y, z]) => [t2[0] * x + b[0] * y + n[0] * z, t2[1] * x + b[1] * y + n[1] * z, t2[2] * x + b[2] * y + n[2] * z]);
}

/** Distance along a ray to a box, or Infinity (slab test, origin outside or on the surface). Allocation-light: hot. */
function hit(ox: number, oy: number, oz: number, d: V3, b: Box, maxT: number): number {
  // inline the common case without allocating: x, then y, then z
  let t0 = 0;
  let t1 = maxT;
  const dx = d[0];
  if (dx > -1e-9 && dx < 1e-9) {
    if (ox < b.minX || ox > b.maxX) return Infinity;
  } else {
    let ta = (b.minX - ox) / dx;
    let tb = (b.maxX - ox) / dx;
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return Infinity;
  }
  const dy = d[1];
  if (dy > -1e-9 && dy < 1e-9) {
    if (oy < b.minY || oy > b.maxY) return Infinity;
  } else {
    let ta = (b.minY - oy) / dy;
    let tb = (b.maxY - oy) / dy;
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return Infinity;
  }
  const dz = d[2];
  if (dz > -1e-9 && dz < 1e-9) {
    if (oz < b.minZ || oz > b.maxZ) return Infinity;
  } else {
    let ta = (b.minZ - oz) / dz;
    let tb = (b.maxZ - oz) / dz;
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return Infinity;
  }
  return t0;
}

/** Boxes by 2 m cell, so a sample only tests the few boxes near it. */
export class Occluders {
  private readonly cells = new Map<string, number[]>();
  private readonly dirs = new Map<string, V3[]>();
  /** Candidate boxes for every sample in one cell (the lookup covers the cell plus the AO range). */
  private readonly cand = new Map<string, Box[]>();
  private readonly base = hemisphere(AO.rays);
  constructor(readonly boxes: readonly Box[]) {
    boxes.forEach((b, i) => {
      for (let x = Math.floor(b.minX / AO.cell); x <= Math.floor(b.maxX / AO.cell); x++)
        for (let y = Math.floor(b.minY / AO.cell); y <= Math.floor(b.maxY / AO.cell); y++)
          for (let z = Math.floor(b.minZ / AO.cell); z <= Math.floor(b.maxZ / AO.cell); z++) {
            const k = `${x},${y},${z}`;
            const l = this.cells.get(k);
            if (l) l.push(i);
            else this.cells.set(k, [i]);
          }
    });
  }

  private near(x: number, y: number, z: number, r = AO.range): number[] {
    const seen = new Set<number>();
    for (let cx = Math.floor((x - r) / AO.cell); cx <= Math.floor((x + r) / AO.cell); cx++)
      for (let cy = Math.floor((y - r) / AO.cell); cy <= Math.floor((y + r) / AO.cell); cy++)
        for (let cz = Math.floor((z - r) / AO.cell); cz <= Math.floor((z + r) / AO.cell); cz++)
          for (const i of this.cells.get(`${cx},${cy},${cz}`) ?? []) seen.add(i);
    return [...seen];
  }

  /** Whether a point is inside a box (a face buried in another box is never seen: skip it). */
  inside(x: number, y: number, z: number): boolean {
    for (const i of this.near(x, y, z)) {
      const b = this.boxes[i]!;
      if (x > b.minX && x < b.maxX && y > b.minY && y < b.maxY && z > b.minZ && z < b.maxZ) return true;
    }
    return false;
  }

  /**
   * Ambient light reaching a surface point (1 = open, AO.floor = fully enclosed): the share of a cosine-weighted
   * hemisphere of rays that escape within AO.range, a near hit counting more than a far one.
   */
  at(x: number, y: number, z: number, n: V3): number {
    const key = n.join();
    let dirs = this.dirs.get(key);
    if (!dirs) this.dirs.set(key, (dirs = aligned(this.base, n)));
    const ox = x + n[0] * 0.02;
    const oy = y + n[1] * 0.02;
    const oz = z + n[2] * 0.02;
    const C = 0.5; // cache cell (m): small, so each list holds only boxes that can matter
    const ix = Math.floor(ox / C);
    const iy = Math.floor(oy / C);
    const iz = Math.floor(oz / C);
    const ck = `${ix},${iy},${iz}`;
    let cand = this.cand.get(ck);
    if (!cand) {
      const r = AO.range + (C / 2) * Math.sqrt(3);
      const cx = (ix + 0.5) * C;
      const cy = (iy + 0.5) * C;
      const cz = (iz + 0.5) * C;
      // keep only boxes that reach within r of the cell centre (the grid lookup is coarser than that)
      cand = this.near(cx, cy, cz, r)
        .map((i) => this.boxes[i]!)
        .filter((b) => Math.hypot(Math.max(b.minX - cx, 0, cx - b.maxX), Math.max(b.minY - cy, 0, cy - b.maxY), Math.max(b.minZ - cz, 0, cz - b.maxZ)) <= r);
      this.cand.set(ck, cand);
    }
    let occ = 0;
    for (const d of dirs) {
      let best = AO.range;
      for (const b of cand) {
        const t = hit(ox, oy, oz, d, b, best);
        if (t < best) best = t;
      }
      if (best < AO.range) occ += 1 - (best / AO.range) * 0.6; // a wall 1.6 m away still shades a little
    }
    const open = 1 - occ / dirs.length;
    return AO.floor + (1 - AO.floor) * open;
  }
}
