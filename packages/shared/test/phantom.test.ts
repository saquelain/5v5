import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN_ABILITY,
  BTN_COMBAT,
  MAX_HP,
  PHANTOM,
  PHANTOM_SAMPLES,
  RESPAWN_TIME,
  RingBuffer,
  SCAN,
  TICK_RATE,
  World,
  type PlayerInput,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

const { PHANTOM: Q, SCAN: F } = BTN_ABILITY;
const { FIRE } = BTN_COMBAT;
const s = (n: number): number => Math.round(n * TICK_RATE);
const PITCH_CHEST = Math.atan2(1.0 - 1.62, 5);

/** Put a player at (x, z) facing -z (yaw 0), ready to fire. */
function place(p: SimPlayer, x: number, z: number): void {
  Object.assign(p.move, { x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw: 0, onGround: true });
  p.gun.switchT = 0;
  p.protectT = 0;
}

/** Feed one input to `p` and step the world. Returns the events of that tick. */
function tick(world: World, p: SimPlayer | null, input: Partial<PlayerInput> = {}): SimEvent[] {
  if (p) world.queueInput(p.id, { moveX: 0, moveZ: 0, yaw: p.move.yaw, pitch: 0, buttons: 0, slot: 0, ...input, seq: p.lastSeq + 1 });
  world.step();
  return world.drainEvents();
}

describe("ring buffer", () => {
  it("keeps the newest `capacity` items, oldest first, and clears", () => {
    const rb = new RingBuffer<number>(3);
    expect(rb.toArray()).toEqual([]);
    rb.push(1);
    rb.push(2);
    expect(rb.toArray()).toEqual([1, 2]);
    rb.push(3);
    rb.push(4);
    rb.push(5);
    expect(rb.toArray()).toEqual([3, 4, 5]);
    expect(rb.size).toBe(3);
    rb.clear();
    expect(rb.toArray()).toEqual([]);
    rb.push(9);
    expect(rb.toArray()).toEqual([9]);
  });

  it("holds exactly 6 s at 30 Hz", () => {
    expect(PHANTOM_SAMPLES).toBe(180);
  });
});

