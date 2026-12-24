import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN_COMBAT,
  BoxGrid,
  MAX_HP,
  TICK_DT,
  WEAPONS,
  World,
  damageAt,
  dirFromAngles,
  newGun,
  newMoveState,
  reloadTime,
  stepGun,
  stepPlayer,
  trace,
  type GunState,
  type MoveState,
  type PlayerInput,
  type Target,
  type WeaponId,
} from "../src/index.js";

const { FIRE, ADS, RELOAD, CYCLE_PRIMARY } = BTN_COMBAT;

function inp(seq: number, buttons: number, slot = 0, yaw = 0, pitch = 0): PlayerInput {
  return { seq, moveX: 0, moveZ: 0, yaw, pitch, buttons, slot };
}

/** A ready gun (draw time elapsed) of a given primary. */
function ready(primary: WeaponId = "carbine"): { g: GunState; m: MoveState } {
  const g = newGun(primary);
  g.switchT = 0;
  const m = newMoveState(0, 0, 0);
  m.onGround = true;
  return { g, m };
}

function run(g: GunState, m: MoveState, ticks: number, buttons: number | ((t: number) => number), slot = 0): number {
  let shots = 0;
  for (let t = 0; t < ticks; t++) shots += stepGun(g, m, inp(t + 1, typeof buttons === "function" ? buttons(t) : buttons, slot), 1, TICK_DT).length;
  return shots;
}

describe("fire rate and triggers", () => {
  it("carbine fires 10/s and Wasp 15/s at a 30 Hz tick", () => {
    const a = ready("carbine");
    expect(run(a.g, a.m, 30, FIRE)).toBe(10);
    expect(a.g.mag[0]).toBe(WEAPONS.carbine.mag - 10);
    const b = ready("wasp");
    expect(run(b.g, b.m, 30, FIRE)).toBe(15);
  });

  it("semi-auto fires once per press, never while just holding", () => {
    const { g, m } = ready("sidewinder");
    g.slot = 0;
    g.loadout[0] = "sidewinder";
    expect(run(g, m, 30, FIRE)).toBe(1);
    run(g, m, 1, 0); // release
    // press, release, press: each press after the interval fires
    expect(run(g, m, 30, (t) => (t % 6 < 3 ? FIRE : 0))).toBe(5);
  });

  it("can't fire while switching weapons", () => {
    const { g, m } = ready("carbine");
    expect(run(g, m, 3, FIRE, 1)).toBe(0); // switch to pistol (0.25 s draw)
    expect(g.slot).toBe(1);
    expect(run(g, m, 9, (t) => (t % 2 === 0 ? FIRE : 0), 1)).toBeGreaterThan(0);
  });
});

