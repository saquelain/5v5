import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN,
  BTN_COMBAT,
  STRIDE,
  TICK_RATE,
  World,
  type PlayerInput,
  type SimPlayer,
  type SoundEvent,
} from "../src/index.js";

function inp(seq: number, moveZ: number, buttons = 0, yaw = 0): PlayerInput {
  return { seq, moveX: 0, moveZ, yaw, pitch: 0, buttons, slot: 0 };
}

/** Run `ticks` steps feeding the player one input per tick; collect sound events with the tick they came out. */
function run(world: World, p: SimPlayer, ticks: number, make: (i: number) => Omit<PlayerInput, "seq">): (SoundEvent & { tick: number })[] {
  const out: (SoundEvent & { tick: number })[] = [];
  for (let i = 0; i < ticks; i++) {
    world.queueInput(p.id, { ...make(i), seq: p.lastSeq + 1 });
    const tick = world.tick;
    world.step();
    for (const e of world.drainEvents()) if (e.e === "sound") out.push({ ...e, tick });
  }
  return out;
}

/** Open ground in Yard Alpha, running toward -z (yaw 0). */
function runner(): { world: World; p: SimPlayer } {
  const world = new World(BLACKSITE);
  const p = world.addPlayer("r", 0);
  p.move.x = -20;
  p.move.z = -13;
  p.move.onGround = true;
  p.gun.switchT = 0;
  return { world, p };
}

const s = (n: number): number => Math.round(n * TICK_RATE);

describe("sound events (B4a; heard once since 2026-12-23)", () => {
  it("running makes loud steps at the stride, and none of them plays again later", () => {
    const { world, p } = runner();
    const real = run(world, p, s(1.5), () => inp(0, 1));
    const steps = real.filter((e) => e.kind === "step");
    // ~5 m/s (after a short accel) for 1.5 s ≈ 7 m: 3–4 steps of 2 m
    expect(steps.length).toBeGreaterThanOrEqual(3);
    expect(steps.length).toBeLessThanOrEqual(4);
    for (const e of steps) expect(e.quiet).toBe(false);
    const gap = Math.hypot(steps[1]!.x - steps[0]!.x, steps[1]!.z - steps[0]!.z);
    expect(gap).toBeCloseTo(STRIDE.run, 0);
    // stand still for 10 s: no replay of the earlier steps (the old 5–8 s echo is gone)
    const later = run(world, p, s(10), () => inp(0, 0));
    expect(later).toHaveLength(0);
    expect(Object.keys(world)).not.toContain("residuals");
  });

  it("walking (Z) and crouching make quiet steps", () => {
    for (const btn of [BTN.WALK, BTN.CROUCH]) {
      const { world, p } = runner();
      const ev = run(world, p, s(2), () => inp(0, 1, btn));
      const steps = ev.filter((e) => e.kind === "step");
      expect(steps.length).toBeGreaterThanOrEqual(2);
      for (const e of steps) expect(e.quiet).toBe(true);
    }
  });

  it("a burst is heard once, shot by shot, at the shooter, and never again", () => {
    const { world, p } = runner();
    const fire = run(world, p, 12, () => inp(0, 0, BTN_COMBAT.FIRE)).filter((e) => e.kind === "shot");
    expect(fire.length).toBe(4); // carbine 10/s over 12 ticks: ticks 0, 3, 6, 9
    for (const e of fire) expect(e.weapon).toBe("carbine");
    const later = run(world, p, s(10), (i) => inp(0, i < 60 ? 1 : 0));
    expect(later.filter((e) => e.kind === "shot")).toHaveLength(0);
  });

  it("jumping makes a landing sound; walking down a 0.3 m stair step does not", () => {
    const { world, p } = runner();
    const jump = run(world, p, 40, (i) => inp(0, 0, i === 0 ? BTN.JUMP : 0));
    expect(jump.filter((e) => e.kind === "land")).toHaveLength(1);
    // atrium stair: x -9 (top, catwalk height) down to x -2.7 (floor), on z -9..-7. Walk down it toward +x.
    const w2 = new World(BLACKSITE);
    const q = w2.addPlayer("q", 0);
    q.move.x = -8.6;
    q.move.y = 4.6;
    q.move.z = -8;
    run(w2, q, 15, () => inp(0, 0)); // settle on the top step
    const top = q.move.y;
    const down = run(w2, q, 75, () => inp(0, 1, 0, -Math.PI / 2)); // yaw -π/2 faces +x; running speed
    expect(top).toBeGreaterThan(4);
    expect(q.move.y).toBeCloseTo(0, 3);
    expect(down.filter((e) => e.kind === "land")).toHaveLength(0);
    expect(down.filter((e) => e.kind === "step").length).toBeGreaterThanOrEqual(3);
  });

  it("starting a reload makes one reload sound", () => {
    const { world, p } = runner();
    p.gun.mag[0] = 10;
    const ev = run(world, p, 2, (i) => inp(0, 0, i === 0 ? BTN_COMBAT.RELOAD : 0));
    expect(ev.filter((e) => e.kind === "reload")).toHaveLength(1);
  });
});
