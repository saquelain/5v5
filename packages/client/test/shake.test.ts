import { describe, expect, it } from "vitest";
import { SHAKE, Shake } from "../src/render/shake";

describe("screen shake (B16b)", () => {
  it("adds up to 1, decays to rest, and is bounded by the limits", () => {
    const s = new Shake(true);
    for (let i = 0; i < 5; i++) s.add(SHAKE.fire.breacher!);
    expect(s.trauma).toBe(1);
    let maxP = 0;
    for (let i = 0; i < 30; i++) {
      s.update(0.01);
      maxP = Math.max(maxP, Math.abs(s.offset().pitch));
    }
    expect(maxP).toBeGreaterThan(0);
    expect(maxP).toBeLessThanOrEqual(SHAKE.pitch);
    for (let i = 0; i < 100; i++) s.update(0.02);
    expect(s.trauma).toBe(0);
    expect(s.offset()).toEqual({ pitch: 0, yaw: 0, roll: 0 });
  });

  it("small knocks barely register (trauma²): a carbine shot shakes far less than a shotgun blast", () => {
    const small = new Shake(true);
    const big = new Shake(true);
    small.add(SHAKE.fire.carbine!);
    big.add(SHAKE.fire.breacher!);
    let a = 0;
    let b = 0;
    for (let i = 0; i < 10; i++) {
      small.update(0.005);
      big.update(0.005);
      a = Math.max(a, Math.abs(small.offset().roll));
      b = Math.max(b, Math.abs(big.offset().roll));
    }
    expect(a * 10).toBeLessThan(b);
  });

  it("switched off (?shake=0): nothing ever moves", () => {
    const s = new Shake(false);
    s.add(1);
    s.update(0.01);
    expect(s.trauma).toBe(0);
    expect(s.offset()).toEqual({ pitch: 0, yaw: 0, roll: 0 });
  });
});