describe("reloading", () => {
  it("magazine reload with rounds left takes the partial time and draws from reserve", () => {
    const { g, m } = ready("carbine");
    g.mag[0] = 3;
    run(g, m, 1, RELOAD);
    expect(g.reload).toBeCloseTo(WEAPONS.carbine.reloadPartial!, 5); // B16e: 1.6 s, nothing to chamber
    run(g, m, Math.floor(WEAPONS.carbine.reloadPartial! / TICK_DT) - 2, 0);
    expect(g.mag[0]).toBe(3); // not yet
    run(g, m, 3, 0);
    expect(g.mag[0]).toBe(25);
    expect(g.reserve[0]).toBe(100 - 22);
  });

  it("B16e: from empty the reload takes the full time; guns without a partial time always do", () => {
    const { g, m } = ready("carbine");
    g.mag[0] = 0;
    run(g, m, 1, RELOAD);
    expect(g.reload).toBeCloseTo(WEAPONS.carbine.reload, 5); // 2.1 s: chamber a round
    run(g, m, Math.floor(WEAPONS.carbine.reloadPartial! / TICK_DT) + 3, 0);
    expect(g.mag[0]).toBe(0); // the partial time has passed: still loading
    run(g, m, Math.ceil((WEAPONS.carbine.reload - WEAPONS.carbine.reloadPartial!) / TICK_DT) + 1, 0);
    expect(g.mag[0]).toBe(25);
    expect(reloadTime(WEAPONS.carbine, 1)).toBeLessThan(reloadTime(WEAPONS.carbine, 0));
    // B16f: every magazine gun has two times (the user's "Two times, like the rifle"); each partial is quicker
    expect([WEAPONS.wasp, WEAPONS.sidewinder, WEAPONS.longline].map((d) => [reloadTime(d, 3), reloadTime(d, 0)])).toEqual([[1.4, 1.8], [1.1, 1.4], [2.4, 3.0]]);
  });

  it("B16f: a shell into an empty shotgun also closes the pump; the rest take the shell time", () => {
    const def = WEAPONS.breacher;
    expect(reloadTime(def, 0)).toBeCloseTo(def.reload + def.shellChamber!, 5); // 0.8 s
    expect(reloadTime(def, 1)).toBe(def.reload);
    const { g, m } = ready("breacher");
    g.mag[0] = 0;
    run(g, m, 1, RELOAD);
    expect(g.reload).toBeCloseTo(0.8, 5);
    run(g, m, Math.floor(0.5 / TICK_DT) + 2, 0);
    expect(g.mag[0]).toBe(0); // a plain shell's time has passed: still chambering
    run(g, m, Math.ceil(0.3 / TICK_DT), 0);
    expect(g.mag[0]).toBe(1);
    expect(g.reload).toBeGreaterThan(0.4); // the second shell is a plain 0.5 s one
    expect(g.reload).toBeLessThanOrEqual(0.5 + 1e-6);
  });

  it("dry trigger starts a reload; switching cancels it", () => {
    const { g, m } = ready("carbine");
    g.mag[0] = 0;
    run(g, m, 1, FIRE);
    expect(g.reload).toBeGreaterThan(0);
    run(g, m, 1, 0, 1);
    expect(g.reload).toBe(0);
  });

  it("a held aim settles at 1 and stays there; let go, it settles at 0 (no flip back and forth)", () => {
    for (const id of Object.keys(WEAPONS) as WeaponId[]) {
      const { g, m } = ready(id);
      const seen: number[] = [];
      for (let t = 0; t < 120; t++) {
        run(g, m, 1, ADS);
        if (t >= 60) seen.push(g.ads);
      }
      expect(new Set(seen), id).toEqual(new Set([1]));
      const after: number[] = [];
      for (let t = 0; t < 120; t++) {
        run(g, m, 1, 0);
        if (t >= 60) after.push(g.ads);
      }
      expect(new Set(after), id).toEqual(new Set([0]));
    }
  });

  it("shotgun loads shell by shell and a shot interrupts the reload", () => {
    const { g, m } = ready("breacher");
    g.mag[0] = 2;
    run(g, m, 1, RELOAD);
    run(g, m, Math.ceil((WEAPONS.breacher.reload * 2) / TICK_DT) + 1, 0);
    expect(g.mag[0]).toBe(4);
    expect(run(g, m, 1, FIRE)).toBe(1);
    expect(g.reload).toBe(0);
    expect(g.mag[0]).toBe(3);
  });

  it("practice cycle swaps the primary with full ammo", () => {
    const { g, m } = ready("carbine");
    run(g, m, 1, CYCLE_PRIMARY);
    expect(g.loadout[0]).toBe("wasp");
    expect(g.mag[0]).toBe(WEAPONS.wasp.mag);
  });
});

describe("damage", () => {
  it("time-to-kill: carbine 4 body / 2 head, Wasp 5 body, pistol 3 body", () => {
    const shotsToKill = (w: WeaponId, head: boolean) => Math.ceil(MAX_HP / damageAt(WEAPONS[w], 5, head));
    expect(shotsToKill("carbine", false)).toBe(4);
    expect(shotsToKill("carbine", true)).toBe(2);
    expect(shotsToKill("wasp", false)).toBe(5);
    expect(shotsToKill("sidewinder", false)).toBe(3);
    // body TTK in seconds stays inside the GDD's 0.35–0.6 s band (first shot at t=0)
    expect(3 * WEAPONS.carbine.interval).toBeLessThanOrEqual(0.6);
    expect(4 * WEAPONS.wasp.interval).toBeGreaterThanOrEqual(0.25);
  });

  it("damage falls off with range to the minimum", () => {
    expect(damageAt(WEAPONS.carbine, 10, false)).toBe(28);
    expect(damageAt(WEAPONS.carbine, 200, false)).toBe(22);
    expect(damageAt(WEAPONS.breacher, 30, false)).toBe(4);
  });
});

