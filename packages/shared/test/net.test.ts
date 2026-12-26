import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BODY_KEY_BASE,
  ViewState,
  World,
  bodyPose,
  decodeClient,
  ServerDecoder,
  ServerEncoder,
  encode,
  snapshotFor,
  type ClientMsg,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

/** A 3v3 team deathmatch with 2 humans and 4 bots, run for `ticks`; returns the world and every event. */
function match(ticks: number): { w: World; a: number; b: number; events: SimEvent[] } {
  const w = new World(BLACKSITE, { match: true });
  const a = w.addPlayer("alice", 0).id;
  const b = w.addPlayer("bob", 1).id;
  for (let i = 0; i < 4; i++) w.addBot(`bot${i}`, i % 2, "hard");
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    w.step();
    events.push(...w.drainEvents());
  }
  return { w, a, b, events };
}

/**
 * msgpack writes -0 as the integer 0. Harmless here: no sim code depends on the sign of zero (no atan2 / Math.sign /
 * division of velocities in movement, weapons or sound), so the copy is compared with -0 turned into 0.
 */
function noNegZero<T>(v: T): T {
  if (typeof v === "number") return (Object.is(v, -0) ? 0 : v) as T;
  if (Array.isArray(v)) return v.map(noNegZero) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, noNegZero(x)])) as T;
  return v;
}

describe("wire codec (B7a)", () => {
  it("a stream of real snapshots survives encode → decode exactly, through a whole match (B7b stream codec)", () => {
    const { w, a } = match(300);
    const keysA = new ViewState();
    const enc = new ServerEncoder();
    const dec = new ServerDecoder();
    w.match!.timeLeft = 40; // to the end and past it: every kind of message, structures reused all along
    w.match!.scores[0]! += 1; // and a leader, so the clock ends it (not overtime)
    for (let i = 0; i < 1500; i++) {
      w.step();
      const snap = snapshotFor(w, a, w.drainEvents(), keysA);
      const copy = (globalThis as unknown as { structuredClone<T>(v: T): T }).structuredClone(snap); // the snapshot points at live state: compare with a copy taken now
      expect(dec.decode(enc.encode(snap))).toEqual(noNegZero(copy));
    }
    expect(w.match!.over).toBe(true);
  });

  it("client messages round-trip; garbage and unknown types are rejected, not thrown", () => {
    const input: ClientMsg = { t: "input", input: { seq: 7, moveX: -1, moveZ: 0.5, yaw: 1.25, pitch: -0.3, buttons: 1024 | 16, slot: 1 } };
    expect(decodeClient(encode(input))).toEqual(input);
    const join: ClientMsg = { t: "join", name: "Operative" };
    expect(decodeClient(encode(join))).toEqual(join);
    expect(decodeClient(encode({ t: "enter", extra: 1 } as never))).toEqual({ t: "enter" }); // B9a: the server must hear it
    expect(decodeClient(new Uint8Array([0xc1, 0xff, 0x00]))).toBeNull();
    expect(decodeClient(new Uint8Array([]))).toBeNull();
    expect(decodeClient(encode({ t: "evil" } as unknown as ClientMsg))).toBeNull();
    expect(decodeClient(encode(42 as unknown as ClientMsg))).toBeNull();
  });

  it("a 6-player match fits the TECH.md budget: under 600 bytes a snapshot on average (B7b)", () => {
    const { w, a } = match(1800); // a minute in: fights
    const view = new ViewState();
    const enc = new ServerEncoder();
    const sizes: number[] = [];
    for (let i = 0; i < 900; i++) {
      w.step();
      sizes.push(enc.encode(snapshotFor(w, a, w.drainEvents(), view)).byteLength);
    }
    const first = sizes.shift()!; // structures, roster and stats all go out once
    const avg = sizes.reduce((x, y) => x + y, 0) / sizes.length;
    const max = Math.max(...sizes);
    (globalThis as unknown as { process: { stdout: { write(s: string): void } } }).process.stdout.write(`snapshot bytes: first ${first}, avg ${avg.toFixed(0)}, max ${max}\n`);
    expect(avg).toBeLessThan(600); // ≈ 18 KB/s at 30 Hz
    expect(max).toBeLessThan(1500);
    expect(first).toBeLessThan(4000);
  });
});

