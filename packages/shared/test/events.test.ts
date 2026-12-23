import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BOT,
  BTN,
  BTN_COMBAT,
  BTN_INTERACT,
  MAP_EVENT,
  MATCH,
  PLAYER,
  TICK_RATE,
  World,
  findPath,
  nearestNode,
  snapMatch,
  type MapEventKind,
  type PlayerInput,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

const s = (sec: number): number => Math.round(sec * TICK_RATE);

function tick(world: World, inputs: [SimPlayer, Omit<PlayerInput, "seq">][] = []): SimEvent[] {
  for (const [p, i] of inputs) world.queueInput(p.id, { ...i, seq: p.lastSeq + 1 });
  world.step();
  return world.drainEvents();
}

function place(p: SimPlayer, x: number, y: number, z: number, yaw = p.move.yaw): void {
  Object.assign(p.move, { x, y, z, vx: 0, vy: 0, vz: 0, onGround: true, yaw });
  Object.assign(p.lastGround, { x, y, z });
}

/** A match whose event is `kind`, fast-forwarded to `sec` s before it starts. */
function before(kind: MapEventKind, sec: number, seed = 5): World {
  const w = new World(BLACKSITE, { match: true, seed });
  w.match!.forceEvent(kind, sec);
  return w;
}

/** Step until the event is active (at most `max` s). */
function untilActive(w: World, max = 10): void {
  for (let i = 0; i < s(max) && w.match!.event.phase !== "active"; i++) tick(w);
  expect(w.match!.event.phase).toBe("active");
}

describe("map event timeline (B6b)", () => {
  it("a seed draws one kind, the same every time; all five kinds occur across seeds", () => {
    const kind = (seed: number): MapEventKind => new World(BLACKSITE, { match: true, seed }).match!.event.kind;
    expect(kind(11)).toBe(kind(11));
    const kinds = new Set(Array.from({ length: 40 }, (_, i) => kind(i + 1)));
    expect([...kinds].sort()).toEqual(["alarm", "lockdown", "power", "surge", "vent"]);
  });

  it("the event doesn't change which core sites and terminal a seed picks (its own hash stream)", () => {
    const w = new World(BLACKSITE, { match: true, seed: 2 });
    const forced = new World(BLACKSITE, { match: true, seed: 2, event: "lockdown" });
    expect(forced.match!.cores.map((c) => c.site)).toEqual(w.match!.cores.map((c) => c.site));
    expect(forced.match!.terminal).toBe(w.match!.terminal);
    // and not the later rolls either: the first terminal move picks the same terminal, forced event or not
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const next = (event?: MapEventKind): number => {
        const x = new World(BLACKSITE, { match: true, seed, ...(event ? { event } : {}) });
        x.match!.terminalT = MATCH.terminalWarn + 0.01;
        for (let i = 0; i < 3; i++) tick(x);
        return x.match!.nextTerminal;
      };
      expect(next("power")).toBe(next());
    }
  });

  it("warned 5 s ahead, starts when the clock reads 3:00, lasts its duration, then ends", () => {
    for (const kind of ["power", "lockdown", "alarm"] as const) {
      const w = new World(BLACKSITE, { match: true, seed: 1, event: kind });
      const m = w.match!;
      m.event.startAt = MAP_EVENT.at; // what an unforced match uses
      m.timeLeft = MAP_EVENT.at + MAP_EVENT.warn + 1;
      const seen: { action: string; left: number }[] = [];
      for (let i = 0; i < s(1 + MAP_EVENT.warn + MAP_EVENT.duration[kind] + 1); i++) {
        for (const e of tick(w)) if (e.e === "mapEvent") seen.push({ action: e.action, left: m.timeLeft });
      }
      expect(seen.map((x) => x.action), kind).toEqual(["warn", "start", "end"]);
      expect(seen[0]!.left).toBeCloseTo(MAP_EVENT.at + MAP_EVENT.warn, 1);
      expect(seen[1]!.left).toBeCloseTo(MAP_EVENT.at, 1);
      expect(seen[1]!.left - seen[2]!.left).toBeCloseTo(MAP_EVENT.duration[kind], 1);
      expect(m.event.phase).toBe("done");
    }
  });

  it("?event= forces the kind and moves it to 25 s into the match", () => {
    const w = new World(BLACKSITE, { match: true, seed: 9, event: "alarm" });
    let startedAt = -1;
    for (let i = 0; i < s(30) && startedAt < 0; i++) if (tick(w).some((e) => e.e === "mapEvent" && e.action === "start")) startedAt = i + 1;
    expect(w.match!.event.kind).toBe("alarm");
    expect(Math.abs(startedAt - s(MAP_EVENT.forcedAt))).toBeLessThanOrEqual(1);
  });

  it("the snapshot carries the event, with the sealed doors", () => {
    const w = before("lockdown", 0);
    untilActive(w);
    const snap = snapMatch(w.match!);
    expect(snap.event.kind).toBe("lockdown");
    expect(snap.event.phase).toBe("active");
    expect(snap.event.doors).toHaveLength(MAP_EVENT.lockdownDoors);
    expect(snap.event.doors).toEqual(w.sealed);
  });
});

