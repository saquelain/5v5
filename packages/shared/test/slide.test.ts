import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN,
  BTN_COMBAT,
  BoxGrid,
  PLAYER,
  SLIDE,
  TICK_DT,
  TICK_RATE,
  ViewState,
  World,
  aabb,
  newGun,
  newMoveState,
  slideSpeed,
  snapshotFor,
  stepMovement,
  stepPlayer,
  type MapBox,
  type MoveState,
  type PlayerInput,
} from "../src/index.js";

// B16i sprint slide: C while sprinting slides for SLIDE.time on the curve, low, gun down; jump ends it; cooldown.
const floor: MapBox[] = [{ ...aabb(-200, -1, -200, 200, 0, 200), mat: "floor" }];
const grid = new BoxGrid(floor);
const ticks = (s: number): number => Math.round(s * TICK_RATE);

function inp(seq: number, buttons: number, moveZ = 1): PlayerInput {
  return { seq, moveX: 0, moveZ, yaw: 0, pitch: 0, buttons, slot: 0 };
}

/** On the floor, sprinting toward -z at full speed. */
function sprinter(): { s: MoveState; seq: { n: number } } {
  const s = newMoveState(0, 0, 0);
  const seq = { n: 0 };
  for (let i = 0; i < 20; i++) stepMovement(s, inp(++seq.n, BTN.SPRINT), grid, TICK_DT);
  expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(PLAYER.speedSprint, 5);
  return { s, seq };
}

