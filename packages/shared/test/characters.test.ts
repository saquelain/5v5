import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN_ABILITY,
  BTN_COMBAT,
  GHOST,
  PHANTOM,
  SCAN,
  SPECTRE,
  TICK_RATE,
  WRAITH,
  ViewState,
  World,
  cleanCharacter,
  decodeClient,
  encode,
  fillWithBots,
  snapshotFor,
  type PlayerInput,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

const { PHANTOM: Q, SCAN: F } = BTN_ABILITY;
const { FIRE } = BTN_COMBAT;
const s = (n: number): number => Math.round(n * TICK_RATE);

function place(p: SimPlayer, x: number, z: number, yaw = 0): void {
  Object.assign(p.move, { x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw, onGround: true });
  p.gun.switchT = 0;
  p.protectT = 0;
}

function tick(world: World, p: SimPlayer | null, input: Partial<PlayerInput> = {}): SimEvent[] {
  if (p) world.queueInput(p.id, { moveX: 0, moveZ: 0, yaw: p.move.yaw, pitch: 0, buttons: 0, slot: 0, ...input, seq: p.lastSeq + 1 });
  world.step();
  return world.drainEvents();
}

const steps = (ev: SimEvent[], owner: number): number => ev.filter((e) => e.e === "sound" && e.kind === "step" && e.owner === owner && !e.echo).length;

describe("GHOST: Long Phantom (GDD §6)", () => {
  it("replays 9 s, not 6, and starts where you were 9 s ago", () => {
    for (const [c, secs] of [["operative", PHANTOM.seconds], ["ghost", GHOST.seconds]] as const) {
      const world = new World(BLACKSITE);
      const p = world.addPlayer("a", 0, false, c);
      place(p, -25, -20, -Math.PI / 2);
      const xs: number[] = [];
      for (let i = 0; i < s(10); i++) {
        tick(world, p, { moveZ: 1, yaw: -Math.PI / 2, buttons: i === s(10) - 1 ? Q : 0 });
        xs.push(p.move.x);
      }
      tick(world, null);
      const ph = world.phantoms[0]!;
      expect(ph.samples.length).toBe(s(secs));
      expect(ph.move.x).toBeCloseTo(xs[xs.length - s(secs)]!, 5);
      let life = 1; // ticks it is on screen: one per sample
      for (;;) {
        tick(world, null);
        if (!world.phantoms.length) break;
        life++;
      }
      expect(life).toBe(s(secs));
    }
  });

  it("Q again while it plays peels it off your path: it runs straight on, steps and all, for the time left; once only, free", () => {
    const world = new World(BLACKSITE);
    const g = world.addPlayer("g", 0, false, "ghost");
    place(g, 10, 10, 0); // an open lane north (yaw 0 = -z) and west from here
    // 4.5 s standing, facing north, then 4.5 s running west: a peeled phantom goes north instead
    for (let i = 0; i < s(9); i++) {
      const west = i >= s(4.5);
      tick(world, g, { moveZ: west ? 1 : 0, yaw: west ? Math.PI / 2 : 0 });
    }
    tick(world, g, { buttons: Q });
    expect(g.abil.phantomCharges).toBe(PHANTOM.charges - 1);
    expect(g.abil.peelable).toBe(world.phantoms[0]!.id);
    for (let i = 0; i < s(1); i++) tick(world, g);
    const ph = world.phantoms[0]!;
    const at = { x: ph.move.x, z: ph.move.z, i: ph.i };
    tick(world, g, { buttons: Q }); // peel
    expect(g.abil.phantomCharges).toBe(PHANTOM.charges - 1); // no charge spent
    expect(g.abil.peelable).toBe(0);
    expect(world.phantoms).toHaveLength(1);
    const ev: SimEvent[] = [];
    for (let i = 0; i < s(4.5); i++) ev.push(...tick(world, g));
    // the recording ran west from 3.5 s after the peel point; the peeled phantom kept going north
    const rec = ph.samples[ph.i]!;
    expect(Math.abs(ph.move.x - at.x)).toBeLessThan(0.3);
    expect(at.z - ph.move.z).toBeGreaterThan(8);
    expect(Math.abs(rec.x - ph.move.x)).toBeGreaterThan(3);
    expect(steps(ev, g.id)).toBeGreaterThanOrEqual(6); // loud steps, under the owner's id like the real ones
    // gone when the recording would have ended
    let n = 0;
    for (; n < s(10); n++) {
      tick(world, g);
      if (!world.phantoms.length) break;
    }
    expect(at.i + 1 + s(4.5) + n + 1).toBe(s(GHOST.seconds)); // the same end as without the peel
    // a further Q is a new phantom (a charge), which may peel in turn
    tick(world, g, { buttons: Q });
    expect(world.phantoms).toHaveLength(1);
    expect(g.abil.phantomCharges).toBe(PHANTOM.charges - 2);
  });

  it("an OPERATIVE's second Q is a second phantom, never a peel", () => {
    const world = new World(BLACKSITE);
    const p = world.addPlayer("p", 0);
    place(p, -25, -20);
    for (let i = 0; i < s(6); i++) tick(world, p, { moveZ: 1 });
    tick(world, p, { buttons: Q });
    tick(world, p);
    tick(world, p, { buttons: Q });
    tick(world, p);
    expect(world.phantoms).toHaveLength(2);
    expect(world.phantoms.every((ph) => !ph.peel)).toBe(true);
    expect(p.abil.peelable).toBe(0);
  });
});

