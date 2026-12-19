import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN_COMBAT,
  BoxGrid,
  TICK_DT,
  TICK_RATE,
  World,
  PLAYER,
  aabb,
  newMoveState,
  stepMovement,
  BOT_STYLE,
  BOT_STYLES,
  botThink,
  flatWalkable,
  navFor,
  buildNav,
  findPath,
  nearestNode,
  newBrain,
  trace,
  type BotBrain,
  type BotLevel,
  type BotStyle,
  type BotStyleDef,
  type ScanMark,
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
      name: "gap", boxes, decor: [], zones: [], lights: [], coreSites: [], terminals: [], doors: [],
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
        const view: BotView = { map: BLACKSITE, grid: world.grid, nav: world.nav, tick: t, bodies: [], sounds: [echo], marks: [], squadOf: () => 0, match: null };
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
      botThink(bot, b, { map: BLACKSITE, grid: world.grid, nav: world.nav, tick: t, bodies: [], sounds: [real], marks: [], squadOf: () => 0, match: null });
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

  it("bots are tagged [BOT], fight across the map, never get stuck, use their kit, and are deterministic", () => {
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
    // B5b: all five personalities play, and between them they use cover, Phantom and Scan Pulse
    const brains = [...world.brains.values()];
    expect(new Set(brains.map((b) => b.style)).size).toBe(5);
    const used = (k: "covers" | "phantoms" | "scans") => brains.reduce((n, b) => n + b.stats[k], 0);
    expect(used("covers")).toBeGreaterThan(0);
    expect(used("phantoms")).toBeGreaterThan(0);
    expect(used("scans")).toBeGreaterThan(0);
    expect(events.some((e) => e.e === "scan")).toBe(true);
    const squad = new Map([...world.players.values()].map((p) => [p.id, p.squad]));
    for (const k of kills) if (k.e === "kill") expect(squad.get(k.killer)).not.toBe(squad.get(k.victim));
    const again = skirmish(120);
    expect(again.events).toEqual(events);
  });
});

describe("nav: nearest node (B5b fix)", () => {
  it("next to a pillar, picks a floor node it can walk to, not the deck above the pillar", () => {
    const g = navFor(BLACKSITE, grid);
    // pillar at x -8.5..-7.5, z -27.5..-26.5; the floor column under (-7.5,-27.5) is inside it
    const n = nearestNode(g, -7.14, 0, -27.5, grid); // touching the pillar's east face (bot radius 0.35)
    expect(g.y[n]).toBe(0);
    expect(flatWalkable(grid, -7.14, -27.5, g.x[n]!, g.z[n]!, 0)).toBe(true);
  });

  it("from anywhere a player can stand (0.3 m sample, both floors), the nearest node is a straight walk away", () => {
    const g = navFor(BLACKSITE, grid);
    let tested = 0;
    const bad: string[] = [];
    for (const y of [0, 4.5]) {
      for (let x = -34.6; x < 34.6; x += 0.3) {
        for (let z = -34.6; z < 34.6; z += 0.3) {
          const box = aabb(x - PLAYER.radius, y + 0.01, z - PLAYER.radius, x + PLAYER.radius, y + PLAYER.heightStand, z + PLAYER.radius);
          if (grid.anyOverlap(box) || !grid.anyOverlap({ ...box, minY: y - 0.05, maxY: y - 0.01 })) continue;
          tested++;
          const n = nearestNode(g, x, y, z, grid);
          if (Math.abs(g.y[n]! - y) < 0.05 && !flatWalkable(grid, x, z, g.x[n]!, g.z[n]!, y)) bad.push(`${x.toFixed(1)},${y},${z.toFixed(1)}`);
        }
      }
    }
    expect(tested).toBeGreaterThan(60000);
    expect(bad).toEqual([]); // without the walk check: ~3.5k spots on a 0.1 m sample, e.g. beside the yard crates
  });
});

