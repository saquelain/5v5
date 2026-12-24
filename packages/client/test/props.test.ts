import { describe, expect, it } from "vitest";
import { MAPS, type MapBox, type PropModel } from "@echo/shared";
import { propPieces } from "../src/render/props";

// the pack's README: each file's width, height, depth (m)
const SIZE: Record<PropModel, [number, number, number]> = {
  "prop-stall": [2.8, 2.55, 2.0], "prop-counter-long": [6, 1, 1], "prop-kiosk": [4.6, 2.75, 4.6], "prop-wagon": [3, 2.4, 1.5],
  "prop-handcart": [2.4, 1.3, 1.4], "prop-crates-tall": [1.5, 2.4, 3], "prop-crates-plaza": [2, 2.2, 2], "prop-crate": [1.2, 1.2, 1.2],
  "prop-barrels": [1.2, 1.2, 1.2], "prop-well": [2, 0.9, 2], "prop-palm": [4, 6.5, 4], "prop-watertank": [2.4, 1.8, 2.4], "prop-sandbags": [3, 1.1, 0.6],
};
const box = (w: number, h: number, d: number, prop: MapBox["prop"]): MapBox => ({ minX: 10, minY: 0, minZ: 20, maxX: 10 + w, maxY: h, maxZ: 20 + d, mat: "crate", prop });

describe("B14b DEAD CITY props", () => {
  it("a prop sits on its box's bottom centre and fills it, a quarter turn swapping width and depth", () => {
    const [p] = propPieces(box(3, 2.4, 1.5, { model: "prop-wagon", yaw: 0 }), [3, 2.4, 1.5]);
    expect(p).toMatchObject({ x: 11.5, y: 0, z: 20.75, yaw: 0, scale: [1, 1, 1] });
    // the same wagon in a box turned a quarter: 1.5 wide, 3 deep
    const [q] = propPieces(box(1.5, 2.4, 3, { model: "prop-wagon", yaw: -Math.PI / 2 }), [3, 2.4, 1.5]);
    expect(q!.scale.map((v) => +v.toFixed(6))).toEqual([1, 1, 1]);
  });

  it("a stack is copies one above the other; an unfitted prop keeps its own size", () => {
    const pieces = propPieces(box(1.2, 2.4, 1.2, { model: "prop-crate", yaw: 0, stack: 2 }), [1.2, 1.2, 1.2]);
    expect(pieces.map((p) => p.y)).toEqual([0, 1.2]);
    for (const v of pieces[1]!.scale) expect(v).toBeCloseTo(1);
    const [palm] = propPieces(box(0.6, 5.5, 0.6, { model: "prop-palm", yaw: 0, fit: false }), [4, 6.5, 4]);
    expect(palm!.scale).toEqual([1, 1, 1]);
    expect(propPieces(box(1, 1, 1, undefined), [1, 1, 1])).toEqual([]);
  });

  it("every DEAD CITY prop fills its box within 10% of its own size (a wrong turn would stretch it 2×)", () => {
    const props = MAPS.deadcity.boxes.filter((b) => b.prop);
    expect(props.length).toBe(4 * 17 + 4); // 17 boxes a quarter (80 copies with the crate stacks), 4 bazaar counters
    for (const b of props) {
      for (const p of propPieces(b, SIZE[b.prop!.model])) for (const s of p.scale) expect(s, `${b.prop!.model} at ${b.minX},${b.minZ}`).toBeGreaterThan(0.9), expect(s).toBeLessThan(1.1);
      if (b.prop!.fit === false) {
        // the box is the solid part: inside the model's footprint, centred
        const [w, , d] = SIZE[b.prop!.model];
        expect(Math.max(b.maxX - b.minX, b.maxZ - b.minZ)).toBeLessThanOrEqual(Math.max(w, d));
      }
    }
  });

  it("each decor box a prop already shows belongs to a prop of that model", () => {
    const parts = MAPS.deadcity.decor.filter((d) => d.partOf);
    expect(parts.length).toBe(4 * 4); // two stall awnings, the kiosk's roof, the palm's crown, a quarter
    for (const d of parts) {
      const cx = (d.minX + d.maxX) / 2;
      const cz = (d.minZ + d.maxZ) / 2;
      const owner = MAPS.deadcity.boxes.find((b) => b.prop?.model === d.partOf && Math.abs((b.minX + b.maxX) / 2 - cx) < 0.01 && Math.abs((b.minZ + b.maxZ) / 2 - cz) < 0.01);
      expect(owner, `${d.partOf} at ${cx},${cz}`).toBeDefined();
    }
  });
});