describe("hit resolution", () => {
  const dummy: Target = { id: 7, kind: "dummy", x: 0, y: 0, z: -10, crouched: false, alive: true };
  const grid = new BoxGrid([]);
  void grid;

  it("hits the head when aiming at it, the body otherwise; walls block", () => {
    const eye = 1.62;
    const toHead = Math.atan2(1.65 - eye, 10);
    let d = dirFromAngles(0, toHead);
    let r = trace([], [dummy], 1, 0, eye, 0, d[0], d[1], d[2], 100);
    expect(r.target?.id).toBe(7);
    expect(r.head).toBe(true);
    d = dirFromAngles(0, Math.atan2(1.0 - eye, 10));
    r = trace([], [dummy], 1, 0, eye, 0, d[0], d[1], d[2], 100);
    expect(r.head).toBe(false);
    const wall = { minX: -2, minY: 0, minZ: -5.2, maxX: 2, maxY: 3, maxZ: -5 };
    r = trace([wall], [dummy], 1, 0, eye, 0, d[0], d[1], d[2], 100);
    expect(r.target).toBeNull();
    expect(r.t).toBeCloseTo(5 / Math.cos(Math.atan2(1.0 - eye, 10)), 3);
  });

  it("first aimed carbine shot lands almost exactly on the crosshair", () => {
    const { g, m } = ready("carbine");
    run(g, m, 10, ADS); // fully aimed
    const shots = stepGun(g, m, inp(99, ADS | FIRE), 1, TICK_DT);
    const [x, y, z] = shots[0]!.dirs as [number, number, number];
    const angle = Math.acos(Math.min(1, -z / Math.hypot(x, y, z)));
    expect(angle).toBeLessThan(WEAPONS.carbine.spreadAds * 0.35 + 1e-9);
  });

  it("recoil climbs while spraying, then recovers and the pattern resets", () => {
    const { g, m } = ready("carbine");
    run(g, m, 15, FIRE);
    expect(g.recoilP).toBeGreaterThan(0.05);
    run(g, m, 30, 0);
    expect(g.recoilP).toBeLessThan(0.005);
    expect(g.shotIndex).toBe(0);
  });
});

describe("authority", () => {
  it("World kills a practice dummy with 4 carbine body shots and respawns it", () => {
    const world = new World(BLACKSITE, { practice: true });
    const p = world.addPlayer("t", 0);
    const d = world.dummies[0]!; // (-18, 0, -18)
    p.move.x = -18;
    p.move.z = -13;
    p.move.y = 0;
    p.gun.switchT = 0;
    // face -z toward the dummy, aim at the chest; tap-fire (recoil fully recovers between taps)
    let seq = 0;
    const pitch = Math.atan2(1.0 - 1.62, 5);
    for (let shot = 0; shot < 4; shot++) {
      world.queueInput(p.id, inp(++seq, FIRE, 0, 0, pitch));
      world.step();
      for (let i = 0; i < 12; i++) {
        world.queueInput(p.id, inp(++seq, 0, 0, 0, pitch));
        world.step();
      }
    }
    expect(d.alive).toBe(false);
    for (let i = 0; i < 70; i++) world.step();
    expect(d.alive).toBe(true);
    expect(d.hp).toBe(MAX_HP);
  });

  it("client prediction of the gun matches the authority exactly", () => {
    const world = new World(BLACKSITE, { practice: true });
    const p = world.addPlayer("t", 0);
    const move = JSON.parse(JSON.stringify(p.move)) as typeof p.move;
    const gun = JSON.parse(JSON.stringify(p.gun)) as typeof p.gun;
    for (let i = 1; i <= 150; i++) {
      const buttons = (i % 40 < 25 ? FIRE : 0) | (i % 60 > 30 ? ADS : 0) | (i === 100 ? RELOAD : 0);
      const input = { ...inp(i, buttons, i > 120 ? 1 : 0, 0.5 + i * 0.002, -0.05), moveX: i % 30 < 15 ? 1 : -1 };
      world.queueInput(p.id, input);
      world.step();
      stepPlayer(move, gun, input, world.grid, p.id);
    }
    expect(p.gun).toEqual(gun);
    expect(p.move).toEqual(move);
  });
});
