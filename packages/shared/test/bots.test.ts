import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN_COMBAT,
  BoxGrid,
  TICK_DT,
  TICK_RATE,
  World,
  newMoveState,
  stepMovement,
  botThink,
  buildNav,
  findPath,
  nearestNode,
  newBrain,
  trace,
  type BotLevel,
  type BotView,
  type PlayerInput,
  type SimEvent,
  type SimPlayer,
  type SoundEvent,
} from "../src/index.js";

const s = (sec: number): number => Math.round(sec * TICK_RATE);
const grid = new BoxGrid(BLACKSITE.boxes);
/** Every named place a bot must be able to reach: spawns, core sites, terminals (both floors). */
const PLACES = [...BLACKSITE.spawns.flat(), ...BLACKSITE.coreSites, ...BLACKSITE.terminals];

function place(p: SimPlayer, x: number, y: number, z: number, yaw = 0): void {
  Object.assign(p.move, { x, y, z, yaw, vx: 0, vy: 0, vz: 0, onGround: true, crouched: false });
  p.gun.switchT = 0;
  p.protectT = 0;
}

function sees(world: World, from: SimPlayer, to: SimPlayer): boolean {
  const ex = from.move.x, ey = from.move.y + 1.6, ez = from.move.z;
  const dx = to.move.x - ex, dy = to.move.y + 1.6 - ey, dz = to.move.z - ez;
  const d = Math.hypot(dx, dy, dz);
  return trace(world.map.boxes, [], -1, ex, ey, ez, dx / d, dy / d, dz / d, d).t >= d - 0.05;
}

