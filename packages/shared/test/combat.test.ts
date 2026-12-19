import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN_COMBAT,
  CALM_FOR_TEAM_SPAWN,
  MAX_HP,
  RESPAWN_TIME,
  SPAWN_PROTECT,
  TICK_RATE,
  World,
  type PlayerInput,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

const { FIRE } = BTN_COMBAT;
const PITCH_CHEST = Math.atan2(1.0 - 1.62, 5); // from eye height to a chest 5 m away

function inp(seq: number, buttons: number, yaw = 0, pitch = 0, moveZ = 0): PlayerInput {
  return { seq, moveX: 0, moveZ, yaw, pitch, buttons, slot: 0 };
}

function place(p: SimPlayer, x: number, z: number): void {
  p.move.x = x;
  p.move.y = 0;
  p.move.z = z;
  p.move.onGround = true;
  p.gun.switchT = 0;
  p.protectT = 0;
}

/** Shooter at (-18,-13) facing -z, victim 5 m ahead at (-18,-18): open ground in Yard Alpha. */
function duel(world = new World(BLACKSITE)): { world: World; a: SimPlayer; b: SimPlayer; events: SimEvent[]; tap: (n: number) => void } {
  const a = world.addPlayer("a", 0);
  const b = world.addPlayer("b", 1);
  place(a, -18, -13);
  place(b, -18, -18);
  const events: SimEvent[] = [];
  let seq = 0;
  // Tap fire: recoil fully recovers between taps, so every shot lands on the chest.
  const tap = (n: number): void => {
    for (let shot = 0; shot < n; shot++) {
      world.queueInput(a.id, inp(++seq, FIRE, 0, PITCH_CHEST));
      world.step();
      for (let i = 0; i < 12; i++) {
        world.queueInput(a.id, inp(++seq, 0, 0, PITCH_CHEST));
        world.step();
      }
      events.push(...world.drainEvents());
    }
  };
  return { world, a, b, events, tap };
}

function ticks(s: number): number {
  return Math.round(s * TICK_RATE);
}

