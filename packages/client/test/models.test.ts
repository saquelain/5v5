import { describe, expect, it } from "vitest";
import { gunFit, propFit, type Bounds } from "../src/render/models";

// B16d: the user's models come at any scale (the carbine ~1,230 units long, the wraith 10 cm) and must land exactly.

/** Apply a gunFit to a model-space point: turned 90° about Y, (x, y, z) → s·(z, y, -x) + position. */
function place(f: ReturnType<typeof gunFit>, x: number, y: number, z: number): [number, number, number] {
  return [f.scale * z + f.position[0], f.scale * y + f.position[1], -f.scale * x + f.position[2]];
}

describe("gunFit: a model lying along +X into the viewmodel's -Z", () => {
  const carbine: Bounds = { min: [-732, -186, -41.1], max: [498, 187, 58.9] }; // the real file's bounds
  const f = gunFit(carbine, 40, { length: 0.85, muzzleZ: -0.52, muzzleY: 0.012 });

  it("is the gun's length long", () => {
    expect(f.scale * (carbine.max[0] - carbine.min[0])).toBeCloseTo(0.85, 9);
    expect(f.rearZ - -0.52).toBeCloseTo(0.85, 9);
  });

  it("puts the muzzle (front end, barrel height, mid-width) on the box gun's muzzle", () => {
    const mz = place(f, carbine.max[0], 40, (carbine.min[2] + carbine.max[2]) / 2);
    expect(mz[0]).toBeCloseTo(0, 9);
    expect(mz[1]).toBeCloseTo(0.012, 9);
    expect(mz[2]).toBeCloseTo(-0.52, 9);
  });

  it("points the barrel forward (-Z) and keeps up as up", () => {
    const rear = place(f, carbine.min[0], 40, 8.9);
    expect(rear[2]).toBeGreaterThan(-0.52); // the stock is behind the muzzle, toward the camera
    expect(place(f, 0, carbine.max[1], 0)[1]).toBeCloseTo(f.top, 9);
    expect(f.top).toBeGreaterThan(0.012);
  });
});

describe("propFit: bottom centre at the origin", () => {
  const core: Bounds = { min: [-1.1, -2.1, -1.1], max: [1.1, 2.19, 1.1] }; // the Data Core is centred in its file

  it("uniform: the largest scale that fits, proportions kept, standing on y = 0", () => {
    const f = propFit(core, [1, 0.6, 1], true);
    expect(f.scale[0]).toBe(f.scale[1]);
    expect(f.scale[1] * 4.29).toBeCloseTo(0.6, 9); // height is the tight axis
    expect(f.scale[1] * core.min[1] + f.position[1]).toBeCloseTo(0, 9);
    expect(f.scale[0] * (core.min[0] + core.max[0]) / 2 + f.position[0]).toBeCloseTo(0, 9);
  });

  it("stretched: fills every axis (the blast door fills its doorway)", () => {
    const door: Bounds = { min: [-2.04, 0.1, -0.5], max: [2.05, 2.86, 0.47] };
    const f = propFit(door, [3, 2.8, 0.4], false);
    expect(f.scale[0] * 4.09).toBeCloseTo(3, 9);
    expect(f.scale[1] * 2.76).toBeCloseTo(2.8, 9);
    expect(f.scale[2] * 0.97).toBeCloseTo(0.4, 9);
    expect(f.scale[1] * door.min[1] + f.position[1]).toBeCloseTo(0, 9);
  });
});