describe("B16i sprint slide", () => {
  it("C while sprinting slides 1.2 s along the curve, low, straight on, then the cooldown starts", () => {
    const { s, seq } = sprinter();
    const z0 = s.z;
    const speeds: number[] = [];
    let n = 0;
    // C held (still pushing forward and sprint: the slide ignores it)
    do {
      stepMovement(s, inp(++seq.n, BTN.SPRINT | BTN.CROUCH), grid, TICK_DT);
      speeds.push(Math.hypot(s.vx, s.vz));
      expect(s.crouched).toBe(true);
      n++;
    } while (s.slide > 0 && n < 100);
    expect(n).toBe(ticks(SLIDE.time));
    expect(speeds[0]).toBeCloseTo(slideSpeed(0), 5);
    expect(speeds[0]).toBeGreaterThan(PLAYER.speedSprint); // a little faster than the sprint at first
    expect(speeds[ticks(0.5)]).toBeCloseTo(slideSpeed(0.5), 1);
    expect(speeds.slice(0, ticks(0.5)).every((v) => v > PLAYER.speedSprint)).toBe(true); // over sprint for half a second
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]!).toBeLessThanOrEqual(speeds[i - 1]! + 1e-9); // only slows
    expect(s.slideCd).toBeCloseTo(SLIDE.cooldown, 5);
    expect(Math.abs(s.x)).toBeLessThan(1e-9); // straight on
    const dist = z0 - s.z;
    expect(dist).toBeGreaterThan(7.5); // ~8.1 m (2026-12-24 playtest: faster)
    expect(dist).toBeLessThan(8.7);
    // still holding C: crouched, at crouch speed, no new slide
    for (let i = 0; i < 10; i++) stepMovement(s, inp(++seq.n, BTN.SPRINT | BTN.CROUCH), grid, TICK_DT);
    expect(s.slide).toBe(0);
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(PLAYER.speedCrouch, 5);
  });

  it("a run, a walk or an already crouched body doesn't slide: C just crouches", () => {
    for (const buttons of [0, BTN.WALK]) {
      const s = newMoveState(0, 0, 0);
      for (let i = 0; i < 20; i++) stepMovement(s, inp(i + 1, buttons), grid, TICK_DT);
      stepMovement(s, inp(21, buttons | BTN.CROUCH), grid, TICK_DT);
      expect(s.slide).toBe(0);
      expect(s.crouched).toBe(true);
    }
    const { s, seq } = sprinter();
    s.crouched = true; // crouched before C counts as no press
    stepMovement(s, inp(++seq.n, BTN.SPRINT | BTN.CROUCH), grid, TICK_DT);
    expect(s.slide).toBe(0);
  });

  it("a tap of C is a whole slide; letting go of C afterwards stands you up", () => {
    const { s, seq } = sprinter();
    stepMovement(s, inp(++seq.n, BTN.SPRINT | BTN.CROUCH), grid, TICK_DT);
    for (let i = 1; i < ticks(SLIDE.time); i++) {
      stepMovement(s, inp(++seq.n, BTN.SPRINT), grid, TICK_DT);
      expect(s.crouched).toBe(true);
    }
    expect(s.slide).toBe(0);
    stepMovement(s, inp(++seq.n, BTN.SPRINT), grid, TICK_DT);
    expect(s.crouched).toBe(false);
  });

  it("jump ends a slide early (and jumps); the next slide waits for the cooldown", () => {
    const { s, seq } = sprinter();
    stepMovement(s, inp(++seq.n, BTN.SPRINT | BTN.CROUCH), grid, TICK_DT);
    for (let i = 0; i < 5; i++) stepMovement(s, inp(++seq.n, BTN.SPRINT), grid, TICK_DT);
    expect(s.slide).toBeGreaterThan(0);
    stepMovement(s, inp(++seq.n, BTN.SPRINT | BTN.JUMP), grid, TICK_DT);
    expect(s.slide).toBe(0);
    expect(s.vy).toBeGreaterThan(0);
    expect(s.slideCd).toBeCloseTo(SLIDE.cooldown - 0, 1);
    // land and sprint again, then C at once: no slide until the cooldown is over
    let tried = 0;
    while (s.slideCd > 0 && tried++ < 200) {
      stepMovement(s, inp(++seq.n, BTN.SPRINT), grid, TICK_DT);
      // (a cooldown with less than a tick left ends in that tick's step, and the slide may start then)
      if (s.onGround && Math.hypot(s.vx, s.vz) > SLIDE.minSpeed && s.slideCd > TICK_DT + 1e-9) {
        const t = { ...s };
        stepMovement(t, inp(seq.n + 1, BTN.SPRINT | BTN.CROUCH), grid, TICK_DT);
        expect(t.slide).toBe(0);
      }
    }
    expect(tried).toBeGreaterThanOrEqual(ticks(SLIDE.cooldown) - 1);
    stepMovement(s, inp(++seq.n, BTN.SPRINT | BTN.CROUCH), grid, TICK_DT);
    expect(s.slide).toBeGreaterThan(0);
  });

  it("sliding, the gun can't fire, aim or start a reload; afterwards it can", () => {
    const { s, seq } = sprinter();
    const g = newGun("carbine");
    g.switchT = 0;
    g.mag[0] = 10;
    stepPlayer(s, g, inp(++seq.n, BTN.SPRINT | BTN.CROUCH), grid, 1);
    let shots = 0;
    let held = 0;
    let endShots = 0;
    for (let i = 1; i < 100; i++) {
      const b = i % 2 ? BTN_COMBAT.FIRE | BTN_COMBAT.ADS : BTN_COMBAT.RELOAD | BTN_COMBAT.ADS;
      const before = { ...s };
      const n = stepPlayer(s, g, inp(++seq.n, b), grid, 1).length;
      if (s.slide === 0) {
        endShots = n; // this tick's step ended the slide: the gun is free from here
        break;
      }
      shots += n;
      held++;
      expect(g.ads).toBe(0);
      expect(g.reload).toBe(0);
      expect(before.slide).toBeGreaterThan(0);
    }
    expect(held).toBe(ticks(SLIDE.time) - 2);
    expect(shots).toBe(0);
    expect(g.mag[0]).toBe(10 - endShots);
    for (let i = 0; i < 10; i++) stepPlayer(s, g, inp(++seq.n, 0), grid, 1); // past the fire cooldown
    expect(stepPlayer(s, g, inp(++seq.n, BTN_COMBAT.FIRE), grid, 1).length).toBe(1);
  });

  it("the world: a slide scrapes, enemies see the body sliding, and a phantom replays it", () => {
    const w = new World(BLACKSITE);
    const a = w.addPlayer("a", 0);
    const b = w.addPlayer("b", 1);
    a.move.x = -20;
    a.move.z = -13;
    a.move.onGround = true;
    a.gun.switchT = 0;
    const sounds: string[] = [];
    let sawSliding = false;
    const keys = new ViewState();
    for (let i = 0; i < 40; i++) {
      const buttons = BTN.SPRINT | (i === 20 ? BTN.CROUCH : 0);
      w.queueInput(a.id, inp(a.lastSeq + 1, buttons));
      w.step();
      const ev = w.drainEvents();
      for (const e of ev) if (e.e === "sound" && e.owner === a.id) sounds.push(e.kind);
      const snap = snapshotFor(w, b.id, ev, keys);
      if (snap.bodies.some((x) => x.sliding)) sawSliding = true;
    }
    expect(sounds.filter((k) => k === "slide").length).toBe(1);
    expect(sawSliding).toBe(true);
    expect(a.abil.history.toArray().some((h) => h.sliding)).toBe(true);
  });
});