describe("per-viewer snapshots (B7a)", () => {
  it("only the viewer's own entry carries health, gun and the input ack", () => {
    const { w, a, b } = match(30);
    const snap = snapshotFor(w, a, [], new ViewState());
    expect(snap.players).toHaveLength(6);
    for (const p of snap.players) {
      if (p.id === a) expect(p.own).toMatchObject({ hp: 100, lastSeq: 0 });
      else expect(p.own).toBeUndefined();
      expect(p).not.toHaveProperty("hp");
      expect(p).not.toHaveProperty("gun");
    }
    expect(snapshotFor(w, b, [], new ViewState()).players.find((p) => p.id === b)!.own).toBeDefined();
  });

});

const BODY_FIELDS = "alive,crouched,k,pitch,sliding,squad,x,y,yaw,z"; // B16i: sliding

describe("anonymous enemy bodies (B7b)", () => {
  it("enemies have no position in the roster; they come as keyed bodies, sorted, stable, all alike", () => {
    const { w, a } = match(60);
    const keys = new ViewState();
    const s1 = snapshotFor(w, a, [], keys);
    const mySquad = w.players.get(a)!.squad;
    for (const p of s1.players) expect(p.move !== undefined).toBe(p.squad === mySquad);
    expect(s1.bodies).toHaveLength(3); // the enemy team
    expect(s1.bodies.every((b) => Object.keys(b).sort().join(",") === BODY_FIELDS)).toBe(true);
    expect(s1.bodies.every((b) => b.k >= BODY_KEY_BASE && b.squad !== mySquad)).toBe(true);
    expect(new Set(s1.bodies.map((b) => b.k)).size).toBe(3);
    expect(s1.bodies.map((b) => b.k)).toEqual([...s1.bodies.map((b) => b.k)].sort((x, y) => x - y));
    // positions are the real ones, under keys that stay put from tick to tick
    const cm = (v: number): number => Math.round(v * 100) / 100; // quantized to the cm on the wire
    const real = [...w.players.values()].filter((p) => p.squad !== mySquad).map((p) => `${cm(p.move.x)},${cm(p.move.z)}`).sort();
    expect(s1.bodies.map((b) => { const q = bodyPose(b); return `${q.x},${q.z}`; }).sort()).toEqual(real);
    w.step();
    expect(snapshotFor(w, a, [], keys).bodies.map((b) => b.k).sort()).toEqual(s1.bodies.map((b) => b.k).sort());
  });

  it("events never tie an enemy id to a body", () => {
    const { w, a, events } = match(1800);
    const keys = new ViewState();
    const mySquad = w.players.get(a)!.squad;
    const enemy = (id: number): boolean => id > 0 && (w.players.get(id)?.squad ?? mySquad) !== mySquad;
    let checked = 0;
    for (let i = 0; i < 1500; i++) {
      w.step();
      const snap = snapshotFor(w, a, w.drainEvents(), keys);
      for (const e of snap.events) {
        checked++;
        if (e.e === "sound") expect(enemy(e.owner)).toBe(false);
        if (e.e === "shot") expect(enemy(e.shooter)).toBe(false);
        if (e.e === "hit") expect(enemy(e.shooter) || (e.kind === "player" && enemy(e.target))).toBe(false);
      }
    }
    expect(checked).toBeGreaterThan(150); // 50 s of a 3v3 bot match (R1: 256 events; 8 players made 300+)
    expect(events.length).toBeGreaterThan(0);
  });

  it("names and stats come in a slow lane: once, then only when they change (B7b)", () => {
    const { w, a } = match(30);
    const view = new ViewState();
    const s1 = snapshotFor(w, a, [], view);
    expect(s1.roster).toHaveLength(6);
    expect(s1.match!.stats).toBeDefined(); // (empty until someone does something)
    expect(s1.players.every((p) => !("name" in p))).toBe(true);
    w.step();
    const s2 = snapshotFor(w, a, [], view);
    expect(s2.roster).toBeUndefined();
    expect(s2.match!.stats).toBeUndefined();
    w.addPlayer("carol", 1);
    w.match!.statsOf(a).shots++;
    const s3 = snapshotFor(w, a, [], view);
    expect(s3.roster!.map((r) => r.name)).toContain("carol");
    expect(s3.match!.stats!.find((x) => x.id === a)!.shots).toBe(1);
    expect(snapshotFor(w, a, [], new ViewState()).roster).toHaveLength(7); // a new viewer gets it all
  });

  it("eventFor: enemy ids become -1, mine and my team's stay, kills keep theirs (table)", async () => {
    const { eventFor } = await import("../src/index.js");
    const squadOf = (id: number): number => (id === 1 || id === 2 ? 0 : 1); // 1 = me, 2 = mate, 3 = enemy
    const f = (e: SimEvent): SimEvent | null => eventFor(e, 1, squadOf);
    const at = { x: 1, y: 2, z: 3 };
    expect(f({ e: "sound", kind: "step", owner: 3, ...at, quiet: false, weapon: null })).toMatchObject({ owner: -1 });
    expect(f({ e: "sound", kind: "step", owner: 1, ...at, quiet: false, weapon: null })).toMatchObject({ owner: 1 });
    expect(f({ e: "hit", shooter: 3, target: 2, kind: "player", dmg: 10, head: false, kill: false, ...at, sx: 0, sz: 0 })).toMatchObject({ shooter: -1, target: 2 });
    expect(f({ e: "hit", shooter: 1, target: 3, kind: "player", dmg: 10, head: false, kill: false, ...at, sx: 0, sz: 0 })).toMatchObject({ shooter: 1, target: -1 });
    expect(f({ e: "kill", killer: 3, victim: 2, weapon: null, head: false })).toMatchObject({ killer: 3, victim: 2 });
    expect(f({ e: "shot", shooter: 3, weapon: "carbine", o: [0, 0, 0], ends: [1, 1, 1] })).toMatchObject({ shooter: -1 });
    expect(f({ e: "matchEnd", winner: 1, scores: [3, 10] })).toEqual({ e: "matchEnd", winner: 1, scores: [3, 10] });
  });

});