/** Enemy (protected, silent, still) in Yard Alpha; a crate at (-31.5,-18.5) gives half cover against it. */
function yardFight(style: BotStyle): { world: World; bot: SimPlayer; me: SimPlayer; b: BotBrain } {
  const world = new World(BLACKSITE);
  const me = world.addPlayer("me", 0);
  const bot = world.addBot("Style", 1, "normal", style);
  place(me, -20.5, 0, -18.5);
  me.protectT = 1e9;
  place(bot, -29, 0, -21, -Math.PI / 2); // facing +x, toward the enemy, out in the open
  return { world, bot, me, b: world.brains.get(bot.id)! };
}

describe("bot personalities and cover (B5b)", () => {
  it("each bot gets a personality; [BOT] names keep the tag", () => {
    const world = new World(BLACKSITE);
    const styles = new Set<string>();
    for (let i = 0; i < 8; i++) styles.add(world.addBot(`N${i}`, i % 4).style!);
    expect([...styles].sort()).toEqual([...BOT_STYLES].sort());
  });

  it("a defensive bot takes half cover: hidden when ducked, shooting when up", () => {
    const { world, bot, me, b } = yardFight("defensive");
    expect(sees(world, me, bot)).toBe(true);
    let hiddenDucked = 0;
    let shownDucked = 0;
    let shotsFromCover = 0;
    for (let i = 0; i < s(8); i++) {
      world.step();
      const inCover = b.coverNode >= 0 && Math.hypot(world.nav.x[b.coverNode]! - bot.move.x, world.nav.z[b.coverNode]! - bot.move.z) < 0.5;
      for (const e of world.drainEvents()) if (e.e === "shot" && e.shooter === bot.id && inCover) shotsFromCover++;
      if (inCover && bot.move.crouched) {
        // the enemy's eye to the ducked bot's upper body
        const ex = me.move.x, ey = me.move.y + 1.62, ez = me.move.z;
        const dx = bot.move.x - ex, dy = bot.move.y + 0.95 - ey, dz = bot.move.z - ez;
        const d = Math.hypot(dx, dy, dz);
        if (trace(world.map.boxes, [], -1, ex, ey, ez, dx / d, dy / d, dz / d, d).t >= d - 0.05) shownDucked++;
        else hiddenDucked++;
      }
    }
    expect(b.stats.covers).toBe(1);
    expect(hiddenDucked).toBeGreaterThan(s(1));
    expect(shownDucked).toBe(0);
    expect(shotsFromCover).toBeGreaterThan(3);
    expect(b.state).toBe("fight");
  });

  it("an aggressive bot pushes in instead", () => {
    const { world, bot, me, b } = yardFight("aggressive");
    for (let i = 0; i < s(5); i++) world.step();
    expect(b.stats.covers).toBe(0);
    expect(Math.hypot(bot.move.x - me.move.x, bot.move.z - me.move.z)).toBeLessThan(8.5); // started 8.8 m away, pushes to ~6
    const d = yardFight("defensive");
    for (let i = 0; i < s(5); i++) d.world.step();
    expect(Math.hypot(d.bot.move.x - d.me.move.x, d.bot.move.z - d.me.move.z)).toBeGreaterThan(10); // went back to the crate
  });
});

/** Run `fn` with one personality number pinned (tests the mechanism, not the dice roll). */
function withStyle<K extends keyof BotStyleDef>(style: BotStyle, key: K, value: BotStyleDef[K], fn: () => void): void {
  const old = BOT_STYLE[style][key];
  BOT_STYLE[style][key] = value;
  try {
    fn();
  } finally {
    BOT_STYLE[style][key] = old;
  }
}