describe("Lockdown (B6b)", () => {
  it("seals 2 different doors: walls for movement and bullets while sealed, open again after 30 s", () => {
    const w = before("lockdown", 0);
    const p = w.addPlayer("me", 0);
    untilActive(w);
    const doors = w.match!.event.doors;
    expect(new Set(doors).size).toBe(2);
    const d = BLACKSITE.doors[doors[0]!]!.box;
    const thinX = d.maxX - d.minX < d.maxZ - d.minZ;
    const cx = (d.minX + d.maxX) / 2;
    const cz = (d.minZ + d.maxZ) / 2;
    // stand 1.5 m to one side, face the door, run at it for 1.5 s
    const sx = thinX ? cx - 1.5 : cx;
    const sz = thinX ? cz : cz - 1.5;
    const yaw = Math.atan2(-(cx - sx), -(cz - sz));
    const side = (): number => (thinX ? Math.sign(p.move.x - cx) : Math.sign(p.move.z - cz));
    place(p, sx, 0, sz, yaw);
    for (let i = 0; i < s(1.5); i++) tick(w, [[p, { moveX: 0, moveZ: 1, yaw, pitch: 0, buttons: 0, slot: 0 }]]);
    expect(side()).toBe(-1);
    // a bullet stops at the door
    const r = w.solids === BLACKSITE.boxes ? null : w.solids;
    expect(r).not.toBeNull();
    // after the lockdown the same run goes through
    for (let i = 0; i < s(MAP_EVENT.duration.lockdown) && w.match!.event.phase === "active"; i++) tick(w);
    expect(w.sealed).toEqual([]);
    expect(w.solids).toBe(BLACKSITE.boxes);
    place(p, sx, 0, sz, yaw);
    for (let i = 0; i < s(1.5); i++) tick(w, [[p, { moveX: 0, moveZ: 1, yaw, pitch: 0, buttons: 0, slot: 0 }]]);
    expect(side()).toBe(1);
  });

  it("shots and bot sight stop at a sealed door", async () => {
    const { trace } = await import("../src/index.js");
    const w = new World(BLACKSITE);
    const d = BLACKSITE.doors[0]!.box;
    const thinX = d.maxX - d.minX < d.maxZ - d.minZ;
    const cx = (d.minX + d.maxX) / 2;
    const cz = (d.minZ + d.maxZ) / 2;
    const [ox, oz, dx, dz] = thinX ? [cx - 3, cz, 1, 0] : [cx, cz - 3, 0, 1];
    expect(trace(w.solids, [], -1, ox, 1.5, oz, dx, 0, dz, 6).t).toBeGreaterThan(5.9); // open
    w.setDoors([0]);
    expect(trace(w.solids, [], -1, ox, 1.5, oz, dx, 0, dz, 6).t).toBeLessThan(3.1); // sealed: hits the door
    // a real shot in the World: an enemy 2 m behind the door is hit while it's open, not while it's sealed
    const hitThrough = (sealed: boolean): boolean => {
      const x = new World(BLACKSITE);
      const a = x.addPlayer("a", 0);
      const b = x.addPlayer("b", 1);
      a.protectT = 0;
      b.protectT = 0;
      a.gun.switchT = 0; // ready to fire now
      place(a, ox, d.minY, oz, Math.atan2(-dx, -dz));
      place(b, ox + dx * 5, d.minY, oz + dz * 5);
      if (sealed) x.setDoors([0]);
      const pitch = Math.atan2(1.0 - 1.62, 5); // eye to chest, 5 m away
      x.queueInput(a.id, { seq: a.lastSeq + 1, moveX: 0, moveZ: 0, yaw: Math.atan2(-dx, -dz), pitch, buttons: BTN_COMBAT.FIRE, slot: 0 });
      x.step();
      return x.drainEvents().some((e) => e.e === "hit" && e.target === b.id);
    };
    expect(hitThrough(false)).toBe(true);
    expect(hitThrough(true)).toBe(false);
  });

  it("nobody is sealed inside a door: a player in the doorway is pushed out to the nearer side", () => {
    for (let i = 0; i < BLACKSITE.doors.length; i++) {
      const w = new World(BLACKSITE);
      const p = w.addPlayer("me", 0);
      const d = BLACKSITE.doors[i]!.box;
      const thinX = d.maxX - d.minX < d.maxZ - d.minZ;
      const cx = (d.minX + d.maxX) / 2;
      const cz = (d.minZ + d.maxZ) / 2;
      place(p, thinX ? cx + 0.1 : cx, 0, thinX ? cz : cz + 0.1); // just past the middle: goes out on the + side
      w.setDoors([i]);
      const r = PLAYER.radius;
      const body = { minX: p.move.x - r, maxX: p.move.x + r, minY: p.move.y + 0.05, maxY: p.move.y + PLAYER.heightStand, minZ: p.move.z - r, maxZ: p.move.z + r };
      expect(w.grid.anyOverlap(body), BLACKSITE.doors[i]!.name).toBe(false);
      expect(thinX ? p.move.x > cx : p.move.z > cz).toBe(true);
      expect(Math.hypot(p.move.x - cx, p.move.z - cz)).toBeLessThan(1);
    }
  });

  it("whichever 2 doors seal, every spawn, core site and terminal stays reachable (and each door cuts the nav)", () => {
    const w = new World(BLACKSITE);
    const g = w.nav;
    const pts = [...BLACKSITE.spawns.map((sp) => sp[0]!), ...BLACKSITE.coreSites, ...BLACKSITE.terminals];
    const nodes = pts.map((q) => nearestNode(g, q.x, q.y, q.z, w.grid));
    const n = BLACKSITE.doors.length;
    for (let a = 0; a < n; a++) {
      w.setDoors([a]);
      expect(w.navBlocked!.size, BLACKSITE.doors[a]!.name).toBeGreaterThan(0);
      for (let b = a + 1; b < n; b++) {
        w.setDoors([a, b]);
        for (let k = 1; k < nodes.length; k++) {
          expect(findPath(g, nodes[0]!, nodes[k]!, w.navBlocked), `${a},${b} → ${k}`).not.toBeNull();
          expect(findPath(g, nodes[k]!, nodes[0]!, w.navBlocked), `${a},${b} ← ${k}`).not.toBeNull();
        }
      }
    }
    // and with every door sealed at once, too (the hatches, tunnels and the deck still connect it all)
    w.setDoors(BLACKSITE.doors.map((_, i) => i));
    for (let k = 1; k < nodes.length; k++) expect(findPath(g, nodes[0]!, nodes[k]!, w.navBlocked), `all → ${k}`).not.toBeNull();
  });

  it("bots re-plan around sealed doors: no cut edge left in a path, and they keep moving", () => {
    const w = new World(BLACKSITE, { match: true, seed: 4 });
    const bots = [0, 1, 2, 3].map((q) => w.addBot(`b${q}`, q, "normal", "aggressive"));
    for (let i = 0; i < s(5); i++) tick(w);
    w.setDoors(BLACKSITE.doors.map((_, i) => i)); // every door: the worst case
    const from = bots.map((b) => ({ x: b.move.x, z: b.move.z }));
    let inDoor = 0;
    for (let i = 0; i < s(25); i++) {
      tick(w);
      for (const b of bots) {
        const brain = w.brains.get(b.id)!;
        const n = w.nav.x.length;
        for (let k = Math.max(brain.pathI, 1); k < brain.path.length; k++) expect(w.navBlocked!.has(brain.path[k - 1]! * n + brain.path[k]!)).toBe(false);
        for (const d of BLACKSITE.doors) if (b.move.x > d.box.minX && b.move.x < d.box.maxX && b.move.z > d.box.minZ && b.move.z < d.box.maxZ) inDoor++;
      }
    }
    expect(inDoor).toBe(0);
    const moved = bots.filter((b, i) => Math.hypot(b.move.x - from[i]!.x, b.move.z - from[i]!.z) > 5 || !b.alive);
    expect(moved.length).toBeGreaterThanOrEqual(3);
  }, 30000);

  it("the match ending during a lockdown opens the doors", () => {
    const w = before("lockdown", 0);
    untilActive(w);
    expect(w.sealed.length).toBe(2);
    w.match!.timeLeft = 0.01;
    tick(w);
    expect(w.match!.over).toBe(true);
    expect(w.sealed).toEqual([]);
    // the snapshot says the event is over, so clients open their doors and bring the lights back too
    expect(snapMatch(w.match!).event.phase).toBe("done");
  });
});

