import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN_ABILITY,
  BTN_COMBAT,
  LAGCOMP,
  TICK_RATE,
  World,
  sanitizeInput,
  type PlayerInput,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

// B8a: a human's shot is judged against where the targets were on that player's screen (input.view).
const { FIRE } = BTN_COMBAT;
const AX = -18;
const AZ = -13;
const PITCH = Math.atan2(1.0 - 1.62, 5); // eye height to a chest 5 m ahead

function place(p: SimPlayer, x: number, z: number): void {
  Object.assign(p.move, { x, y: 0, z, onGround: true, vx: 0, vz: 0 });
  p.gun.switchT = 0;
  p.protectT = 0;
}

/** Shooter `a` at (-18,-13); `b` 5 m ahead at (-18,-18) in Yard Alpha's open ground, then strafing +x. */
function setup(): { w: World; a: SimPlayer; b: SimPlayer; step: (bMoveX?: number, aInput?: Partial<PlayerInput>) => SimEvent[] } {
  const w = new World(BLACKSITE);
  const a = w.addPlayer("a", 0);
  const b = w.addPlayer("b", 1);
  place(a, AX, AZ);
  place(b, AX, -18);
  let sa = 0;
  let sb = 0;
  const step = (bMoveX = 0, aInput: Partial<PlayerInput> = {}): SimEvent[] => {
    w.queueInput(a.id, { seq: ++sa, moveX: 0, moveZ: 0, yaw: 0, pitch: PITCH, buttons: 0, slot: 0, ...aInput });
    w.queueInput(b.id, { seq: ++sb, moveX: bMoveX, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0 });
    w.step();
    return w.drainEvents();
  };
  return { w, a, b, step };
}

/** The yaw that looks from the shooter at (x, -18). */
const yawAt = (x: number): number => Math.atan2(-(x - AX), -(-18 - AZ));
const hits = (ev: SimEvent[], target: number): number => ev.filter((e) => e.e === "hit" && e.target === target).length;