describe("WRAITH: Silent Run", () => {
  it("F gives 5 s of running with no footsteps and no echoes; no scan; 1 charge, 35 s", () => {
    const world = new World(BLACKSITE);
    const w = world.addPlayer("w", 0, false, "wraith");
    place(w, 10, 10, 0); // an open lane north (yaw 0) from here
    const run = (n: number, yaw: number, buttons = 0): SimEvent[] => {
      const ev: SimEvent[] = [];
      for (let i = 0; i < n; i++) ev.push(...tick(world, w, { moveZ: 1, yaw, buttons: i === 0 ? buttons : 0 }));
      return ev;
    };
    const idle = (n: number): SimEvent[] => {
      const ev: SimEvent[] = [];
      for (let i = 0; i < n; i++) ev.push(...tick(world, w));
      return ev;
    };
    expect(steps(run(s(1), 0), w.id)).toBeGreaterThan(0); // running is loud
    idle(s(9)); // its echoes play out first
    // Silent Run: 2 s north, 3 s back south (the lane is ~20 m)
    const silent = [...run(s(2), 0, F), ...run(s(WRAITH.duration - 2) - 2, Math.PI)];
    expect(silent.some((e) => e.e === "scan")).toBe(false);
    expect(steps(silent, w.id)).toBe(0);
    // and no residuals queued from it: nothing of it echoes 5–8 s later
    const later = idle(s(9));
    expect(later.filter((e) => e.e === "sound" && e.echo && e.owner === w.id)).toHaveLength(0);
    expect(steps(run(s(1), 0), w.id)).toBeGreaterThan(0); // over: loud again
    expect(w.abil.scanCharges).toBe(0);
    idle(s(WRAITH.recharge - 15) - 8); // about 15 s have passed since F
    expect(w.abil.scanCharges).toBe(0);
    idle(12);
    expect(w.abil.scanCharges).toBe(1);
  });
});

describe("SPECTRE: Wide Scan", () => {
  it("reaches 30 m, and its echo marks stay until each echo plays", () => {
    for (const c of ["operative", "spectre"] as const) {
      const world = new World(BLACKSITE);
      const a = world.addPlayer("a", 0, false, c);
      const e = world.addPlayer("e", 1);
      place(a, -20, -20);
      place(e, -20, 5); // 25 m away
      tick(world, e, { buttons: FIRE });
      tick(world, e);
      const ev = tick(world, a, { buttons: F });
      const marks = ev.filter((x) => x.e === "scanMark" && x.kind === "echo");
      if (c === "operative") {
        expect(SCAN.radius).toBeLessThan(25);
        expect(marks).toHaveLength(0);
      } else {
        expect(SPECTRE.radius).toBeGreaterThanOrEqual(25);
        expect(marks).toHaveLength(1);
        const m = marks[0]!;
        // the echo plays 5–8 s after the shot: the mark lasts about that long, never less than the scan
        expect(m.e === "scanMark" && m.ttl).toBeGreaterThan(4.5);
        expect(m.e === "scanMark" && m.ttl).toBeLessThanOrEqual(8);
      }
    }
  });
});

describe("picking a character", () => {
  it("takes effect at once while spawn-protected, else from the next life; bots ignore it", () => {
    const world = new World(BLACKSITE);
    const p = world.addPlayer("p", 0);
    world.setCharacter(p.id, "ghost");
    expect(p.abil.character).toBe("ghost");
    expect(p.abil.history.capacity).toBe(s(GHOST.seconds));
    p.protectT = 0;
    world.setCharacter(p.id, "wraith");
    expect(p.abil.character).toBe("ghost"); // mid-life: not yet
    world.damagePlayer(p, 9999, null, null, false);
    for (let i = 0; i < s(10) && !p.alive; i++) tick(world, null);
    expect(p.alive).toBe(true);
    expect(p.abil.character).toBe("wraith");
    expect(p.abil.scanCharges).toBe(WRAITH.charges);
    const b = world.addBot("b", 1);
    const before = b.abil.character;
    world.setCharacter(b.id, before === "ghost" ? "spectre" : "ghost");
    expect(b.abil.character).toBe(before);
  });

  it("bots play characters by personality, so a full match shows every kit", () => {
    const world = new World(BLACKSITE, { match: true, seed: 1 });
    fillWithBots(world, "normal");
    const kits = new Set([...world.players.values()].map((p) => p.abil.character));
    expect([...kits].sort()).toEqual(["ghost", "operative", "spectre", "wraith"]);
  });

  it("untrusted ids are cleaned on every message, and the own snapshot carries the kit", () => {
    expect(cleanCharacter("ghost")).toBe("ghost");
    expect(cleanCharacter("GHOST")).toBe("operative");
    expect(cleanCharacter({})).toBe("operative");
    expect(decodeClient(encode({ t: "char", character: "spectre" }))).toEqual({ t: "char", character: "spectre" });
    expect(decodeClient(encode({ t: "char", character: "admin" } as never))).toEqual({ t: "char", character: "operative" });
    expect(decodeClient(encode({ t: "enter", character: "wraith", extra: 1 } as never))).toEqual({ t: "enter", character: "wraith" });
    const j = decodeClient(encode({ t: "join", name: "x", character: 5 } as never));
    expect(j && j.t === "join" && j.character).toBe("operative");
    const world = new World(BLACKSITE);
    const p = world.addPlayer("p", 0, false, "wraith");
    place(p, -25, -20);
    tick(world, p, { buttons: F });
    const snap = snapshotFor(world, p.id, [], new ViewState());
    const own = snap.players.find((x) => x.id === p.id)!.own!;
    expect(own.character).toBe("wraith");
    expect(own.silentT).toBeGreaterThan(4.5);
    expect(own.peelable).toBe(false);
  });
});