describe("Power Failure (B6b)", () => {
  it("bots see only 20 m in the dark, 42 m otherwise", () => {
    const w = before("power", 3);
    // the north maintenance tunnel: 22 m of clear floor
    const bot = w.addBot("b", 1, "hard", "defensive");
    const enemy = w.addPlayer("me", 0);
    const yaw = -Math.PI / 2; // facing +x
    enemy.protectT = 1e9; // the bot hunts it in the dark: keep it alive for the last check
    const seen = (): boolean => {
      const b = w.brains.get(bot.id)!;
      b.target = 0;
      // hold both in place, the bot facing the enemy, for 2 sight checks (every 3rd tick)
      for (let i = 0; i < 6; i++) {
        place(bot, -10.5, 0, -33.2, yaw);
        place(enemy, 11, 0, -33.2);
        b.yaw = yaw;
        tick(w);
      }
      return b.target === enemy.id;
    };
    expect(seen()).toBe(true); // before the event: 21.5 m < 42 m
    untilActive(w);
    expect(seen()).toBe(false); // dark: 21.5 m > 20 m
    for (let i = 0; i < s(MAP_EVENT.duration.power) && w.match!.event.phase === "active"; i++) tick(w);
    expect(seen()).toBe(true);
    expect(MAP_EVENT.powerSight).toBeLessThan(BOT.viewDist);
  });
});

