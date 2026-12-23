import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN,
  BTN_INTERACT,
  MATCH,
  PLAYER,
  TICK_RATE,
  World,
  type PlayerInput,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

const s = (sec: number): number => Math.round(sec * TICK_RATE);

/** One tick: feed each listed player an input, step, return the events. */
function tick(world: World, inputs: [SimPlayer, Omit<PlayerInput, "seq">][] = []): SimEvent[] {
  for (const [p, i] of inputs) world.queueInput(p.id, { ...i, seq: p.lastSeq + 1 });
  world.step();
  return world.drainEvents();
}

function hold(buttons: number, moveZ = 0, yaw = 0): Omit<PlayerInput, "seq"> {
  return { moveX: 0, moveZ, yaw, pitch: 0, buttons, slot: 0 };
}

function place(p: SimPlayer, x: number, y: number, z: number): void {
  Object.assign(p.move, { x, y, z, vx: 0, vy: 0, vz: 0, onGround: true });
  Object.assign(p.lastGround, { x, y, z });
}

/** A match with one player (squad 0) and, optionally, an enemy (squad 1) parked far away. */
function setup(seed = 7): { world: World; p: SimPlayer; enemy: SimPlayer } {
  const world = new World(BLACKSITE, { match: true, seed });
  const p = world.addPlayer("me", 0);
  const enemy = world.addPlayer("them", 1);
  place(enemy, 30, 0, -30);
  return { world, p, enemy };
}

/** Put `p` on the first core and hold E until it is carried. Returns the ticks it took. */
function grab(world: World, p: SimPlayer): number {
  const c = world.match!.cores.find((k) => k.state !== "carried")!;
  place(p, c.x + 0.5, c.y, c.z);
  for (let n = 1; n < s(3); n++) {
    tick(world, [[p, hold(BTN_INTERACT)]]);
    if (p.move.carrying) return n;
  }
  return -1;
}

