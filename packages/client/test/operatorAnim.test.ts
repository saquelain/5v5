import { describe, expect, it } from "vitest";
import { PLAYER as MOVE } from "@echo/shared";
import { CLIP_SPEED, UPPER, localVelocity, lookFor, pickClip, type Motion } from "../src/render/operatorAnim";

const go = (forward: number, right = 0, extra: Partial<Motion> = {}): ReturnType<typeof pickClip> =>
  pickClip({ forward, right, up: 0, crouched: false, alive: true, ...extra });

describe("operator clips from motion (B10b)", () => {
  it("the body's own frame: yaw 0 faces -Z, and right is +X", () => {
    const f = localVelocity(0, -3, 0);
    expect(f.forward).toBeCloseTo(3);
    expect(f.right).toBeCloseTo(0);
    expect(localVelocity(2, 0, 0).right).toBeCloseTo(2);
    // turned a quarter left (yaw +π/2 faces -X): moving along -X is forward
    expect(localVelocity(-4, 0, Math.PI / 2).forward).toBeCloseTo(4);
    expect(localVelocity(0, -1, Math.PI / 2).right).toBeCloseTo(1);
  });

  it("each game speed gets its clip, played at the speed that keeps the feet still", () => {
    expect(go(0.1).clip).toBe("RifleIdle");
    const walk = go(MOVE.speedWalk);
    expect(walk.clip).toBe("RifleWalk");
    expect(walk.rate).toBeCloseTo(MOVE.speedWalk / CLIP_SPEED.RifleWalk!);
    const run = go(MOVE.speedRun);
    expect(run.clip).toBe("RifleRun");
    expect(run.rate).toBeCloseTo(MOVE.speedRun / CLIP_SPEED.RifleRun!);
    expect(go(MOVE.speedSprint).clip).toBe("RifleSprint");
  });

  it("sideways and backwards have their own clips; crouching backwards plays the crouch walk in reverse", () => {
    expect(go(0.5, 3).clip).toBe("RifleWalkRight");
    expect(go(0.5, -3).clip).toBe("RifleWalkLeft");
    expect(go(-2).clip).toBe("RifleWalkBack");
    expect(go(2, 0, { crouched: true }).clip).toBe("RifleCrouchWalk");
    const back = go(-2, 0, { crouched: true });
    expect(back.clip).toBe("RifleCrouchWalk");
    expect(back.rate).toBeLessThan(0);
    expect(go(0, 0, { crouched: true }).clip).toBe("RifleCrouch");
    expect(go(0.3, -2, { crouched: true }).clip).toBe("RifleCrouchLeft");
  });

  it("the rate stays sane, a jump shows in the air, and the dead play Death", () => {
    expect(go(0.4).rate).toBeGreaterThanOrEqual(0.6);
    expect(go(0.5, 6.5).rate).toBeLessThanOrEqual(2.2);
    expect(go(3, 0, { up: 5 }).clip).toBe("RifleJump");
    expect(go(3, 0, { up: 1.5 }).clip).toBe("RifleWalk"); // stairs are not a jump
    expect(go(5, 0, { alive: false }).clip).toBe("Death");
  });

  it("the upper body is the spine up (the legs keep walking under a shot)", () => {
    for (const b of ["mixamorigSpine1", "mixamorigNeck", "mixamorigHead", "mixamorigRightHand", "mixamorigLeftForeArm", "mixamorigLeftShoulder"]) expect(UPPER.test(b)).toBe(true);
    for (const b of ["mixamorigHips", "mixamorigLeftUpLeg", "mixamorigRightFoot", "mixamorigLeftToeBase"]) expect(UPPER.test(b)).toBe(false);
  });
});

describe("what a body wears (R1)", () => {
  it("team 0 wears blue and team 1 tan, whichever team you are on", () => {
    expect(lookFor(0)).toBe("operator-blue");
    expect(lookFor(1)).toBe("operator-tan");
  });
});

describe("a sliding body (B16i)", () => {
  it("plays RifleSlide at any speed, over crouch and jump; a dead body still plays Death", () => {
    expect(go(8, 0, { sliding: true })).toEqual({ clip: "RifleSlide", rate: 1 });
    expect(go(1, 0, { sliding: true, crouched: true, up: 3 }).clip).toBe("RifleSlide");
    expect(go(8, 0, { sliding: true, alive: false }).clip).toBe("Death");
  });
});