describe("Alarm Sweep (B6b)", () => {
  /** Circle-run (strafe while turning) in open ground; `buttons` adds walk / crouch. */
  function circle(w: World, p: SimPlayer, ticks: number, buttons: number): SimEvent[] {
    const out: SimEvent[] = [];
    for (let i = 0; i < ticks; i++) {
      out.push(...tick(w, [[p, { moveX: 1, moveZ: 0, yaw: p.move.yaw + 0.06, pitch: 0, buttons, slot: 0 }]]));
    }
    return out;
  }

  it("once a second, anyone running is pinged to everyone; walking and crouching are not", () => {
    for (const [buttons, want] of [
      [0, MAP_EVENT.duration.alarm],
      [BTN.WALK, 0],
      [BTN.CROUCH, 0],
    ] as const) {
      const w = before("alarm", 2);
      const p = w.addPlayer("me", 0);
      place(p, -22, 0, -17); // open yard: the circle (r ≈ 2.8 m) touches nothing
      const pings = circle(w, p, s(2 + MAP_EVENT.duration.alarm + 2), buttons).filter((e) => e.e === "alarmPing");
      expect(pings.length, `buttons ${buttons}`).toBe(want);
      for (const e of pings) if (e.e === "alarmPing") expect(Math.hypot(e.x + 22, e.z + 17)).toBeLessThan(8); // where the runner was
    }
  });

  it("no pings outside the event", () => {
    const w = new World(BLACKSITE, { match: true, seed: 1 });
    const p = w.addPlayer("me", 0);
    place(p, -22, 0, -17);
    expect(circle(w, p, s(5), 0).some((e) => e.e === "alarmPing")).toBe(false);
  });

  it("quiet bots walk while it lasts (running gets you pinged); a bot goes after an enemy's ping", () => {
    const w = before("alarm", 1);
    const walker = w.addBot("w", 1, "normal", "defensive");
    const runner = w.addPlayer("me", 0);
    place(runner, -22, 0, -17);
    place(walker, -17, 0, 6); // Medical Bay, 23 m away
    w.match!.cores.length = 0; // no core to commit to: the bot is free to react // Medical Bay side, 21 m away
    untilActive(w);
    let fastest = 0;
    for (let i = 0; i < s(6); i++) {
      tick(w, [[runner, { moveX: 1, moveZ: 0, yaw: runner.move.yaw + 0.06, pitch: 0, buttons: 0, slot: 0 }]]);
      const b = w.brains.get(walker.id)!;
      // from 0.25 s in: it was running before the alarm, and slowing down takes a few ticks
      if (b.state !== "fight" && i >= s(0.25)) fastest = Math.max(fastest, Math.hypot(walker.move.vx, walker.move.vz));
    }
    const b = w.brains.get(walker.id)!;
    expect(b.stats.pings).toBeGreaterThan(0);
    expect(fastest).toBeLessThanOrEqual(PLAYER.speedWalk + 0.05);
    expect(["investigate", "fight"]).toContain(b.state);
    expect(MATCH.time).toBe(420);
  });
});

