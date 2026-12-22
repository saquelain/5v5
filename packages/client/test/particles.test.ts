import { describe, expect, it } from "vitest";
import { ParticleSim, type Spawn } from "../src/render/particles";

const spark = (over: Partial<Spawn> = {}): Spawn => ({ x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, life: 0.5, size: 0.04, grow: 0.3, r: 1, g: 1, b: 1, gravity: 0, drag: 0, ...over });

describe("combat particles (B16b)", () => {
  it("moves by velocity, falls by gravity, slows by drag, and dies at the end of its life", () => {
    const s = new ParticleSim(8);
    s.spawn(spark({ vx: 2, gravity: 10 }));
    s.spawn(spark({ vx: 2, drag: 5 }));
    for (let i = 0; i < 10; i++) s.step(0.02); // 0.2 s
    expect(s.pos[0]).toBeCloseTo(0.4, 5); // x = 2 m/s × 0.2 s
    expect(s.pos[1]).toBeLessThan(1 - 0.15); // fell ~ ½·10·0.2² = 0.2 m
    expect(s.pos[3]).toBeLessThan(0.3); // drag: well short of 0.4 m
    expect(s.pos[3]).toBeGreaterThan(0.1);
    expect(s.alive).toBe(2);
    expect(s.age(0)).toBeCloseTo(0.6, 5);
    for (let i = 0; i < 20; i++) s.step(0.02); // past 0.5 s
    expect(s.alive).toBe(0);
    expect(s.age(0)).toBeLessThanOrEqual(0);
  });

  it("smoke rises (negative gravity)", () => {
    const s = new ParticleSim(2);
    s.spawn(spark({ gravity: -0.5, life: 2 }));
    for (let i = 0; i < 50; i++) s.step(0.02);
    expect(s.pos[1]).toBeGreaterThan(1.2);
  });

  it("a full pool reuses its oldest slot: never more than `max` alive, and never allocates", () => {
    const s = new ParticleSim(4);
    const buf = s.pos;
    for (let i = 0; i < 10; i++) s.spawn(spark({ x: i }));
    expect(s.alive).toBe(4);
    expect(s.spawned).toBe(10);
    expect(s.pos).toBe(buf);
    // slots hold spawns 8, 9, 6, 7 (ring order): the newest two overwrote the oldest
    expect([s.pos[0], s.pos[3], s.pos[6], s.pos[9]]).toEqual([8, 9, 6, 7]);
  });

  it("dead slots are skipped by step (they don't move)", () => {
    const s = new ParticleSim(2);
    s.spawn(spark({ vx: 1, life: 0.01 }));
    s.step(0.02);
    const x = s.pos[0];
    s.step(0.5);
    expect(s.pos[0]).toBe(x);
  });
});