describe("untrusted client input (B7a)", () => {
  it("sanitizeInput keeps good inputs, clamps ranges, and rejects anything malformed", async () => {
    const { sanitizeInput } = await import("../src/index.js");
    const good = { seq: 3, moveX: 0.5, moveZ: -1, yaw: 1, pitch: 0.2, buttons: 17, slot: 1 };
    expect(sanitizeInput(good)).toEqual(good);
    expect(sanitizeInput({ ...good, moveX: 9, moveZ: -9, pitch: 5, slot: 7, yaw: -1 })).toEqual({ ...good, moveX: 1, moveZ: -1, pitch: Math.PI / 2, slot: 0, yaw: Math.PI * 2 - 1 });
    for (const bad of [null, 5, "x", {}, { ...good, seq: 0 }, { ...good, seq: 1.5 }, { ...good, moveX: NaN }, { ...good, yaw: Infinity }, { ...good, buttons: -1 }, { ...good, buttons: 1e6 }, { ...good, pitch: "0" }]) {
      expect(sanitizeInput(bad)).toBeNull();
    }
  });

  it("a flooding client can queue at most 1 s of inputs", async () => {
    const { MAX_QUEUED_INPUTS } = await import("../src/index.js");
    const w = new World(BLACKSITE);
    const p = w.addPlayer("flood", 0);
    for (let i = 1; i <= 1000; i++) w.queueInput(p.id, { seq: i, moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0, slot: 0 });
    expect(p.inputs.length).toBe(MAX_QUEUED_INPUTS);
  });
});