describe("Core Surge (B12)", () => {
  const site = BLACKSITE.surgeSite!;
  it("a bonus core appears at the map's centre for 30 s, and vanishes if nobody touched it", () => {
    const w = before("surge", 2);
    expect(w.match!.cores).toHaveLength(MATCH.cores);
    const ev: SimEvent[] = [];
    for (let i = 0; i < s(3) && w.match!.event.phase !== "active"; i++) ev.push(...tick(w));
    const bonus = w.match!.cores.find((c) => c.bonus)!;
    expect(bonus).toBeDefined();
    expect([bonus.x, bonus.y, bonus.z]).toEqual([site.x, site.y, site.z]);
    expect(ev.some((e) => e.e === "core" && e.action === "spawn" && e.core === bonus.id)).toBe(true);
    expect(snapMatch(w.match!).cores.some((c) => c.id === bonus.id)).toBe(true);
    const later: SimEvent[] = [];
    for (let i = 0; i < s(MAP_EVENT.duration.surge) + 2; i++) later.push(...tick(w));
    expect(w.match!.event.phase).toBe("done");
    expect(w.match!.cores.some((c) => c.id === bonus.id)).toBe(false);
    expect(later.some((e) => e.e === "core" && e.action === "expire" && e.core === bonus.id)).toBe(true);
    expect(w.match!.cores).toHaveLength(MATCH.cores);
  });

  it("taken, it outlasts the surge and scores 1 like any core, but nothing replaces it", () => {
    const w = before("surge", 1);
    const p = w.addPlayer("p", 0);
    p.protectT = 0;
    untilActive(w);
    place(p, site.x + 0.5, site.y, site.z);
    for (let i = 0; i < s(MATCH.pickupTime) + 3; i++) tick(w, [[p, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BTN_INTERACT, slot: 0 }]]);
    const bonus = w.match!.carried(p)!;
    expect(bonus?.bonus).toBe(true);
    for (let i = 0; i < s(MAP_EVENT.duration.surge); i++) tick(w);
    expect(w.match!.event.phase).toBe("done");
    expect(w.match!.carried(p)).toBe(bonus); // still in play
    const t = w.match!.activeTerminal;
    place(p, t.x, t.y, t.z);
    for (let i = 0; i < s(MATCH.uploadTime) + 3 && w.match!.carried(p); i++) tick(w);
    expect(w.match!.scores[0]).toBe(1);
    for (let i = 0; i < s(MATCH.coreRespawn + 2); i++) tick(w);
    expect(w.match!.cores.filter((c) => c.state !== "carried")).toHaveLength(MATCH.cores); // the two usual ones, no third
  });
});