describe("Phantom (GDD §4.2)", () => {
  it("replays exactly the last 6 s of movement, starting where you were 6 s ago, then vanishes", () => {
    const world = new World(BLACKSITE);
    const p = world.addPlayer("a", 0);
    place(p, -25, -20);
    const path: { x: number; z: number; yaw: number }[] = [];
    const total = s(8);
    for (let i = 0; i < total; i++) {
      // run east, then north, turning: a path that is easy to tell apart
      const last = i === total - 1;
      tick(world, p, { moveX: i < s(4) ? 1 : 0, moveZ: i < s(4) ? 0 : 1, yaw: i * 0.01, buttons: last ? Q : 0 });
      path.push({ x: p.move.x, z: p.move.z, yaw: p.move.yaw });
    }
    expect(world.phantoms).toHaveLength(1);
    const ph = world.phantoms[0]!;
    expect(ph.owner).toBe(p.id);
    const expected = path.slice(-PHANTOM_SAMPLES);
    for (let k = 0; k < PHANTOM_SAMPLES; k++) {
      tick(world, p); // the real player stands still meanwhile
      expect(world.phantoms).toHaveLength(1);
      expect([ph.move.x, ph.move.z, ph.move.yaw]).toEqual([expected[k]!.x, expected[k]!.z, expected[k]!.yaw]);
    }
    // it started 6 s back, far from where the player is now
    expect(Math.hypot(expected[0]!.x - p.move.x, expected[0]!.z - p.move.z)).toBeGreaterThan(8);
    tick(world, p);
    expect(world.phantoms).toHaveLength(0);
  });

  it("re-makes your footsteps and gunshots (same owner, like the real ones) but never deals damage", () => {
    const world = new World(BLACKSITE);
    const a = world.addPlayer("a", 0);
    const b = world.addPlayer("b", 1);
    place(a, -18, -13);
    place(b, -18, -18); // 5 m ahead of a's aim: a's real burst hits b
    const realShots: [number, number, number][] = [];
    for (let i = 0; i < s(1); i++) {
      for (const e of tick(world, a, { pitch: PITCH_CHEST, buttons: i < 10 ? FIRE : 0 })) if (e.e === "sound" && e.kind === "shot" && !e.echo) realShots.push([e.x, e.y, e.z]);
    }
    expect(realShots.length).toBe(4);
    expect(b.hp).toBeLessThan(MAX_HP);
    b.hp = MAX_HP;
    tick(world, a, { buttons: Q });
    const replay: SimEvent[] = [];
    for (let i = 0; i < s(1.2); i++) replay.push(...tick(world, a));
    const shotSounds = replay.filter((e) => e.e === "sound" && e.kind === "shot" && !e.echo);
    expect(shotSounds.map((e) => (e.e === "sound" ? [e.x, e.y, e.z] : null))).toEqual(realShots);
    for (const e of shotSounds) if (e.e === "sound") expect(e.owner).toBe(a.id);
    expect(replay.filter((e) => e.e === "shot")).toHaveLength(4); // tracers
    expect(replay.filter((e) => e.e === "hit")).toHaveLength(0);
    expect(b.hp).toBe(MAX_HP); // b was standing in the phantom's line of fire the whole time
  });

  it("bullets pass through a phantom with a ripple and no hit marker, and hit whoever is behind it", () => {
    const world = new World(BLACKSITE);
    const a = world.addPlayer("a", 0); // phantom owner
    const c = world.addPlayer("c", 0); // a's teammate, behind the phantom
    const b = world.addPlayer("b", 1); // the shooter
    place(a, -18, -18);
    for (let i = 0; i < s(6); i++) tick(world, a); // a stands at (-18,-18) for 6 s
    place(a, -30, -30); // a leaves
    tick(world, a, { buttons: Q });
    tick(world, null);
    expect(world.phantoms[0]!.move.z).toBe(-18);
    place(b, -18, -13);
    place(c, -18, -20.5);
    const ev = tick(world, b, { pitch: PITCH_CHEST, buttons: FIRE });
    const ripples = ev.filter((e) => e.e === "ripple");
    expect(ripples).toHaveLength(1);
    if (ripples[0]!.e === "ripple") {
      expect(ripples[0]!.phantom).toBe(world.phantoms[0]!.id);
      expect(ripples[0]!.z).toBeCloseTo(-17.7, 1); // front face of the body box
    }
    const hits = ev.filter((e) => e.e === "hit");
    expect(hits).toHaveLength(1);
    if (hits[0]!.e === "hit") expect(hits[0]!.target).toBe(c.id); // through the phantom, into c
    expect(c.hp).toBeLessThan(MAX_HP);
  });

  it("has 2 charges that refill one at a time, 25 s each", () => {
    const world = new World(BLACKSITE);
    const p = world.addPlayer("a", 0);
    place(p, -25, -20);
    for (let i = 0; i < s(6); i++) tick(world, p); // a full history, so each phantom lasts 6 s
    tick(world, p, { buttons: Q });
    tick(world, p);
    tick(world, p, { buttons: Q });
    tick(world, p);
    tick(world, p, { buttons: Q }); // no charge left
    expect(world.phantoms).toHaveLength(2);
    expect(p.abil.phantomCharges).toBe(0);
    for (let i = 0; i < s(PHANTOM.recharge) - 6; i++) tick(world, p);
    expect(p.abil.phantomCharges).toBe(0);
    for (let i = 0; i < 6; i++) tick(world, p);
    expect(p.abil.phantomCharges).toBe(1);
    for (let i = 0; i < s(PHANTOM.recharge); i++) tick(world, p);
    expect(p.abil.phantomCharges).toBe(2);
    expect(p.abil.phantomRecharge).toBe(0);
  });

  it("history is wiped on death: after respawning, a phantom only has the new life", () => {
    const world = new World(BLACKSITE);
    const p = world.addPlayer("a", 0);
    place(p, -10, -22.5);
    for (let i = 0; i < s(3); i++) tick(world, p, { moveZ: 1 });
    world.damagePlayer(p, 999, null, null, false);
    for (let i = 0; i < s(RESPAWN_TIME) + 2; i++) tick(world, p, { buttons: Q }); // Q held while dead: nothing
    expect(world.phantoms).toHaveLength(0);
    expect(p.alive).toBe(true);
    tick(world, p); // release
    tick(world, p, { buttons: Q });
    const ph = world.phantoms[0]!;
    expect(ph.samples.length).toBeLessThan(10); // a few ticks of the new life, not 180 from the old one
    tick(world, p);
    expect(Math.hypot(ph.move.x - p.move.x, ph.move.z - p.move.z)).toBeLessThan(0.01); // at the spawn, not the old path
  });
});

