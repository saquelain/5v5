import { aabb } from "../math/aabb.js";
import { rayAABB } from "../math/ray.js";
import type { MapBox, MapPoint } from "./types.js";

/**
 * B16d: each extraction terminal is a solid console (the user's call, 2026-12-24): it blocks walking and bullets.
 * Its size keeps the terminal model's proportions (31.6 : 16.3 : 21.6). Width runs along its screen.
 */
export const CONSOLE = { w: 1.8, h: 0.93, d: 1.23 } as const;
/** A wall this close (m, from the terminal point) gets the console's back against it, 0.1 m off. */
export const CONSOLE_WALL_REACH = 2.6;

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Place a console at every terminal and push its box (mat "console") into `boxes`, in terminal order;
 * sets each terminal's `yaw` to the way its screen faces. Back to the nearest wall within reach,
 * screen facing out into the ring; with no wall that close, in the middle, facing the map centre along
 * the narrower axis (so it lies along a corridor, never across it).
 */
export function placeConsoles(boxes: MapBox[], terminals: MapPoint[]): void {
  const walls = boxes.slice();
  for (const t of terminals) {
    const dist = DIRS.map(([dx, dz]) => {
      let best = 30;
      for (const b of walls) {
        const h = rayAABB(t.x, t.y + 0.5, t.z, dx, 0, dz, b, 30);
        if (h && h.t < best) best = h.t;
      }
      return best;
    });
    let near = 0;
    for (let i = 1; i < 4; i++) if (dist[i]! < dist[near]!) near = i;
    let fx: number, fz: number, cx = t.x, cz = t.z;
    if (dist[near]! <= CONSOLE_WALL_REACH) {
      const [wx, wz] = DIRS[near]!;
      const off = dist[near]! - 0.1 - CONSOLE.d / 2;
      cx += wx * off;
      cz += wz * off;
      fx = -wx;
      fz = -wz;
    } else {
      const spanX = dist[0]! + dist[1]!;
      const spanZ = dist[2]! + dist[3]!;
      if (spanZ <= spanX) [fx, fz] = [0, t.z > 0 ? -1 : 1];
      else [fx, fz] = [t.x > 0 ? -1 : 1, 0];
    }
    const alongX = fz !== 0; // screen faces ±Z: width runs along X
    const hw = (alongX ? CONSOLE.w : CONSOLE.d) / 2;
    const hd = (alongX ? CONSOLE.d : CONSOLE.w) / 2;
    boxes.push({ ...aabb(cx - hw, t.y, cz - hd, cx + hw, t.y + CONSOLE.h, cz + hd), mat: "console" });
    t.yaw = Math.atan2(-fx, -fz);
  }
}

/** The console boxes, in terminal order. */
export function consoleBoxes(boxes: readonly MapBox[]): MapBox[] {
  return boxes.filter((b) => b.mat === "console");
}
