import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN,
  BTN_COMBAT,
  ECHO_DELAY,
  ECHO_GROUP_TIME,
  STRIDE,
  TICK_RATE,
  World,
  echoTick,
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

describe("sound events and residual echoes (B4a)", () => {
  it("running makes loud steps at the stride; each replays once as an echo 5–8 s later at the same spot", () => {
    const { world, p } = runner();
    const real = run(world, p, s(1.5), () => inp(0, 1)).filter((e) => !e.echo);
    const steps = real.filter((e) => e.kind === "step");
    // ~5 m/s (after a short accel) for 1.5 s ≈ 7 m: 3–4 steps of 2 m
    expect(steps.length).toBeGreaterThanOrEqual(3);
    expect(steps.length).toBeLessThanOrEqual(4);
    for (const e of steps) expect(e.quiet).toBe(false);
    const gap = Math.hypot(steps[1]!.x - steps[0]!.x, steps[1]!.z - steps[0]!.z);
    expect(gap).toBeCloseTo(STRIDE.run, 0);
    // stand still and wait for the echoes
    const later = run(world, p, s(ECHO_DELAY[1] + 1), () => inp(0, 0));
    const echoes = later.filter((e) => e.echo && e.kind === "step");
    expect(echoes).toHaveLength(steps.length);
    echoes.forEach((e, i) => {
      const orig = steps[i]!;
      expect([e.x, e.y, e.z]).toEqual([orig.x, orig.y, orig.z]);
      const delay = (e.tick - orig.tick) / TICK_RATE;
      expect(delay).toBeGreaterThanOrEqual(ECHO_DELAY[0]);
      expect(delay).toBeLessThanOrEqual(ECHO_DELAY[1]);
    });
    expect(world.residuals).toHaveLength(0); // replayed once, then gone
  });

  it("walking (Z) and crouching make quiet steps with no residual", () => {
    for (const btn of [BTN.WALK, BTN.CROUCH]) {
      const { world, p } = runner();
      const ev = run(world, p, s(2), () => inp(0, 1, btn));
      const steps = ev.filter((e) => e.kind === "step");
      expect(steps.length).toBeGreaterThanOrEqual(2);
      for (const e of steps) expect(e.quiet).toBe(true);
      expect(world.residuals).toHaveLength(0);
      const later = run(world, p, s(ECHO_DELAY[1] + 1), () => inp(0, 0));
      expect(later.filter((e) => e.echo)).toHaveLength(0);
    }
  });

  it("a burst replays as a burst: same rhythm, one shared delay, at the shooter's old position", () => {
    const { world, p } = runner();
    const fire = run(world, p, 12, () => inp(0, 0, BTN_COMBAT.FIRE)).filter((e) => e.kind === "shot");
    expect(fire.length).toBe(4); // carbine 10/s over 12 ticks: ticks 0, 3, 6, 9
    // move away, then listen
    const later = run(world, p, s(ECHO_DELAY[1] + 1), (i) => inp(0, i < 60 ? 1 : 0));
    const echoes = later.filter((e) => e.echo && e.kind === "shot");
    expect(echoes).toHaveLength(4);
    const d0 = echoes[0]!.tick - fire[0]!.tick;
    echoes.forEach((e, i) => {
      expect(e.tick - fire[i]!.tick).toBe(d0);
      expect([e.x, e.z]).toEqual([fire[i]!.x, fire[i]!.z]);
      expect(e.weapon).toBe("carbine");
    });
  });

  it("delays are deterministic, in 5–8 s, and differ between owners and between windows", () => {
    const seen = new Set<number>();
    for (let owner = 1; owner <= 8; owner++) {
      for (let w = 0; w < 20; w++) {
        const tick = w * ECHO_GROUP_TIME * TICK_RATE;
        const d = (echoTick(owner, "shot", tick) - tick) / TICK_RATE;
        expect(d).toBeGreaterThanOrEqual(ECHO_DELAY[0]);
        expect(d).toBeLessThanOrEqual(ECHO_DELAY[1]);
        expect(echoTick(owner, "shot", tick)).toBe(echoTick(owner, "shot", tick)); // pure
        seen.add(Math.round(d * 10));
      }
    }
    expect(seen.size).toBeGreaterThan(15); // spread over the range, not one value
  });

  it("jumping makes a landing sound; walking down a 0.3 m stair step does not", () => {
    const { world, p } = runner();
    const jump = run(world, p, 40, (i) => inp(0, 0, i === 0 ? BTN.JUMP : 0));
    expect(jump.filter((e) => e.kind === "land" && !e.echo)).toHaveLength(1);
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

  it("starting a reload makes a reload sound with a residual", () => {
    const { world, p } = runner();
    p.gun.mag[0] = 10;
    const ev = run(world, p, 2, (i) => inp(0, 0, i === 0 ? BTN_COMBAT.RELOAD : 0));
    expect(ev.filter((e) => e.kind === "reload" && !e.echo)).toHaveLength(1);
    expect(world.residuals.filter((r) => r.ev.kind === "reload")).toHaveLength(1);
  });

  it("echoes of a dead player still replay (sound is unreliable)", () => {
    const { world, p } = runner();
    run(world, p, 12, () => inp(0, 0, BTN_COMBAT.FIRE));
    p.protectT = 0;
    world.damagePlayer(p, 999, null, null, false);
    const later = run(world, p, s(ECHO_DELAY[1] + 1), () => inp(0, 0));
    expect(later.filter((e) => e.echo && e.kind === "shot")).toHaveLength(4);
  });
});
