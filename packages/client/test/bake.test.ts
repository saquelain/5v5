import { describe, expect, it } from "vitest";
import { BLACKSITE } from "@echo/shared";
import { AO, Occluders } from "../src/render/bake";
import { boxesGeometry } from "../src/render/mapMesh";

const box = (minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number) => ({ minX, minY, minZ, maxX, maxY, maxZ, mat: "concrete" as const });

describe("baked ambient occlusion (B16a)", () => {
  // a 20 m floor, a wall along x = 5, a 1 m crate at (−4, −4)
  const floor = box(-10, -1, -10, 10, 0, 10);
  const wall = box(5, 0, -10, 5.4, 4, 10);
  const crate = box(-4.5, 0, -4.5, -3.5, 1, -3.5);
  const occ = new Occluders([floor, wall, crate]);
  const up: [number, number, number] = [0, 1, 0];

  it("open floor is fully lit; the floor at a wall's foot and beside a crate is darker; nearer is darker", () => {
    expect(occ.at(-8, 0, 8, up)).toBe(1);
    const atWall = occ.at(4.95, 0, 0, up);
    const nearWall = occ.at(4.4, 0, 0, up);
    expect(atWall).toBeLessThan(0.75);
    expect(nearWall).toBeGreaterThan(atWall);
    expect(nearWall).toBeLessThan(1);
    expect(occ.at(-3.45, 0, -4, up)).toBeLessThan(0.8); // the crate's side
    expect(atWall).toBeGreaterThanOrEqual(AO.floor);
  });

  it("even a fully boxed-in spot keeps the minimum light (AO.floor): nothing bakes pitch black", () => {
    // a 0.4 m closed pocket: four walls and a lid 0.3 m above its floor
    const pocket = new Occluders([floor, box(0, 0, 0, 0.1, 0.3, 0.5), box(0.5, 0, 0, 0.6, 0.3, 0.5), box(0, 0, 0, 0.6, 0.3, 0.1), box(0, 0, 0.4, 0.6, 0.3, 0.5), box(0, 0.3, 0, 0.6, 0.4, 0.5)]);
    const v = pocket.at(0.3, 0, 0.25, up);
    expect(v).toBeGreaterThanOrEqual(AO.floor);
    expect(v).toBeLessThan(AO.floor + 0.12);
  });

  it("a wall's base is darker than its top; a box's own surface never shades itself", () => {
    const side: [number, number, number] = [-1, 0, 0];
    expect(occ.at(5, 0.05, 0, side)).toBeLessThan(occ.at(5, 3.5, 0, side));
    expect(occ.at(5, 3.5, 0, side)).toBe(1);
    expect(occ.at(-4, 1, -4, up)).toBe(1); // crate top: nothing above
  });

  it("finds buried points only inside a box", () => {
    expect(occ.inside(5.2, 2, 0)).toBe(true);
    expect(occ.inside(4.9, 2, 0)).toBe(false);
  });
});

describe("map geometry (B16a)", () => {
  it("every triangle faces the way its normal says (the winding is right on all 6 sides)", () => {
    const g = boxesGeometry([box(0, 0, 0, 2, 1, 3)], new Occluders([]));
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    const idx = g.getIndex()!;
    let checked = 0;
    for (let t = 0; t < idx.count; t += 3) {
      const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      const e1 = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a)];
      const e2 = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a), p.getZ(c) - p.getZ(a)];
      const cr = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      expect(cr[0]! * n.getX(a) + cr[1]! * n.getY(a) + cr[2]! * n.getZ(a)).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(12);
  });

  it("buried faces are skipped: two stacked boxes share no hidden face", () => {
    const one = boxesGeometry([box(0, 0, 0, 1, 1, 1)], new Occluders([box(0, 0, 0, 1, 1, 1)])).getIndex()!.count / 3;
    const a = box(0, 0, 0, 1, 1, 1);
    const b = box(0, 1, 0, 1, 2, 1);
    const stacked = boxesGeometry([a, b], new Occluders([a, b])).getIndex()!.count / 3;
    expect(stacked).toBe(2 * one - 2 * (one / 6)); // the top of a and the bottom of b are gone (6 equal faces each)
  });

  it("a box on the middle of a floor hides only the cells under it, not the whole floor", () => {
    // the bug B16a's before/after shots caught: one centre test dropped a whole yard wall
    const slab = box(-4, -1, -4, 4, 0, 4); // 8 m: 10 × 10 cells of 0.8 m on top
    const crate = box(-0.4, 0, -0.4, 0.4, 1, 0.4); // covers the 4 cells around the middle... partly
    const g = boxesGeometry([slab, crate], new Occluders([slab, crate]));
    const n = g.getAttribute("normal");
    const idx = g.getIndex()!;
    let floorTop = 0;
    for (let t = 0; t < idx.count; t += 3) {
      const v = idx.getX(t);
      if (n.getY(v) === 1 && g.getAttribute("position").getY(v) === 0) floorTop++;
    }
    expect(floorTop).toBeGreaterThan(2 * 90); // nearly all of the 100 cells (2 triangles each) are there
    expect(floorTop).toBeLessThanOrEqual(2 * 100);
  });

  it("the whole BLACKSITE map bakes in a sensible size and time", () => {
    const t0 = performance.now();
    const occ = new Occluders(BLACKSITE.boxes.filter((b) => b.mat !== "glass"));
    const g = boxesGeometry(BLACKSITE.boxes.filter((b) => b.mat !== "glass"), occ);
    const ms = performance.now() - t0;
    const verts = g.getAttribute("position").count;
    console.log(`BLACKSITE bake: ${verts} vertices, ${g.getIndex()!.count / 3} triangles, ${ms.toFixed(0)} ms`);
    expect(verts).toBeLessThan(150_000);
    const ao = g.getAttribute("color");
    let dark = 0;
    for (let i = 0; i < ao.count; i++) if (ao.getX(i) < 0.8) dark++;
    expect(dark / ao.count).toBeGreaterThan(0.05); // corners exist, so some AO must show up
    expect(dark / ao.count).toBeLessThan(0.7);
  });
});