describe("bots use Phantom and Scan Pulse (B5b)", () => {
  it("the fake retreat: a hurt bot drops a phantom as it runs", () => withStyle("defensive", "fakeRetreat", 1, () => {
    const { world, bot, me, b } = yardFight("defensive");
    place(bot, -18, 0, -6, Math.PI); // first build up 6 s of history somewhere quiet
    for (let i = 0; i < s(6.5); i++) world.step();
    place(me, -18, 0, -28);
    place(bot, -18, 0, -16, 0);
    b.yaw = Number.NaN; // the brain's own view follows the teleport
    bot.hp = 30;
    for (let i = 0; i < s(1); i++) world.step();
    expect(b.stats.retreats).toBe(1);
    expect(b.stats.phantoms).toBe(1);
    expect(world.phantoms.filter((ph) => ph.owner === bot.id).length).toBe(1);
    expect(bot.abil.phantomCharges).toBe(1);
  }));

  it("no fake retreat when the personality says no", () => withStyle("defensive", "fakeRetreat", 0, () => {
    const { world, bot, me, b } = yardFight("defensive");
    place(me, -18, 0, -28);
    place(bot, -18, 0, -16, 0);
    bot.hp = 30;
    for (let i = 0; i < s(1); i++) world.step();
    expect(b.stats.retreats).toBe(1);
    expect(world.phantoms.length).toBe(0);
  }));

  it("scan marks: pending echoes become known fakes, phantoms are ignored, real steps are chased", () => {
    const world = new World(BLACKSITE);
    const bot = world.addBot("Ear", 1, "easy", "patient");
    place(bot, 20, 0, 20, 0);
    const view = (tick: number, sounds: SoundEvent[], marks: ScanMark[]): BotView => ({ map: BLACKSITE, grid: world.grid, nav: world.nav, tick, bodies: [], sounds, marks, squadOf: () => 0, match: null });
    const b = newBrain("easy", "patient");
    botThink(bot, b, view(0, [], [
      { e: "scanMark", owner: bot.id, kind: "echo", id: 0, x: 10, y: 0, z: 20 },
      { e: "scanMark", owner: bot.id, kind: "phantom", id: 77, x: 12, y: 0, z: 20 },
      { e: "scanMark", owner: 999, kind: "phantom", id: 78, x: 12, y: 0, z: 20 }, // someone else's scan: not ours to know
    ]));
    expect(b.fakes.has(77)).toBe(true);
    expect(b.fakes.has(78)).toBe(false);
    // easy bots almost never see through an echo on their own, but this one was scanned
    const echo: SoundEvent = { e: "sound", kind: "shot", owner: 99, x: 10.3, y: 0, z: 20, echo: true, quiet: false, weapon: "carbine" };
    for (let t = 1; t <= 40; t++) botThink(bot, b, view(t, [echo], []));
    expect(b.stats.scanSaved).toBe(40);
    expect(b.stats.fooled).toBe(0);
    expect(b.state).toBe("roam");
    botThink(bot, b, view(41, [], [{ e: "scanMark", owner: bot.id, kind: "step", id: 5, x: 14, y: 0, z: 26 }]));
    expect(b.state).toBe("investigate");
    expect([b.goalX, b.goalZ]).toEqual([14, 26]);
  });

  it("a bot scans on its way to a gunshot, and then isn't fooled by that shot's echo", () => withStyle("patient", "scan", 1, () => {
    const world = new World(BLACKSITE);
    const shooter = world.addPlayer("gun", 0);
    const bot = world.addBot("Ear", 1, "easy", "patient");
    place(shooter, -6, 0, -14); // Security Checkpoint
    place(bot, -6, 0, 5, 0); // reactor floor, 19 m south, walls between
    expect(sees(world, bot, shooter)).toBe(false);
    world.step();
    world.queueInput(shooter.id, { seq: 1, moveX: 0, moveZ: 0, yaw: Math.PI, pitch: 0, buttons: BTN_COMBAT.FIRE, slot: 0 });
    const b = world.brains.get(bot.id)!;
    let scans = 0;
    for (let i = 0; i < s(9); i++) {
      world.step();
      for (const e of world.drainEvents()) if (e.e === "scan" && e.owner === bot.id) scans++;
    }
    expect(scans).toBe(1);
    expect(b.stats.scans).toBe(1);
    expect(b.stats.scanSaved).toBeGreaterThanOrEqual(1); // the echo 5–8 s later was known
    expect(b.stats.fooled).toBe(0);
  }));
});