describe("roster (B7a: shared by the worker and the server)", () => {
  it("fills both teams to 3 with [BOT]s (or to a size asked for), every personality in play, and names humans safely", async () => {
    const { fillWithBots, addRosterBot, cleanName, TEAMS, TEAM_MAX } = await import("../src/index.js");
    const w = new World(BLACKSITE, { match: true });
    w.addPlayer("me", 0);
    fillWithBots(w, "normal");
    const all = [...w.players.values()];
    expect([TEAMS, TEAM_MAX]).toEqual([2, 3]);
    expect(all).toHaveLength(6);
    for (let t = 0; t < TEAMS; t++) expect(all.filter((p) => p.squad === t)).toHaveLength(TEAM_MAX);
    const bots = all.filter((p) => p.isBot);
    expect(bots.every((b) => b.name.startsWith("[BOT] "))).toBe(true);
    expect(new Set(bots.map((b) => b.name)).size).toBe(5);
    expect(new Set(bots.map((b) => b.style)).size).toBe(5);
    // a bot that leaves frees its name for the next one
    w.removePlayer(bots[2]!.id);
    expect(addRosterBot(w, bots[2]!.squad, "normal").name).toBe(bots[2]!.name);
    const small = new World(BLACKSITE, { match: true });
    fillWithBots(small, "normal", 1); // 1v1
    expect([...small.players.values()].map((p) => p.squad).sort()).toEqual([0, 1]);
    expect(cleanName("[BOT] Kestrel")).toBe("Kestrel");
    expect(cleanName("[ bot ]")).toBe("Operative");
    expect(cleanName("a\u0000b\nc" + "x".repeat(40))).toBe("abc" + "x".repeat(13));
    expect(cleanName(42)).toBe("Operative");
  });
});

describe("hearing range on the wire (B8b)", () => {
  it("a client gets others' sounds and any echo only within hearing radius + margin of where it listens", async () => {
    const { HEAR_MARGIN, SOUND, QUIET_STEP_RADIUS } = await import("../src/index.js");
    const w = new World(BLACKSITE);
    const a = w.addPlayer("alice", 0);
    const mate = w.addPlayer("mate", 0);
    const b = w.addPlayer("bob", 1);
    const put = (p: SimPlayer, x: number, z: number): void => void Object.assign(p.move, { x, y: 0, z });
    put(a, 0, 0);
    put(mate, 40, 0);
    put(b, 30, 0);
    const snd = (owner: number, kind: "shot" | "step", x: number, quiet = false): SimEvent => ({ e: "sound", kind, owner, x, y: 0, z: 0, quiet, weapon: null });
    const just = (r: number): number => Math.sqrt(r * r - 0.62 * 0.62) - 0.05; // in range from alice's ears (y 1.62 vs 1.0)
    const events = [
      snd(b.id, "step", just(SOUND.step + HEAR_MARGIN)), // 0: a step just in range: sent
      snd(b.id, "step", SOUND.step + HEAR_MARGIN + 1), // 1: a step just out of range: not sent
      snd(b.id, "shot", 30), // 2: a shot 30 m away: in range (60 m)
      snd(b.id, "step", 10, true), // 3: a quiet step 10 m away: beyond 4 + margin
      snd(a.id, "step", 0), // 4: alice's own step (she plays it locally, but it is hers to have)
      snd(b.id, "shot", SOUND.shot + HEAR_MARGIN + 2), // 5: a shot beyond the shot radius
      snd(a.id, "shot", SOUND.shot + HEAR_MARGIN + 3), // 6: alice's own shot far away: not sent either
    ];
    expect(QUIET_STEP_RADIUS + HEAR_MARGIN).toBeLessThan(10);
    const got = (viewer: number): number[] =>
      snapshotFor(w, viewer, events, new ViewState()).events.filter((e) => e.e === "sound").map((e) => events.findIndex((x) => x.e === "sound" && e.e === "sound" && x.x === e.x && x.kind === e.kind && x.quiet === e.quiet));
    expect(got(a.id)).toEqual([0, 2, 4]);
    // dead: alice also hears around her living teammate (her death screen spectates them)
    a.protectT = 0;
    w.damagePlayer(a, 1000, null, null, false);
    expect(a.alive).toBe(false);
    // the far step is 17 m from the mate, both far shots 26–27 m; the quiet step is 30 m from the mate: no
    expect(got(a.id)).toEqual([0, 1, 2, 4, 5, 6]);
  });
});