describe("Scan Pulse (GDD §4.3)", () => {
  it("marks pending echoes and phantoms within 20 m, not beyond; real loud steps while active; 1 charge, 40 s", () => {
    const world = new World(BLACKSITE);
    const a = world.addPlayer("a", 0); // scanner
    const e1 = world.addPlayer("near", 1);
    const e2 = world.addPlayer("far", 2);
    place(a, -20, -20);
    place(e1, -20, -12); // 8 m away
    place(e2, 20, 20); // ~57 m away
    // both enemies fire once (residuals pending), e1 records a phantom of standing there
    for (let i = 0; i < 3; i++) {
      tick(world, e1, { buttons: i === 0 ? FIRE : 0 });
      tick(world, e2, { buttons: i === 0 ? FIRE : 0 });
    }
    tick(world, e1, { buttons: Q });
    tick(world, null);
    const ev = tick(world, a, { buttons: F });
    const marks = ev.filter((e) => e.e === "scanMark");
    expect(ev.some((e) => e.e === "scan" && e.owner === a.id)).toBe(true);
    const echoMarks = marks.filter((e) => e.e === "scanMark" && e.kind === "echo");
    expect(echoMarks).toHaveLength(1); // e1's shot residual; e2's is too far
    const phMarks = marks.filter((e) => e.e === "scanMark" && e.kind === "phantom");
    expect(phMarks).toHaveLength(1);
    for (const m of marks) if (m.e === "scanMark") expect(m.owner).toBe(a.id);
    // while active (2 s): e1 runs, its real steps are marked; after it ends, they aren't
    const during: SimEvent[] = [];
    for (let i = 0; i < s(SCAN.duration) - 1; i++) during.push(...tick(world, e1, { moveZ: 1, yaw: Math.PI }));
    const stepMarks = during.filter((e) => e.e === "scanMark" && e.kind === "step");
    expect(stepMarks.length).toBeGreaterThanOrEqual(2);
    for (const m of stepMarks) if (m.e === "scanMark") expect(m.id).toBe(e1.id);
    const after: SimEvent[] = [];
    for (let i = 0; i < s(1); i++) after.push(...tick(world, e1, { moveZ: 1, yaw: Math.PI }));
    expect(after.some((e) => e.e === "scanMark")).toBe(false);
    // one charge, 40 s
    tick(world, a);
    expect(tick(world, a, { buttons: F }).some((e) => e.e === "scan")).toBe(false);
    for (let i = 0; i < s(SCAN.recharge); i++) tick(world, null);
    tick(world, a);
    expect(tick(world, a, { buttons: F }).some((e) => e.e === "scan")).toBe(true);
  });
});

describe("sparring bots and phantoms", () => {
  it("a bot shoots a phantom it can see, sees the ripple, and ignores it from then on", () => {
    const world = new World(BLACKSITE);
    const a = world.addPlayer("a", 0);
    place(a, -18, -18);
    for (let i = 0; i < s(6); i++) tick(world, a);
    place(a, 25, 25); // the real player is far away, out of sight
    tick(world, a, { buttons: Q });
    const bot = world.addBot("Test", 1);
    place(bot, -18, -12);
    bot.move.yaw = 0; // facing -z, toward the phantom
    const phId = world.phantoms[0]!.id;
    let ripples = 0;
    let shotsAfter = 0;
    let learnedAt = -1;
    for (let i = 0; i < s(4.5); i++) {
      for (const e of tick(world, null)) {
        if (e.e === "ripple" && e.shooter === bot.id) ripples++;
        if (e.e === "shot" && e.shooter === bot.id && learnedAt >= 0 && i > learnedAt + 2) shotsAfter++;
      }
      if (learnedAt < 0 && world.brains.get(bot.id)!.fakes.has(phId)) learnedAt = i;
    }
    expect(ripples).toBeGreaterThanOrEqual(1);
    expect(learnedAt).toBeGreaterThan(0);
    expect(shotsAfter).toBe(0);
    expect(a.hp).toBe(MAX_HP);
  });
});
