export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export function aabb(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): AABB {
  return {
    minX: Math.min(minX, maxX),
    minY: Math.min(minY, maxY),
    minZ: Math.min(minZ, maxZ),
    maxX: Math.max(minX, maxX),
    maxY: Math.max(minY, maxY),
    maxZ: Math.max(minZ, maxZ),
  };
}

const EPS = 1e-6;

export function overlaps(a: AABB, b: AABB): boolean {
  return (
    a.minX < b.maxX - EPS &&
    a.maxX > b.minX + EPS &&
    a.minY < b.maxY - EPS &&
    a.maxY > b.minY + EPS &&
    a.minZ < b.maxZ - EPS &&
    a.maxZ > b.minZ + EPS
  );
}

/** Uniform XZ grid over static boxes, so collision queries only test nearby boxes. */
export class BoxGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly stamp: Uint32Array;
  private query = 0;
  /** Boxes switched off (B6b: an open door). Off boxes are skipped by every query. */
  private readonly off: Uint8Array;

  constructor(
    readonly boxes: readonly AABB[],
    private readonly cellSize = 4,
  ) {
    this.stamp = new Uint32Array(boxes.length);
    this.off = new Uint8Array(boxes.length);
    boxes.forEach((b, i) => {
      for (let cx = this.cell(b.minX); cx <= this.cell(b.maxX); cx++) {
        for (let cz = this.cell(b.minZ); cz <= this.cell(b.maxZ); cz++) {
          const k = this.key(cx, cz);
          let list = this.cells.get(k);
          if (!list) this.cells.set(k, (list = []));
          list.push(i);
        }
      }
    });
  }

  private cell(v: number): number {
    return Math.floor(v / this.cellSize);
  }

  private key(cx: number, cz: number): number {
    return (cx + 1024) * 2048 + (cz + 1024);
  }

  /** Calls fn for every box overlapping `q` (each box at most once). */
  forEachOverlap(q: AABB, fn: (b: AABB) => void): void {
    this.query = (this.query + 1) >>> 0;
    for (let cx = this.cell(q.minX); cx <= this.cell(q.maxX); cx++) {
      for (let cz = this.cell(q.minZ); cz <= this.cell(q.maxZ); cz++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (const i of list) {
          if (this.stamp[i] === this.query || this.off[i]) continue;
          this.stamp[i] = this.query;
          const b = this.boxes[i]!;
          if (overlaps(q, b)) fn(b);
        }
      }
    }
  }

  /** Switch box `i` on (solid) or off. */
  setActive(i: number, on: boolean): void {
    this.off[i] = on ? 0 : 1;
  }

  anyOverlap(q: AABB): boolean {
    let hit = false;
    this.forEachOverlap(q, () => (hit = true));
    return hit;
  }
}