describe("lag compensation (B8a)", () => {
  it("a shot at where a strafing target was on the shooter's screen hits; the same shot judged now misses", () => {
    const { w, b, step } = setup();
    for (let i = 0; i < 10; i++) step(1); // b is running sideways
    const seen = w.tick;
    const seenX = b.move.x;
    for (let i = 0; i < 6; i++) step(1); // 200 ms later: the shot arrives
    expect(b.move.x - seenX).toBeGreaterThan(0.8); // b has really moved on (a body is 0.6 m wide)
    const vt = seen - 0.5; // a fractional tick, between two samples, like a client's render tick
    const xAtVt = (() => {
      const r = setup(); // the same deterministic run, to read b's x half a tick earlier
      for (let i = 0; i < 9; i++) r.step(1);
      const x0 = r.b.move.x;
      r.step(1);
      return (x0 + r.b.move.x) / 2;
    })();
    const now = step(1, { buttons: FIRE, yaw: yawAt(xAtVt), view: vt });
    expect(hits(now, b.id)).toBe(1);
    const hit = now.find((e) => e.e === "hit")!;
    if (hit.e === "hit") expect(hit.dmg).toBeGreaterThan(0);

    // the control: the same aim with no view tick (a bot, or no lag compensation) misses the moving target
    const c = setup();
    for (let i = 0; i < 16; i++) c.step(1);
    expect(hits(c.step(1, { buttons: FIRE, yaw: yawAt(xAtVt) }), c.b.id)).toBe(0);
  });

  it("never rewinds more than LAGCOMP.maxRewindMs, and never into the future", () => {
    const { w, b, step } = setup();
    const back = (LAGCOMP.maxRewindMs * TICK_RATE) / 1000;
    for (let i = 0; i < 30; i++) step(1);
    expect(w.rewindTick(w.tick - 100)).toBe(w.tick - back);
    expect(w.rewindTick(w.tick + 50)).toBe(w.tick);
    expect(w.rewindTick(w.tick - 2.25)).toBe(w.tick - 2.25);
    expect(w.rewindTick(undefined)).toBeNull();
    expect(w.rewindTick(Number.NaN)).toBeNull();
    // aim at where b was a whole second ago and claim that view: clamped, it misses
    const r = setup();
    for (let i = 0; i < 2; i++) r.step(1);
    const oldX = r.b.move.x;
    const oldTick = r.w.tick;
    expect(hits(step(1, { buttons: FIRE, yaw: yawAt(oldX), view: oldTick }), b.id)).toBe(0);
  });

  it("can't hit someone who was dead on the shooter's screen, or who has died since", () => {
    const { w, a, b, step } = setup();
    for (let i = 0; i < 3; i++) step();
    // b dies, then respawns at the squad spawn: on a screen 100 ms behind, b is still dead
    w.damagePlayer(b, 1000, a, "carbine", false);
    expect(b.alive).toBe(false);
    step(); // one tick recorded dead, where b fell: on a screen this far behind, b is a body on the floor
    const deadTick = w.tick;
    b.respawnT = 1e-6; // respawn on the next step (the real path), instead of after RESPAWN_TIME
    step();
    expect(b.alive).toBe(true);
    place(b, AX, -18); // put the living b back in the line of fire, as if it respawned right there
    step();
    expect(hits(step(0, { buttons: FIRE, yaw: 0, view: deadTick }), b.id)).toBe(0);
    for (let i = 0; i < 12; i++) step();
    expect(hits(step(0, { buttons: FIRE, yaw: 0, view: w.tick }), b.id)).toBe(1); // alive on screen: hit
    // dead now, alive on the shooter's screen: no second kill, and the body doesn't stop the bullet either: it
    // goes on to c, standing right behind b
    const c = w.addPlayer("c", 1);
    place(c, AX, -21);
    for (let i = 0; i < 3; i++) step();
    const alive = w.tick;
    for (let i = 0; i < 12; i++) step();
    w.damagePlayer(b, 1000, a, "carbine", false);
    const ev = step(0, { buttons: FIRE, yaw: 0, view: alive });
    expect(hits(ev, b.id)).toBe(0);
    expect(hits(ev, c.id)).toBe(1);
  });

  it("a phantom is rippled where the shooter saw it, and not before it appeared on their screen", () => {
    const { w, b, step } = setup();
    for (let i = 0; i < 6.5 * TICK_RATE; i++) step(); // b stands at (-18,-18) long enough to fill the history
    for (let i = 0; i < 12; i++) step(1); // then sidesteps ~2 m: the 6 s old replay starts where b stood
    expect(b.move.x).toBeGreaterThan(AX + 1.5);
    const before = w.tick;
    // Q: the phantom spawns at the end of this tick
    let sb = 10_000;
    w.queueInput(b.id, { seq: ++sb, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BTN_ABILITY.PHANTOM, slot: 0 });
    step();
    expect(w.phantoms).toHaveLength(1);
    const ph = w.phantoms[0]!;
    expect(Math.hypot(ph.move.x - AX, ph.move.z + 18)).toBeLessThan(0.2);
    for (let i = 0; i < 3; i++) step();
    const ripples = (ev: SimEvent[]): number => ev.filter((e) => e.e === "ripple").length;
    // on a screen still at `before` the phantom isn't there yet: the bullet passes clean through
    expect(ripples(step(0, { buttons: FIRE, yaw: 0, view: before }))).toBe(0);
    for (let i = 0; i < 12; i++) step();
    expect(ripples(step(0, { buttons: FIRE, yaw: 0, view: w.tick - 1 }))).toBe(1);
  });

  it("the input's view tick survives sanitizing only as a finite, non-negative number", () => {
    const base = { seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0 };
    expect(sanitizeInput({ ...base, view: 123.25 })?.view).toBe(123.25);
    expect(sanitizeInput({ ...base, view: -1 })).not.toHaveProperty("view");
    expect(sanitizeInput({ ...base, view: "9" })).not.toHaveProperty("view");
    expect(sanitizeInput({ ...base, view: Number.POSITIVE_INFINITY })).not.toHaveProperty("view");
    expect(sanitizeInput(base)).not.toHaveProperty("view");
  });
});
