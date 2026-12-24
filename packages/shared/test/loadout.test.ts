import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN_COMBAT,
  MAX_HP,
  PRIMARIES,
  SOUND,
  TICK_RATE,
  WEAPONS,
  World,
  cleanPrimary,
  currentSpread,
  damageAt,
  decodeClient,
  encode,
  fillWithBots,
  soundRadius,
  type PlayerInput,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

const { FIRE, ADS, CYCLE_PRIMARY } = BTN_COMBAT;
const s = (n: number): number => Math.round(n * TICK_RATE);

function place(p: SimPlayer, x: number, z: number, yaw = 0): void {
  Object.assign(p.move, { x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw, onGround: true });
  p.gun.switchT = 0;
  p.protectT = 0;
}

/** Longline shooter at (10,10) facing north (-z) down an open lane; the target `d` m ahead. */
function lane(d: number): { world: World; a: SimPlayer; b: SimPlayer; fire: (pitch: number) => SimEvent[]; hold: (n: number, buttons: number, pitch: number) => SimEvent[] } {
  const world = new World(BLACKSITE);
  const a = world.addPlayer("a", 0, false, "operative", "longline");
  const b = world.addPlayer("b", 1);
  place(a, 10, 10);
  place(b, 10, 10 - d);
  let seq = 0;
  const hold = (n: number, buttons: number, pitch: number): SimEvent[] => {
    const ev: SimEvent[] = [];
    for (let i = 0; i < n; i++) {
      world.queueInput(a.id, { seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, pitch, buttons, slot: 0 } satisfies PlayerInput);
      world.step();
      ev.push(...world.drainEvents());
    }
    return ev;
  };
  // scope up fully, one shot, then let the bolt cycle and the recoil settle (scope kept up)
  const fire = (pitch: number): SimEvent[] => [...hold(s(0.5), ADS, pitch), ...hold(1, ADS | FIRE, pitch), ...hold(s(1.6), ADS, pitch)];
  return { world, a, b, fire, hold };
}

describe("Longline (GDD §5)", () => {
  // 2026-12-24 (the user): "single shot on the person with the sniper should kill, except if we hit the leg"
  it("scoped: one shot to the head or the body kills; a leg takes two, at 5 m and at 18 m", () => {
    for (const d of [5, 18]) {
      const head = lane(d);
      const ev = head.fire(Math.atan2(1.68 - 1.62, d));
      expect(head.b.alive, `head ${d} m`).toBe(false);
      expect(ev.find((e) => e.e === "kill")).toMatchObject({ weapon: "longline", head: true });
      const body = lane(d);
      body.fire(Math.atan2(1.0 - 1.62, d));
      expect(body.b.alive, `body ${d} m`).toBe(false);
      const leg = lane(d);
      leg.fire(Math.atan2(0.5 - 1.62, d));
      expect(leg.b.alive, `leg ${d} m`).toBe(true);
      expect(leg.b.hp).toBe(MAX_HP - Math.round(WEAPONS.longline.damage * WEAPONS.longline.legMult!));
      leg.fire(Math.atan2(0.5 - 1.62, d));
      expect(leg.b.alive).toBe(false);
    }
    expect(WEAPONS.longline.minDamage).toBeGreaterThanOrEqual(MAX_HP); // one body shot at any range
    expect(WEAPONS.longline.damage * WEAPONS.longline.legMult!).toBeLessThan(MAX_HP); // never one leg shot
    expect(WEAPONS.longline.minDamage * WEAPONS.longline.legMult! * 2).toBeGreaterThanOrEqual(MAX_HP); // two legs do
  });

  it("legs count as body for every other gun", () => {
    for (const id of ["carbine", "wasp", "breacher", "sidewinder"] as const) {
      expect(damageAt(WEAPONS[id], 5, false, true)).toBe(damageAt(WEAPONS[id], 5, false, false));
    }
    expect(damageAt(WEAPONS.longline, 5, false, true)).toBeLessThan(damageAt(WEAPONS.longline, 5, false, false));
  });

  it("is a bolt: one shot per 1.3 s however the trigger is held, 5 in the magazine", () => {
    const { a, hold } = lane(30);
    let shots = 0;
    for (let i = 0; i < s(1.3) * 3; i++) {
      // a fresh press every other tick: still one shot per bolt cycle
      shots += hold(1, ADS | (i % 2 ? 0 : FIRE), 0).filter((e) => e.e === "shot").length;
    }
    expect(shots).toBe(3);
    expect(a.gun.mag[0]).toBe(WEAPONS.longline.mag - 3);
  });

  it("hip fire is wild and the scope closes the spread only when up and still", () => {
    const world = new World(BLACKSITE);
    const a = world.addPlayer("a", 0, false, "operative", "longline");
    place(a, 10, 10);
    const g = a.gun;
    g.ads = 0;
    expect(currentSpread(g, a.move)).toBeGreaterThanOrEqual(0.09);
    g.ads = 0.5;
    expect(currentSpread(g, a.move)).toBeGreaterThan(0.04); // a quick-scope is a gamble
    g.ads = 1;
    expect(currentSpread(g, a.move)).toBeLessThan(0.001);
    a.move.vx = 5;
    expect(currentSpread(g, a.move)).toBeGreaterThan(0.03); // moving while scoped
  });

  it("is loud: its shot is heard across the map; other guns keep the usual radius", () => {
    const shot = (weapon: "longline" | "carbine"): number => soundRadius({ kind: "shot", quiet: false, weapon });
    expect(shot("longline")).toBe(100);
    expect(shot("carbine")).toBe(SOUND.shot);
    expect(soundRadius({ kind: "step", quiet: false, weapon: "longline" })).toBe(SOUND.step);
  });
});

