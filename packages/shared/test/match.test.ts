import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  DEAD_CITY,
  MATCH,
  RESPAWN_TIME,
  TICK_RATE,
  World,
  fillWithBots,
  seatHuman,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

const s = (sec: number): number => Math.round(sec * TICK_RATE);

function run(world: World, ticks: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    world.step();
    out.push(...world.drainEvents());
  }
  return out;
}

/** `killer` kills `victim` (spawn protection off first), as a shot would. */
function kill(world: World, killer: SimPlayer | null, victim: SimPlayer, head = false): void {
  victim.protectT = 0;
  world.damagePlayer(victim, 1000, killer, killer ? "carbine" : null, head);
}

/** A match with one player per team. */
function setup(target?: number): { world: World; a: SimPlayer; b: SimPlayer } {
  const world = new World(BLACKSITE, { match: true, ...(target === undefined ? {} : { target }) });
  return { world, a: world.addPlayer("blue", 0), b: world.addPlayer("tan", 1) };
}

describe("team deathmatch (R1)", () => {
  it("starts 0-0 with a 10-minute clock and a target of 50; a target is one of 10/25/50", () => {
    const { world } = setup();
    const m = world.match!;
    expect(m.scores).toEqual([0, 0]);
    expect(m.timeLeft).toBe(MATCH.time);
    expect(MATCH.time).toBe(600);
    expect(m.target).toBe(50);
    expect(m.overtime || m.over).toBe(false);
    expect(new World(BLACKSITE, { match: true, target: 25 }).match!.target).toBe(25);
    expect(new World(BLACKSITE, { match: true, target: 10 }).match!.target).toBe(10);
    expect(new World(BLACKSITE, { match: true, target: 7 }).match!.target).toBe(50); // untrusted: cleaned
  });

  it("killing an enemy scores 1 for the killer's team; a death with no killer, or by a teammate, scores nothing", () => {
    const { world, a, b } = setup();
    const mate = world.addPlayer("blue 2", 0);
    kill(world, a, b);
    expect(world.match!.scores).toEqual([1, 0]);
    expect(a.kills).toBe(1);
    run(world, s(RESPAWN_TIME) + 1);
    kill(world, null, a);
    expect(world.match!.scores).toEqual([1, 0]);
    run(world, s(RESPAWN_TIME) + 1);
    world.match!.onKill(world, a, mate, false); // friendly fire is off, but the rule holds anyway
    expect(world.match!.scores).toEqual([1, 0]);
    kill(world, b, mate);
    expect(world.match!.scores).toEqual([1, 1]);
  });

  it("the first team to the target wins at once, and then nothing moves", () => {
    const { world, a, b } = setup(10);
    let ended: SimEvent[] = [];
    for (let k = 0; k < 10; k++) {
      expect(world.match!.over).toBe(false);
      kill(world, b, a);
      ended = world.drainEvents().filter((e) => e.e === "matchEnd");
      if (k < 9) run(world, s(RESPAWN_TIME) + 1);
    }
    expect(world.match!.scores).toEqual([0, 10]);
    expect(world.match!.over).toBe(true);
    expect(world.match!.winner).toBe(1);
    expect(ended).toEqual([{ e: "matchEnd", winner: 1, scores: [0, 10] }]);
    const t = world.match!.timeLeft;
    const at = { ...b.move };
    run(world, s(5));
    expect(world.match!.timeLeft).toBe(t);
    expect(a.alive).toBe(false); // the last victim stays down
    expect(b.move.x).toBe(at.x);
    kill(world, b, a);
    expect(world.match!.scores).toEqual([0, 10]);
  });

  it("at the time limit the team ahead wins", () => {
    const { world, a, b } = setup();
    kill(world, a, b);
    world.match!.timeLeft = 1;
    const ev = run(world, s(1) + 1);
    expect(world.match!.over).toBe(true);
    expect(world.match!.winner).toBe(0);
    expect(ev.filter((e) => e.e === "overtime")).toEqual([]);
  });

  it("level at the time limit: overtime, and the next kill wins it", () => {
    const { world, a, b } = setup();
    kill(world, a, b);
    run(world, s(RESPAWN_TIME) + 1);
    kill(world, b, a);
    world.match!.timeLeft = 1;
    const ev = run(world, s(1) + 1);
    expect(ev.filter((e) => e.e === "overtime")).toHaveLength(1);
    expect(world.match!.over).toBe(false);
    expect(world.match!.overtime).toBe(true);
    expect(world.match!.timeLeft).toBeGreaterThan(MATCH.overtimeMax - 1);
    run(world, s(RESPAWN_TIME) + 1);
    kill(world, b, a);
    expect(world.match!.over).toBe(true);
    expect(world.match!.winner).toBe(1);
    expect(world.match!.scores).toEqual([1, 2]);
  });

  it("overtime with no kill ends in a draw", () => {
    const { world } = setup();
    world.match!.timeLeft = 1;
    run(world, s(1) + 1);
    expect(world.match!.overtime).toBe(true);
    run(world, s(MATCH.overtimeMax) + 2);
    expect(world.match!.over).toBe(true);
    expect(world.match!.winner).toBe(-1);
  });

  it("a headshot kill counts for the Headhunter award; a body-shot kill doesn't", () => {
    const { world, a, b } = setup();
    kill(world, a, b, true);
    run(world, s(RESPAWN_TIME) + 1);
    kill(world, a, b, false);
    expect(world.match!.statsOf(a.id).heads).toBe(1);
  });
});

