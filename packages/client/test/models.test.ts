import { describe, expect, it } from "vitest";
import { propFit, type Bounds } from "../src/render/models";

// B16d: the user's models come at any scale (the carbine ~1,230 units long, the wraith 10 cm) and must land exactly.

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