describe("loadout (B11a)", () => {
  it("you spawn with your pick; a pick takes effect at once while spawn-protected, else from the next life", () => {
    const world = new World(BLACKSITE);
    const p = world.addPlayer("p", 0, false, "operative", "wasp");
    expect(p.gun.loadout).toEqual(["wasp", "sidewinder"]);
    world.setPrimary(p.id, "longline");
    expect(p.gun.loadout[0]).toBe("longline");
    expect(p.gun.mag[0]).toBe(WEAPONS.longline.mag);
    p.protectT = 0;
    world.setPrimary(p.id, "breacher");
    expect(p.gun.loadout[0]).toBe("longline"); // mid-life: not yet
    world.damagePlayer(p, 9999, null, null, false);
    for (let i = 0; i < s(10) && !p.alive; i++) world.step();
    expect(p.alive).toBe(true);
    expect(p.gun.loadout).toEqual(["breacher", "sidewinder"]);
    const b = world.addBot("b", 1);
    world.setPrimary(b.id, "longline");
    expect(b.gun.loadout[0]).toBe("carbine"); // bots keep theirs (they don't aim down sights yet)
  });

  it("T swaps the primary only on the practice range; in a match it does nothing (it refilled ammo)", () => {
    for (const [opts, swaps] of [[{ practice: true }, true], [{ match: true, seed: 1 }, false]] as const) {
      const world = new World(BLACKSITE, opts);
      const p = world.addPlayer("p", 0);
      place(p, -25, -20);
      p.gun.mag[0] = 3;
      world.queueInput(p.id, { seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: CYCLE_PRIMARY, slot: 0 });
      world.step();
      expect(p.gun.loadout[0] !== "carbine", JSON.stringify(opts)).toBe(swaps);
      if (!swaps) expect(p.gun.mag[0]).toBe(3);
    }
  });

  it("the four primaries, cleaned on every message; bots in a full match keep the carbine", () => {
    expect(PRIMARIES).toEqual(["carbine", "wasp", "breacher", "longline"]);
    expect(cleanPrimary("longline")).toBe("longline");
    expect(cleanPrimary("sidewinder")).toBe("carbine"); // the sidearm isn't a primary
    expect(cleanPrimary(7)).toBe("carbine");
    expect(decodeClient(encode({ t: "loadout", primary: "wasp" }))).toEqual({ t: "loadout", primary: "wasp" });
    expect(decodeClient(encode({ t: "loadout", primary: "railgun" } as never))).toEqual({ t: "loadout", primary: "carbine" });
    expect(decodeClient(encode({ t: "enter", primary: "longline" }))).toEqual({ t: "enter", primary: "longline" });
    expect(decodeClient(encode({ t: "enter" }))).toEqual({ t: "enter" });
    const world = new World(BLACKSITE, { match: true, seed: 2 });
    fillWithBots(world, "normal");
    expect([...world.players.values()].every((p) => p.gun.loadout[0] === "carbine")).toBe(true);
  });
});