describe("team spawns (R1)", () => {
  it.each([BLACKSITE, DEAD_CITY])("$name: team 0 starts on the west side, team 1 on the east, 4 points each", (map) => {
    expect(map.spawns).toHaveLength(2);
    expect(map.spawns[0]!.every((p) => p.x < -15)).toBe(true);
    expect(map.spawns[1]!.every((p) => p.x > 15)).toBe(true);
    expect(map.spawns.map((t) => t.length)).toEqual([4, 4]);
    const world = new World(map, { match: true });
    fillWithBots(world, "normal");
    const players = [...world.players.values()];
    expect(players.map((p) => p.squad).sort()).toEqual([0, 0, 0, 1, 1, 1]);
    for (const p of players) expect(p.squad === 0 ? p.move.x < -15 : p.move.x > 15).toBe(true);
    // three teammates start on three different points
    for (const t of [0, 1]) expect(new Set(players.filter((p) => p.squad === t).map((p) => `${p.move.x},${p.move.z}`)).size).toBe(3);
  });

  it("respawn after 3 s on your own side, at the point farthest from the nearest living enemy", () => {
    const { world, a, b } = setup();
    // the enemy stands right on top of team 0's first point (NW corner)
    const pts = BLACKSITE.spawns[0]!;
    Object.assign(b.move, { x: pts[0]!.x, z: pts[0]!.z });
    kill(world, b, a);
    run(world, s(RESPAWN_TIME) - 2);
    expect(a.alive).toBe(false);
    const ev = run(world, 3);
    expect(a.alive).toBe(true);
    const spawn = ev.find((e) => e.e === "spawn" && e.id === a.id);
    expect(spawn).toBeTruthy();
    // the farthest of team 0's points from (pts[0]): one of the SW pair, never the NW pair
    const far = [...pts].sort((p, q) => Math.hypot(q.x - pts[0]!.x, q.z - pts[0]!.z) - Math.hypot(p.x - pts[0]!.x, p.z - pts[0]!.z))[0]!;
    expect([a.move.x, a.move.z]).toEqual([far.x, far.z]);
    expect(a.move.z).toBeGreaterThan(15);
    expect(a.protectT).toBeGreaterThan(0);
  });

  it("a teammate near a spawn point doesn't push you off it: only enemies count", () => {
    const { world, a, b } = setup();
    const pts = BLACKSITE.spawns[0]!;
    const far = [...pts].sort((p, q) => Math.hypot(q.x - pts[0]!.x, q.z - pts[0]!.z) - Math.hypot(p.x - pts[0]!.x, p.z - pts[0]!.z))[0]!;
    Object.assign(b.move, { x: pts[0]!.x, z: pts[0]!.z });
    const mate = world.addPlayer("Mate", a.squad, false);
    Object.assign(mate.move, { x: far.x, z: far.z });
    kill(world, b, a);
    run(world, s(RESPAWN_TIME) + 1);
    expect(a.alive).toBe(true);
    expect([a.move.x, a.move.z]).toEqual([far.x, far.z]);
  });
});

describe("bots play team deathmatch (R1)", () => {
  it.each([BLACKSITE, DEAD_CITY])("3v3 [BOT]s on $name: a whole match ends at the target or the clock, both teams scoring", (map) => {
    const world = new World(map, { match: true });
    fillWithBots(world, "normal");
    const m = world.match!;
    let ticks = 0;
    while (!m.over && ticks < s(MATCH.time + MATCH.overtimeMax) + 2) {
      world.step();
      world.drainEvents();
      ticks++;
    }
    const kills = m.scores[0]! + m.scores[1]!;
    expect(m.over).toBe(true);
    expect(m.scores[0]).toBeGreaterThan(0);
    expect(m.scores[1]).toBeGreaterThan(0);
    expect(kills).toBeGreaterThanOrEqual(30); // a deathmatch, not a walk: at least 3 kills a minute
    for (const p of world.players.values()) expect(p.name.startsWith("[BOT] ")).toBe(true);
  }, 120_000);
});

describe("seatHuman (B8b rule, B9a shared)", () => {
  it("a human takes a [BOT]'s place in their team, a dead bot first", () => {
    const world = new World(BLACKSITE, { match: true });
    fillWithBots(world, "normal");
    const bots = [...world.players.values()].filter((p) => p.squad === 1);
    kill(world, null, bots[1]!);
    const me = seatHuman(world, "me", 1, "breacher");
    expect(world.players.has(bots[1]!.id)).toBe(false);
    expect(world.players.has(bots[0]!.id) && world.players.has(bots[2]!.id)).toBe(true);
    expect(me.squad).toBe(1);
    expect(me.isBot).toBe(false);
    expect(me.gun.loadout[0]).toBe("breacher");
    expect([...world.players.values()].filter((p) => p.squad === 1)).toHaveLength(3);
  });
});