describe("BLACKSITE match (B6a)", () => {
  it("starts with 2 cores at different sites, an active terminal, a 7-minute clock and no score", () => {
    const { world } = setup();
    const m = world.match!;
    expect(m.cores).toHaveLength(MATCH.cores);
    expect(new Set(m.cores.map((c) => c.site)).size).toBe(2);
    for (const c of m.cores) expect(c.state).toBe("site");
    expect(m.terminal).toBeGreaterThanOrEqual(0);
    expect(m.terminal).toBeLessThan(BLACKSITE.terminals.length);
    expect(m.timeLeft).toBe(420);
    expect(m.scores).toEqual([0, 0, 0, 0]);
  });

  it("a seed picks the same sites and terminal every time; different seeds differ", () => {
    const sig = (seed: number): string => {
      const m = new World(BLACKSITE, { match: true, seed }).match!;
      return `${m.cores.map((c) => c.site).join(",")}|${m.terminal}`;
    };
    expect(sig(42)).toBe(sig(42));
    const many = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(sig));
    expect(many.size).toBeGreaterThan(3);
  });

  it("pickup takes 1.5 s of holding E within 2 m; letting go resets it; out of range never starts", () => {
    const { world, p } = setup();
    const m = world.match!;
    const c = m.cores[0]!;
    // out of range
    place(p, c.x + MATCH.pickupRadius + 0.3, c.y, c.z);
    for (let i = 0; i < s(2); i++) tick(world, [[p, hold(BTN_INTERACT)]]);
    expect(p.move.carrying).toBe(false);
    expect(m.pickup.has(p.id)).toBe(false);
    // in range: 1 s, let go, progress gone
    place(p, c.x + 1, c.y, c.z);
    for (let i = 0; i < s(1); i++) tick(world, [[p, hold(BTN_INTERACT)]]);
    expect(m.pickup.get(p.id)!.t).toBeCloseTo(1, 5);
    tick(world, [[p, hold(0)]]);
    expect(m.pickup.has(p.id)).toBe(false);
    // the full 1.5 s: not at 44 ticks, yes at 45
    const n = grab(world, p);
    expect(n).toBe(s(MATCH.pickupTime));
    expect(c.state).toBe("carried");
    expect(c.carrier).toBe(p.id);
    expect(m.statsOf(p.id).pickups).toBe(1);
  });

  it("a carrier runs at 85 % and can't sprint", () => {
    const speed = (carrying: boolean, buttons: number): number => {
      const world = new World(BLACKSITE);
      const p = world.addPlayer("r", 0);
      place(p, -20, 0, -13); // open ground in Yard Alpha, running toward -z
      p.move.carrying = carrying;
      for (let i = 0; i < s(1); i++) tick(world, [[p, hold(buttons, 1)]]);
      return Math.hypot(p.move.vx, p.move.vz);
    };
    expect(speed(false, 0)).toBeCloseTo(PLAYER.speedRun, 1);
    expect(speed(false, BTN.SPRINT)).toBeCloseTo(PLAYER.speedSprint, 1);
    expect(speed(true, 0)).toBeCloseTo(PLAYER.speedRun * MATCH.carrierSpeed, 1);
    expect(speed(true, BTN.SPRINT)).toBeCloseTo(PLAYER.speedRun * MATCH.carrierSpeed, 1);
  });

  it("the core hums every 2 s as a residual only: no live hum, the echoes replay later where the carrier was", () => {
    const { world, p } = setup();
    grab(world, p);
    const live: SimEvent[] = [];
    const echoes: SimEvent[] = [];
    for (let i = 0; i < s(14); i++) {
      for (const e of tick(world)) {
        if (e.e === "sound" && e.kind === "hum") (e.echo ? echoes : live).push(e);
      }
    }
    expect(live).toHaveLength(0);
    // 8 hums in 14 s, of which those older than the 5–8 s echo delay have replayed
    expect(echoes.length).toBeGreaterThanOrEqual(4);
    expect(echoes.length).toBeLessThanOrEqual(6);
    for (const e of echoes) if (e.e === "sound") expect(Math.hypot(e.x - p.move.x, e.z - p.move.z)).toBeLessThan(0.5);
    const queued = world.residuals.filter((r) => r.ev.kind === "hum").length;
    // the first hum comes on the pickup tick (inside grab), then one every 2 s
    expect(queued + echoes.length).toBe(1 + Math.floor(14 / MATCH.humEvery));
  });

  it("killing the carrier drops the core where they last stood; the killer is credited; anyone can take it", () => {
    const { world, p, enemy } = setup();
    grab(world, p);
    const at = { ...p.lastGround };
    p.protectT = 0;
    world.damagePlayer(p, 999, enemy, "carbine", false);
    const evs = world.drainEvents();
    const c = world.match!.cores.find((k) => k.state === "dropped")!;
    expect(c).toBeDefined();
    expect([c.x, c.y, c.z]).toEqual([at.x, at.y, at.z]);
    expect(p.move.carrying).toBe(false);
    expect(evs.some((e) => e.e === "core" && e.action === "drop" && e.player === p.id)).toBe(true);
    expect(world.match!.statsOf(enemy.id).stopped).toBe(1);
    // the enemy picks it up
    place(enemy, c.x, c.y, c.z);
    for (let i = 0; i < s(MATCH.pickupTime); i++) tick(world, [[enemy, hold(BTN_INTERACT)]]);
    expect(c.state).toBe("carried");
    expect(c.carrier).toBe(enemy.id);
  });

  it("extracting: 4 s at the active terminal scores 1; an enemy within 4 m pauses it; leaving resets it", () => {
    const { world, p, enemy } = setup();
    const m = world.match!;
    grab(world, p);
    const c = m.carried(p)!;
    const t = m.activeTerminal;
    place(p, t.x + 0.5, t.y, t.z);
    for (let i = 0; i < s(2); i++) tick(world);
    expect(c.upload).toBeCloseTo(2, 5);
    // contested: paused, not reset
    place(enemy, t.x + 3, t.y, t.z);
    for (let i = 0; i < s(3); i++) tick(world);
    expect(c.contested).toBe(true);
    expect(c.upload).toBeCloseTo(2, 5);
    place(enemy, 30, 0, -30);
    // step off the terminal: the upload restarts from zero
    place(p, t.x + MATCH.terminalRadius + 1, t.y, t.z);
    tick(world);
    expect(c.upload).toBe(0);
    place(p, t.x + 0.5, t.y, t.z);
    let ev: SimEvent | undefined;
    for (let i = 0; i < s(MATCH.uploadTime) && !ev; i++) ev = tick(world).find((e) => e.e === "core" && e.action === "extract");
    expect(ev).toBeDefined();
    expect(m.scores[0]).toBe(1);
    expect(m.cores).toHaveLength(1);
    expect(p.move.carrying).toBe(false);
    expect(m.statsOf(p.id).extractions).toBe(1);
  });

  it("a new core appears 20 s after an extraction, at a site without one", () => {
    const { world, p } = setup();
    const m = world.match!;
    grab(world, p);
    const t = m.activeTerminal;
    place(p, t.x, t.y, t.z);
    for (let i = 0; i < s(MATCH.uploadTime); i++) tick(world);
    expect(m.cores).toHaveLength(1);
    let spawnAt = -1;
    for (let i = 1; i <= s(MATCH.coreRespawn) + 2 && spawnAt < 0; i++) if (tick(world).some((e) => e.e === "core" && e.action === "spawn")) spawnAt = i;
    expect(spawnAt).toBeGreaterThanOrEqual(s(MATCH.coreRespawn) - 1);
    expect(spawnAt).toBeLessThanOrEqual(s(MATCH.coreRespawn) + 1);
    expect(m.cores).toHaveLength(2);
    expect(m.cores[0]!.site).not.toBe(m.cores[1]!.site);
  });

  it("the terminal move is announced 15 s ahead, then it moves to another terminal and uploads restart", () => {
    const { world } = setup();
    const m = world.match!;
    const first = m.terminal;
    const evs: { t: number; ev: SimEvent }[] = [];
    for (let i = 1; i <= s(MATCH.terminalEvery) + 1; i++) for (const ev of tick(world)) if (ev.e === "terminal") evs.push({ t: i, ev });
    expect(evs).toHaveLength(2);
    const [warn, move] = evs as [{ t: number; ev: SimEvent }, { t: number; ev: SimEvent }];
    expect(warn.ev.e === "terminal" && warn.ev.action).toBe("warn");
    expect(Math.abs(warn.t - s(MATCH.terminalEvery - MATCH.terminalWarn))).toBeLessThanOrEqual(1);
    expect(move.ev.e === "terminal" && move.ev.action).toBe("move");
    expect(Math.abs(move.t - s(MATCH.terminalEvery))).toBeLessThanOrEqual(1);
    expect(m.terminal).not.toBe(first);
    expect(warn.ev.e === "terminal" && warn.ev.terminal).toBe(m.terminal);
    expect(m.nextTerminal).toBe(-1);
  });

  it("the match ends at 5 points (that squad wins) and then nothing moves any more", () => {
    const { world, p } = setup();
    const m = world.match!;
    m.scores[0] = MATCH.scoreToWin - 1;
    grab(world, p);
    const t = m.activeTerminal;
    place(p, t.x, t.y, t.z);
    let end: SimEvent | undefined;
    for (let i = 0; i < s(MATCH.uploadTime) + 1 && !end; i++) end = tick(world).find((e) => e.e === "matchEnd");
    expect(end).toEqual({ e: "matchEnd", winner: 0, scores: [5, 0, 0, 0] });
    expect(m.over).toBe(true);
    // frozen: inputs are swallowed, the clock stops, nobody moves
    const clock = m.timeLeft;
    const z = p.move.z;
    for (let i = 0; i < s(2); i++) tick(world, [[p, hold(0, 1)]]);
    expect(m.timeLeft).toBe(clock);
    expect(p.move.z).toBe(z);
  });

  it("on time: the leader wins, a tie for the lead is a draw", () => {
    const run = (scores: number[]): number => {
      const { world } = setup();
      const m = world.match!;
      scores.forEach((v, i) => (m.scores[i] = v));
      m.timeLeft = 0.05;
      for (let i = 0; i < 3; i++) tick(world);
      expect(m.over).toBe(true);
      return m.winner;
    };
    expect(run([1, 3, 0, 2])).toBe(1);
    expect(run([2, 2, 0, 1])).toBe(-1);
    expect(run([0, 0, 0, 0])).toBe(-1);
  });
});