describe("combat loop (B3)", () => {
  it("4 carbine body shots kill a player: kill event, counters, shooter position on hits", () => {
    const { a, b, events, tap } = duel();
    tap(3);
    expect(b.alive).toBe(true);
    expect(b.hp).toBe(MAX_HP - 3 * 28);
    tap(1);
    expect(b.alive).toBe(false);
    expect(b.hp).toBe(0);
    const kills = events.filter((e) => e.e === "kill");
    expect(kills).toEqual([{ e: "kill", killer: a.id, victim: b.id, weapon: "carbine", head: false }]);
    expect(a.kills).toBe(1);
    expect(b.deaths).toBe(1);
    expect(b.killedBy).toBe(a.id);
    const hits = events.filter((e) => e.e === "hit");
    expect(hits).toHaveLength(4);
    for (const h of hits) if (h.e === "hit") expect([h.sx, h.sz]).toEqual([-18, -13]);
  });

  it("dead players don't move or shoot, but their inputs are used up (the client's pending list drains)", () => {
    const { world, b, tap } = duel();
    tap(4);
    const { x, z } = b.move;
    const mag = b.gun.mag[0];
    for (let i = 1; i <= 30; i++) {
      world.queueInput(b.id, inp(1000 + i, FIRE, 0, 0, 1));
      world.step();
    }
    expect(b.alive).toBe(false);
    expect([b.move.x, b.move.z]).toEqual([x, z]);
    expect(b.gun.mag[0]).toBe(mag);
    expect(b.lastSeq).toBe(1030);
  });

  it("respawns after exactly RESPAWN_TIME at the squad spawn with full hp, a fresh gun and protection", () => {
    const { world, b, tap } = duel();
    tap(4);
    b.gun.mag[0] = 3;
    // tap(4) ran 52 ticks; the kill was on the 40th of them (shot 4 fires on its first tick)
    const remaining = ticks(RESPAWN_TIME) - 13;
    for (let i = 0; i < remaining - 1; i++) world.step();
    expect(b.alive).toBe(false);
    world.step();
    world.drainEvents();
    expect(b.alive).toBe(true);
    expect(b.hp).toBe(MAX_HP);
    expect(b.gun.mag[0]).toBe(25);
    expect(b.protectT).toBe(SPAWN_PROTECT);
    const sp = BLACKSITE.spawns[1]!.some((s) => s.x === b.move.x && s.z === b.move.z);
    expect(sp).toBe(true);
  });

  it("respawns on a living teammate only if they've been out of combat for CALM_FOR_TEAM_SPAWN s", () => {
    for (const calm of [true, false]) {
      const world = new World(BLACKSITE);
      const { b, tap } = duel(world);
      const mate = world.addPlayer("mate", 1);
      place(mate, 10, 3.5); // reactor floor
      tap(4);
      if (!calm) world.damagePlayer(mate, 1, null, null, false); // mate takes damage just before b respawns
      for (let i = 0; i < ticks(RESPAWN_TIME); i++) {
        if (!calm && i === ticks(RESPAWN_TIME) - 30) world.damagePlayer(mate, 1, null, null, false);
        world.step();
      }
      expect(b.alive).toBe(true);
      const onMate = Math.hypot(b.move.x - mate.move.x, b.move.z - mate.move.z) < 0.01;
      expect(onMate).toBe(calm);
      expect(mate.calmT >= CALM_FOR_TEAM_SPAWN).toBe(calm);
    }
  });

  it("friendly fire is off: bullets pass through a teammate and hit the enemy behind", () => {
    const { world, a, b, tap } = duel();
    const mate = world.addPlayer("mate", 0);
    place(mate, -18, -15.5); // between a and b
    tap(4);
    expect(mate.hp).toBe(MAX_HP);
    expect(b.alive).toBe(false);
    expect(a.kills).toBe(1);
  });

  it("spawn protection blocks damage, and firing ends it", () => {
    const { world, b, tap } = duel();
    b.protectT = SPAWN_PROTECT;
    tap(2);
    expect(b.hp).toBe(MAX_HP);
    // b fires once: protection ends
    world.queueInput(b.id, inp(1, FIRE, Math.PI));
    world.step();
    expect(b.protectT).toBe(0);
    tap(1);
    expect(b.hp).toBe(MAX_HP - 28);
  });
});

describe("placeholder sparring bots", () => {
  function skirmish(seconds: number): { world: World; events: SimEvent[] } {
    const world = new World(BLACKSITE);
    const names = ["A", "B", "C", "D", "E", "F", "G", "H"];
    for (let s = 0; s < 4; s++) for (let k = 0; k < 2; k++) world.addBot(names[s * 2 + k]!, s);
    const events: SimEvent[] = [];
    for (let i = 0; i < ticks(seconds); i++) {
      world.step();
      events.push(...world.drainEvents());
    }
    return { world, events };
  }

  it("are tagged [BOT], fight each other, stay on the map, and are deterministic", () => {
    const { world, events } = skirmish(120);
    const kills = events.filter((e) => e.e === "kill");
    const spawns = events.filter((e) => e.e === "spawn");
    for (const p of world.players.values()) {
      expect(p.name.startsWith("[BOT] ")).toBe(true);
      expect(Number.isFinite(p.move.x + p.move.y + p.move.z)).toBe(true);
      expect(p.move.y).toBeGreaterThan(-0.5);
      expect(Math.abs(p.move.x)).toBeLessThan(35);
      expect(Math.abs(p.move.z)).toBeLessThan(35);
    }
    expect(kills.length).toBeGreaterThanOrEqual(3);
    expect(spawns.length).toBeGreaterThanOrEqual(1);
    // no team kills
    const squad = new Map([...world.players.values()].map((p) => [p.id, p.squad]));
    for (const k of kills) if (k.e === "kill") expect(squad.get(k.killer)).not.toBe(squad.get(k.victim));
    // same inputs, same result
    const again = skirmish(120);
    expect(again.events).toEqual(events);
  });
});