describe("Vent Purge (B12)", () => {
  const tunnel = { x: -6, y: 0, z: -33 }; // the North Tunnel core site
  it("hurts anyone in the Maintenance Tunnels while it runs (15 a second), nobody outside, nothing during the warning", () => {
    const w = before("vent", 3);
    const a = w.addPlayer("in", 0);
    const b = w.addPlayer("out", 1);
    for (const p of [a, b]) p.protectT = 0;
    place(a, tunnel.x, tunnel.y, tunnel.z);
    place(b, 0, 0, -17);
    expect(w.match!.inVent(a.move.x, 0.5, a.move.z)).toBe(true);
    expect(w.match!.inVent(b.move.x, 0.5, b.move.z)).toBe(false);
    for (let i = 0; i < s(2); i++) tick(w);
    expect(w.match!.event.phase).toBe("warn");
    expect(a.hp).toBe(100);
    untilActive(w);
    for (let i = 0; i < s(2); i++) tick(w);
    expect(a.hp).toBeGreaterThanOrEqual(100 - 2 * MAP_EVENT.ventDps - MAP_EVENT.ventDps * MAP_EVENT.ventEvery);
    expect(a.hp).toBeLessThanOrEqual(100 - 2 * MAP_EVENT.ventDps + 1);
    expect(b.hp).toBe(100);
    for (let i = 0; i < s(8); i++) tick(w);
    expect(a.alive).toBe(false); // stayed in: dead within 7 s
    expect(b.hp).toBe(100);
  });

  it("from the warning, bots walk out of the tunnels and stay out until it ends; the nav is whole again after", () => {
    const w = new World(BLACKSITE, { match: true, seed: 5 });
    const bot = w.addBot("vent", 1, "normal");
    bot.protectT = 0;
    place(bot, tunnel.x, tunnel.y, tunnel.z);
    // it is checking out a sound further down the tunnel (a goal inside the zone, which the cut doesn't stop)
    tick(w);
    const b = w.brains.get(bot.id)!;
    const goal = { x: 4, y: 0, z: -33 };
    Object.assign(b, { state: "investigate", hasGoal: true, goalX: goal.x, goalY: goal.y, goalZ: goal.z, soundAt: w.tick, soundPri: 9, pathI: 0 });
    b.path = findPath(w.nav, nearestNode(w.nav, bot.move.x, bot.move.y, bot.move.z, w.grid), nearestNode(w.nav, goal.x, goal.y, goal.z)) ?? [];
    expect(b.path.length).toBeGreaterThan(5);
    w.match!.forceEvent("vent", MAP_EVENT.warn);
    tick(w);
    expect(w.match!.event.phase).toBe("warn");
    expect(w.navBlocked?.size ?? 0).toBeGreaterThan(0);
    let outAt = -1;
    let backIn = false;
    for (let i = 0; i < s(MAP_EVENT.warn + MAP_EVENT.duration.vent) && w.match!.event.phase !== "done"; i++) {
      tick(w);
      const inside = w.match!.inVent(bot.move.x, bot.move.y + 0.5, bot.move.z);
      if (!inside && outAt < 0) outAt = i;
      if (inside && outAt >= 0) backIn = true;
    }
    expect(outAt).toBeGreaterThanOrEqual(0);
    expect(outAt / TICK_RATE).toBeLessThan(MAP_EVENT.warn + 2); // out about when it starts (tunnels are 4 m wide, exits every few metres)
    expect(backIn).toBe(false);
    expect(bot.alive).toBe(true);
    for (let i = 0; i < 3; i++) tick(w);
    expect(w.navBlocked).toBeNull();
  });
});