describe("bots play BLACKSITE (B6a)", () => {
  it("a lone bot fetches a core, carries it to the terminal and scores", () => {
    const world = new World(BLACKSITE, { match: true, seed: 3 });
    const bot = world.addBot("solo", 0, "normal", "defensive");
    let scoredAt = -1;
    for (let i = 0; i < s(120) && scoredAt < 0; i++) {
      world.step();
      world.drainEvents();
      if (world.match!.scores[0]! > 0) scoredAt = i;
    }
    expect(world.match!.statsOf(bot.id).pickups).toBeGreaterThanOrEqual(1);
    expect(scoredAt).toBeGreaterThan(0);
  });

  it("8 bots in 4 squads: every seeded 7-minute match has extractions (the objective isn't a deathmatch)", () => {
    // B10a: a floor per match was noise (one seed in 12 makes a single extraction, with or without the kits):
    // every match extracts, and the six average 2 or more
    let all = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const world = new World(BLACKSITE, { match: true, seed });
      for (let q = 0; q < 4; q++) for (let k = 0; k < 2; k++) world.addBot(`B${q}${k}`, q);
      let pickups = 0;
      while (!world.match!.over) {
        world.step();
        for (const e of world.drainEvents()) if (e.e === "core" && e.action === "pickup") pickups++;
      }
      const total = world.match!.scores.reduce((a, b) => a + b, 0);
      expect(pickups, `seed ${seed}`).toBeGreaterThanOrEqual(3);
      expect(total, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      all += total;
    }
    expect(all).toBeGreaterThanOrEqual(12);
  }, 90000);
});

describe("seatHuman (B8b rule, B9a shared)", () => {
  it("takes a dead bot's place first, never a carrier's when another will do", async () => {
    const { World, BLACKSITE, fillWithBots, seatHuman } = await import("../src/index.js");
    const w = new World(BLACKSITE, { match: true, seed: 3 });
    fillWithBots(w, "normal");
    const [a, b] = [...w.players.values()].filter((p) => p.squad === 1);
    b!.alive = false;
    const h = seatHuman(w, "hana", 1);
    expect(w.players.has(b!.id)).toBe(false);
    expect(w.players.has(a!.id)).toBe(true);
    expect(h.isBot).toBe(false);
    expect(h.squad).toBe(1);
    expect(w.players.size).toBe(8);
    // squad 2: one bot carries a core, the other doesn't: the carrier stays
    const [c, d] = [...w.players.values()].filter((p) => p.squad === 2);
    const core = w.match!.cores[0]!;
    core.state = "carried";
    core.carrier = c!.id;
    seatHuman(w, "ivo", 2);
    expect(w.players.has(c!.id)).toBe(true);
    expect(w.players.has(d!.id)).toBe(false);
  });
});