describe("nav graph (B5a)", () => {
  const t0 = Date.now();
  const g = buildNav(BLACKSITE, grid);
  const buildMs = Date.now() - t0;

  it("builds fast enough to make at match start, and covers both floors", () => {
    expect(buildMs).toBeLessThan(1500); // ~100 ms measured; built once per map and cached
    expect(g.x.length).toBeGreaterThan(3000);
    let upper = 0;
    for (const y of g.y) if (y > 4) upper++;
    expect(upper).toBeGreaterThan(300); // catwalks and decks are on the graph (reached by the stairs)
  });

  it("puts every spawn, core site and terminal on the graph, and links every pair", () => {
    for (const p of PLACES) {
      const n = nearestNode(g, p.x, p.y, p.z);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(Math.hypot(g.x[n]! - p.x, g.z[n]! - p.z)).toBeLessThan(1.2);
      expect(Math.abs(g.y[n]! - p.y)).toBeLessThan(0.5);
    }
    for (const a of PLACES) {
      for (const b of PLACES) {
        const path = findPath(g, nearestNode(g, a.x, a.y, a.z), nearestNode(g, b.x, b.y, b.z));
        expect(path, `${a.name ?? `${a.x},${a.z}`} → ${b.name ?? `${b.x},${b.z}`}`).not.toBeNull();
      }
    }
  });

  it("every edge is a walk the movement code really makes (checked here on 1 node in 5)", () => {
    let checked = 0;
    for (let i = 0; i < g.x.length; i += 5) {
      for (const j of g.edges[i]!) {
        const m = newMoveState(g.x[i]!, g.y[i]!, g.z[i]!);
        m.onGround = true;
        let ok = false;
        for (let t = 0; t < 30 && !ok; t++) {
          const yaw = Math.atan2(-(g.x[j]! - m.x), -(g.z[j]! - m.z));
          stepMovement(m, { seq: t, moveX: 0, moveZ: 1, yaw, pitch: 0, buttons: 0, slot: 0 }, grid, TICK_DT);
          ok = Math.hypot(g.x[j]! - m.x, g.z[j]! - m.z) < 0.25 && Math.abs(m.y - g.y[j]!) < 0.1 && m.onGround;
        }
        expect(ok, `edge ${g.x[i]},${g.y[i]},${g.z[i]} → ${g.x[j]},${g.y[j]},${g.z[j]}`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(4000);
  });
});

describe("nav graph on a made-up map", () => {
  it("never links two ledges across a gap the player would fall through", () => {
    const box = (minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number) => ({ minX, minY, minZ, maxX, maxY, maxZ, mat: "floor" as const });
    // floor, two 3 m high platforms with a 0.9 m gap at x 1.55..2.45, and a stair-free ramp of crates nowhere
    const boxes = [box(-6, -1, -6, 6, 0, 6), box(-6, 0, -2, 1.55, 3, 2), box(2.45, 0, -2, 6, 3, 2)];
    const map = {
      name: "gap", boxes, decor: [], zones: [], lights: [], coreSites: [], terminals: [],
      spawns: [[{ x: 0.5, y: 3, z: 0.5 }]],
      bounds: { minX: -6, minY: -1, minZ: -6, maxX: 6, maxY: 6, maxZ: 6 },
    };
    const gg = new BoxGrid(boxes);
    const g = buildNav(map, gg);
    const a = nearestNode(g, 1.5, 3, 0.5);
    expect(g.y[a]).toBe(3);
    for (const j of g.edges[a]!) expect(g.x[j]!).toBeLessThan(2); // nothing across the gap
    // and the platforms really are an island: the graph holds only the spawn's platform
    for (let i = 0; i < g.x.length; i++) expect(g.x[i]!).toBeLessThan(1.6);
  });
});

describe("bot movement uses the real movement code", () => {
  it("walks from its spawn to every core site and terminal, upstairs included", () => {
    const world = new World(BLACKSITE);
    const bot = world.addBot("Walker", 0);
    const b = world.brains.get(bot.id)!;
    const sp = BLACKSITE.spawns[0]![0]!;
    for (const goal of [...BLACKSITE.coreSites, ...BLACKSITE.terminals]) {
      place(bot, sp.x, sp.y, sp.z, sp.yaw ?? 0);
      Object.assign(b, newBrain()); // a fresh head for each trip
      // "you were shot from there": the bot goes to look
      b.alertAt = world.tick;
      [b.alertX, b.alertY, b.alertZ] = [goal.x, goal.y, goal.z];
      let best = Infinity;
      for (let i = 0; i < s(45) && best > 1.2; i++) {
        world.step();
        world.drainEvents();
        if (Math.abs(bot.move.y - goal.y) < 0.4) best = Math.min(best, Math.hypot(bot.move.x - goal.x, bot.move.z - goal.z));
      }
      expect(best, `reached ${goal.name}`).toBeLessThanOrEqual(1.2); // nodes are 1 m apart
    }
  });
});

/** A bot of squad 1 and a silent player of squad 0 placed by the caller. */
function pair(level: BotLevel = "normal"): { world: World; bot: SimPlayer; me: SimPlayer } {
  const world = new World(BLACKSITE);
  const me = world.addPlayer("me", 0);
  const bot = world.addBot("Ear", 1, level);
  world.brains.get(bot.id)!.level = level;
  return { world, bot, me };
}

describe("bot hearing (SoundEvents only, no wallhack)", () => {
  it("does not see an enemy through a wall, even close", () => {
    const { world, bot, me } = pair();
    // the enemy stands in Security Checkpoint, the bot on the reactor floor facing the wall between them
    place(me, -6, 0, -14);
    place(bot, -6, 0, -10, 0);
    expect(sees(world, bot, me)).toBe(false);
    me.move.y -= 0.5; // chest height too: the wall hides all of it
    expect(sees(world, bot, me)).toBe(false);
    me.move.y += 0.5;
    for (let i = 0; i < s(1); i++) world.step();
    expect(world.brains.get(bot.id)!.target).toBe(0);
  });

  it("goes to investigate an enemy gunshot it can't see, and ignores a teammate's", () => {
    for (const mate of [false, true]) {
      const world = new World(BLACKSITE);
      const shooter = world.addPlayer("gun", mate ? 1 : 0);
      const bot = world.addBot("Ear", 1);
      place(shooter, -25, 0, -25);
      place(bot, 25, 0, -25, 0); // 50 m away, rooms and walls between: heard, not seen
      expect(sees(world, bot, shooter)).toBe(false);
      for (let i = 0; i < 3; i++) world.step();
      const fire: PlayerInput = { seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BTN_COMBAT.FIRE, slot: 0 };
      world.queueInput(shooter.id, fire);
      for (let i = 0; i < 3; i++) world.step();
      const b = world.brains.get(bot.id)!;
      if (mate) {
        expect(b.state).toBe("roam");
        expect(b.stats.heard).toBe(0);
      } else {
        expect(b.state).toBe("investigate");
        expect(Math.hypot(b.goalX - shooter.move.x, b.goalZ - shooter.move.z)).toBeLessThan(0.5);
        expect(b.path.length).toBeGreaterThan(10);
      }
    }
  });

  it("is fooled by residual echoes more often on easy than on hard", () => {
    const world = new World(BLACKSITE);
    const bot = world.addBot("Ear", 1);
    place(bot, 20, 0, 20, 0);
    const echo: SoundEvent = { e: "sound", kind: "shot", owner: 99, x: 10, y: 0, z: 20, echo: true, quiet: false, weapon: "carbine" };
    const fooled = (level: BotLevel): number => {
      let n = 0;
      for (let t = 0; t < 400; t++) {
        const b = newBrain(level);
        const view: BotView = { map: BLACKSITE, grid: world.grid, nav: world.nav, tick: t, bodies: [], sounds: [echo], squadOf: () => 0 };
        botThink(bot, b, view);
        expect(b.stats.fooled + b.stats.discerned).toBe(1);
        // a believed echo sends the bot to the spot; a recognised one changes nothing
        expect(b.state).toBe(b.stats.fooled ? "investigate" : "roam");
        n += b.stats.fooled;
      }
      return n / 400;
    };
    const easy = fooled("easy");
    const normal = fooled("normal");
    const hard = fooled("hard");
    expect(easy).toBeGreaterThan(0.8); // discern 0.1
    expect(normal).toBeGreaterThan(0.45);
    expect(normal).toBeLessThan(0.65); // discern 0.45
    expect(hard).toBeLessThan(0.3); // discern 0.8
  });

  it("a real shot is never written off as an echo", () => {
    const world = new World(BLACKSITE);
    const bot = world.addBot("Ear", 1, "hard");
    place(bot, 20, 0, 20, 0);
    const real: SoundEvent = { e: "sound", kind: "shot", owner: 99, x: 10, y: 0, z: 20, echo: false, quiet: false, weapon: "carbine" };
    for (let t = 0; t < 100; t++) {
      const b = newBrain("hard");
      botThink(bot, b, { map: BLACKSITE, grid: world.grid, nav: world.nav, tick: t, bodies: [], sounds: [real], squadOf: () => 0 });
      expect(b.state).toBe("investigate");
    }
  });
});

describe("bot investigating", () => {
  it("runs to a far sound but walks the last 12 m quietly (easy bots just run in)", () => {
    for (const level of ["normal", "easy"] as const) {
      const world = new World(BLACKSITE);
      const bot = world.addBot("Ear", 1, level);
      place(bot, 25, 0, -25, 0);
      const b = world.brains.get(bot.id)!;
      b.alertAt = world.tick;
      [b.alertX, b.alertY, b.alertZ] = [-25, 0, -25];
      const loudFar: number[] = [];
      const loudNear: number[] = [];
      for (let i = 0; i < s(30) && (i < 2 || b.state === "investigate"); i++) {
        world.step();
        for (const e of world.drainEvents()) {
          if (e.e !== "sound" || e.kind !== "step" || e.owner !== bot.id || e.echo) continue;
          const d = Math.hypot(e.x - b.goalX, e.z - b.goalZ);
          if (!e.quiet) (d > 13 ? loudFar : d < 11 ? loudNear : []).push(d);
        }
      }
      expect(loudFar.length).toBeGreaterThan(5);
      if (level === "normal") expect(loudNear).toEqual([]);
      else expect(loudNear.length).toBeGreaterThan(0);
    }
  });
});

describe("bot retreat", () => {
  it("below 35 HP it breaks line of sight from the enemy it sees, then reloads", () => {
    const { world, bot, me } = pair();
    place(me, -18, 0, -28); // open ground in Yard Alpha
    place(bot, -18, 0, -16, 0); // 12 m away, facing it
    bot.hp = 30;
    bot.gun.mag[0] = 5;
    me.protectT = 1e9; // the bot may shoot back: keep the target standing
    const b = world.brains.get(bot.id)!;
    let hiddenAt = -1;
    let holdHidden: boolean | null = null;
    for (let i = 0; i < s(8); i++) {
      world.step();
      world.drainEvents();
      if (hiddenAt < 0 && b.stats.retreats === 1 && !sees(world, me, bot)) hiddenAt = i;
      if (holdHidden === null && b.state === "retreat" && b.holdT > 0) holdHidden = !sees(world, me, bot);
    }
    expect(b.stats.retreats).toBe(1);
    expect(hiddenAt).toBeGreaterThan(0);
    expect(hiddenAt).toBeLessThan(s(3)); // the nearest hidden node (~1.9 s), not just "far away" (~3.5 s)
    expect(holdHidden).toBe(true); // and it waits where the enemy can't see it
    expect(bot.gun.mag[0]).toBeGreaterThan(5); // reloaded in cover
  });

  it("a healthy bot fights instead", () => {
    const { world, bot, me } = pair();
    place(me, -18, 0, -28);
    place(bot, -18, 0, -16, 0);
    me.protectT = 1e9;
    for (let i = 0; i < s(2); i++) world.step();
    const b = world.brains.get(bot.id)!;
    expect(b.stats.retreats).toBe(0);
    expect(b.state).toBe("fight");
  });
});

describe("bot skirmish", () => {
  function skirmish(seconds: number, level: BotLevel = "normal"): { world: World; events: SimEvent[]; travel: Map<number, number> } {
    const world = new World(BLACKSITE);
    const names = ["A", "B", "C", "D", "E", "F", "G", "H"];
    for (let q = 0; q < 4; q++) for (let k = 0; k < 2; k++) world.addBot(names[q * 2 + k]!, q, level);
    const events: SimEvent[] = [];
    const travel = new Map<number, number>();
    const last = new Map<number, [number, number]>();
    for (let i = 0; i < s(seconds); i++) {
      world.step();
      events.push(...world.drainEvents());
      for (const p of world.players.values()) {
        const l = last.get(p.id);
        if (l && p.alive) travel.set(p.id, (travel.get(p.id) ?? 0) + Math.min(1, Math.hypot(p.move.x - l[0], p.move.z - l[1])));
        last.set(p.id, [p.move.x, p.move.z]);
      }
    }
    return { world, events, travel };
  }

  it("bots are tagged [BOT], fight across the map, never get stuck, and are deterministic", () => {
    const { world, events, travel } = skirmish(120);
    const kills = events.filter((e) => e.e === "kill");
    for (const p of world.players.values()) {
      expect(p.name.startsWith("[BOT] ")).toBe(true);
      expect(Number.isFinite(p.move.x + p.move.y + p.move.z)).toBe(true);
      expect(p.move.y).toBeGreaterThan(-0.5);
      expect(Math.abs(p.move.x)).toBeLessThan(35);
      expect(Math.abs(p.move.z)).toBeLessThan(35);
      expect(travel.get(p.id)).toBeGreaterThan(100); // moving around, not wedged in a corner
    }
    expect(kills.length).toBeGreaterThanOrEqual(15);
    const squad = new Map([...world.players.values()].map((p) => [p.id, p.squad]));
    for (const k of kills) if (k.e === "kill") expect(squad.get(k.killer)).not.toBe(squad.get(k.victim));
    const again = skirmish(120);
    expect(again.events).toEqual(events);
  });
});
