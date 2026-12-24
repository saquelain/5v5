import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BODY_KEY_BASE,
  BTN_ABILITY,
  BTN_INTERACT,
  ViewState,
  World,
  bodyPose,
  chOf,
  decodeClient,
  ServerDecoder,
  ServerEncoder,
  encode,
  snapshotFor,
  type ClientMsg,
  type SimEvent,
  type SimPlayer,
  type SnapshotMsg,
} from "../src/index.js";

/** A BLACKSITE match with 2 humans and 6 bots, run for `ticks`; returns the world and every event. */
function match(ticks: number): { w: World; a: number; b: number; events: SimEvent[] } {
  const w = new World(BLACKSITE, { match: true, seed: 4 });
  const a = w.addPlayer("alice", 0).id;
  const b = w.addPlayer("bob", 1).id;
  for (let i = 0; i < 6; i++) w.addBot(`bot${i}`, (i + 2) % 4, "hard");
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

  it("an 8-player match fits the TECH.md budget: under 600 bytes a snapshot on average (B7b)", () => {
    const { w, a } = match(1800); // a minute in: fights, phantoms, cores moving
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
  it("only the viewer's own entry carries health, gun, charges and the input ack", () => {
    const { w, a, b } = match(30);
    const snap = snapshotFor(w, a, [], new ViewState());
    expect(snap.players).toHaveLength(8);
    for (const p of snap.players) {
      if (p.id === a) expect(p.own).toMatchObject({ hp: 100, lastSeq: 0 });
      else expect(p.own).toBeUndefined();
      expect(p).not.toHaveProperty("hp");
      expect(p).not.toHaveProperty("gun");
    }
    expect(snapshotFor(w, b, [], new ViewState()).players.find((p) => p.id === b)!.own).toBeDefined();
  });

  it("Scan Pulse and its marks go to their owner only; everything else to everyone", () => {
    const w = new World(BLACKSITE, { match: true, seed: 4 });
    const a = w.addPlayer("alice", 0);
    const b = w.addPlayer("bob", 1);
    w.queueInput(a.id, { seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BTN_ABILITY.SCAN, slot: 0 });
    w.step();
    const events = w.drainEvents();
    expect(events.some((e) => e.e === "scan")).toBe(true);
    const toA = snapshotFor(w, a.id, events, new ViewState()).events;
    const toB = snapshotFor(w, b.id, events, new ViewState()).events;
    expect(toA.some((e) => e.e === "scan")).toBe(true);
    expect(toB.some((e) => e.e === "scan" || e.e === "scanMark")).toBe(false);
    expect(toB.length).toBe(events.filter((e) => e.e !== "scan" && e.e !== "scanMark").length);
  });
});

/** One tick where `p` holds `buttons` and walks forward on `moveZ`. */
function drive(w: World, p: SimPlayer, buttons = 0, moveZ = 0): void {
  w.queueInput(p.id, { seq: p.lastSeq + 1, moveX: 0, moveZ, yaw: p.move.yaw, pitch: 0, buttons, slot: 0 });
  w.step();
}

const BODY_FIELDS = "alive,carrying,ch,crouched,k,pitch,sliding,squad,x,y,yaw,z"; // B16i: sliding

describe("anonymous enemy bodies (B7b)", () => {
  it("enemies have no position in the roster; they come as keyed bodies, sorted, stable, all alike", () => {
    const { w, a } = match(60);
    const keys = new ViewState();
    const s1 = snapshotFor(w, a, [], keys);
    const mySquad = w.players.get(a)!.squad;
    for (const p of s1.players) expect(p.move !== undefined).toBe(p.squad === mySquad);
    expect(s1.bodies).toHaveLength(6); // 3 enemy duos, no phantoms yet
    expect(s1.bodies.every((b) => Object.keys(b).sort().join(",") === BODY_FIELDS)).toBe(true);
    expect(s1.bodies.every((b) => b.k >= BODY_KEY_BASE && b.squad !== mySquad)).toBe(true);
    expect(new Set(s1.bodies.map((b) => b.k)).size).toBe(6);
    expect(s1.bodies.map((b) => b.k)).toEqual([...s1.bodies.map((b) => b.k)].sort((x, y) => x - y));
    // positions are the real ones, under keys that stay put from tick to tick
    const cm = (v: number): number => Math.round(v * 100) / 100; // quantized to the cm on the wire
    const real = [...w.players.values()].filter((p) => p.squad !== mySquad).map((p) => `${cm(p.move.x)},${cm(p.move.z)}`).sort();
    expect(s1.bodies.map((b) => { const q = bodyPose(b); return `${q.x},${q.z}`; }).sort()).toEqual(real);
    w.step();
    expect(snapshotFor(w, a, [], keys).bodies.map((b) => b.k).sort()).toEqual(s1.bodies.map((b) => b.k).sort());
  });

  it("an enemy's phantom is one more body, its owner gets a new key, and nothing tells them apart", () => {
    const w = new World(BLACKSITE, { match: true, seed: 4 });
    const a = w.addPlayer("alice", 0);
    const mate = w.addPlayer("mate", 0);
    const b = w.addPlayer("bob", 1);
    const keysA = new ViewState();
    const keysMate = new ViewState();
    let before: SnapshotMsg | null = null;
    for (let i = 0; i < 90; i++) {
      drive(w, b, 0, 1);
      before = snapshotFor(w, a.id, w.drainEvents(), keysA);
      snapshotFor(w, mate.id, [], keysMate);
    }
    expect(before!.bodies).toHaveLength(1);
    const oldKey = before!.bodies[0]!.k;
    drive(w, b, BTN_ABILITY.PHANTOM, 1);
    expect(w.phantoms).toHaveLength(1);
    const after = snapshotFor(w, a.id, w.drainEvents(), keysA);
    expect(after.bodies).toHaveLength(2);
    expect(after.bodies.some((x) => x.k === oldKey)).toBe(false); // both keys are new
    expect(after.bodies.every((x) => Object.keys(x).sort().join(",") === BODY_FIELDS && x.squad === 1 && x.alive)).toBe(true);
    expect(after.phantoms).toHaveLength(0); // an enemy's phantom never comes as a phantom
    expect(new Set(after.bodies.map((x) => x.ch)).size).toBe(1); // B10c: it wears its owner's look
    // bob's own squad (him) knows; alice's teammate doesn't either
    expect(snapshotFor(w, b.id, [], new ViewState()).phantoms).toMatchObject([{ owner: b.id }]);
    expect(snapshotFor(w, mate.id, [], keysMate).phantoms).toHaveLength(0);
    // alice scans it: her mark points at the phantom's body key (so it can follow the body), not at its id
    const ph = w.phantoms[0]!;
    Object.assign(a.move, { x: ph.move.x + 3, y: ph.move.y, z: ph.move.z, vx: 0, vy: 0, vz: 0 });
    a.abil.scanCharges = 1;
    w.queueInput(a.id, { seq: a.lastSeq + 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BTN_ABILITY.SCAN, slot: 0 });
    w.queueInput(b.id, { seq: b.lastSeq + 1, moveX: 0, moveZ: 0, yaw: b.move.yaw, pitch: 0, buttons: 0, slot: 0 });
    w.step();
    const scanned = snapshotFor(w, a.id, w.drainEvents(), keysA);
    const mark = scanned.events.find((e) => e.e === "scanMark" && e.kind === "phantom");
    expect(mark).toBeDefined();
    const body = scanned.bodies.find((x) => mark && mark.e === "scanMark" && x.k === mark.id);
    expect(body && bodyPose(body).x).toBeCloseTo(ph.move.x, 1);
    // while it replays, its sounds and fake tracers carry no owner, on any enemy's screen
    for (let i = 0; i < 120; i++) {
      drive(w, b, 0, 0);
      const ev = snapshotFor(w, a.id, w.drainEvents(), keysA).events;
      for (const e of ev) {
        if (e.e === "sound") expect(e.owner).toBe(-1);
        if (e.e === "shot") expect(e.shooter).toBe(-1);
      }
    }
  });

  it("B10c: every body, teammate and phantom carries its character's look; a phantom keeps its owner's", () => {
    const w = new World(BLACKSITE, { match: true, seed: 5 });
    const a = w.addPlayer("alice", 0, false, "wraith");
    const b = w.addPlayer("bob", 1, false, "ghost");
    w.addPlayer("cy", 2, false, "spectre");
    for (let i = 0; i < 30; i++) drive(w, b, 0, 1);
    drive(w, b, BTN_ABILITY.PHANTOM, 1);
    const s = snapshotFor(w, a.id, w.drainEvents(), new ViewState());
    expect(s.bodies.filter((x) => x.squad === 1).map((x) => chOf(x.ch))).toEqual(["ghost", "ghost"]);
    expect(s.bodies.filter((x) => x.squad === 2).map((x) => chOf(x.ch))).toEqual(["spectre"]);
    expect(chOf(s.players.find((p) => p.id === a.id)!.ch)).toBe("wraith");
    expect(s.players.find((p) => p.id === b.id)!.ch).toBeUndefined(); // an enemy's look is on its body only
    expect(chOf(snapshotFor(w, b.id, [], new ViewState()).phantoms[0]!.ch)).toBe("ghost");
    // the phantom keeps the look it was made with
    b.abil.character = "operative";
    expect(snapshotFor(w, a.id, [], new ViewState()).bodies.filter((x) => x.squad === 1).map((x) => chOf(x.ch)).sort()).toEqual(["ghost", "operative"]);
    expect(chOf(undefined)).toBe("operative");
    expect(chOf(99)).toBe("operative");
  });

  it("events never tie an enemy id to a body; a scan mark on an enemy phantom points at its body key", () => {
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
        if (e.e === "ripple") expect(enemy(e.shooter) || e.phantom > 0).toBe(false);
        if (e.e === "alarmPing") expect(enemy(e.id)).toBe(false);
        if (e.e === "scanMark" && e.kind === "phantom" && w.phantoms.find((ph) => ph.id === e.id)?.squad !== mySquad) {
          expect(snap.bodies.some((b) => b.k === e.id)).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(300); // 50 s of bot match; bot timing moves it (B16e reload: 252 in 30 s)
    expect(events.length).toBeGreaterThan(0);
  });

  it("names and stats come in a slow lane: once, then only when they change (B7b)", () => {
    const { w, a } = match(30);
    const view = new ViewState();
    const s1 = snapshotFor(w, a, [], view);
    expect(s1.roster).toHaveLength(8);
    expect(s1.match!.stats).toBeDefined(); // (empty until someone does something)
    expect(s1.players.every((p) => !("name" in p))).toBe(true);
    w.step();
    const s2 = snapshotFor(w, a, [], view);
    expect(s2.roster).toBeUndefined();
    expect(s2.match!.stats).toBeUndefined();
    w.addPlayer("carol", 3);
    w.match!.statsOf(a).shots++;
    const s3 = snapshotFor(w, a, [], view);
    expect(s3.roster!.map((r) => r.name)).toContain("carol");
    expect(s3.match!.stats!.find((x) => x.id === a)!.shots).toBe(1);
    expect(snapshotFor(w, a, [], new ViewState()).roster).toHaveLength(9); // a new viewer gets it all
  });

  it("eventFor: enemy ids become -1, mine and my squad's stay, kills keep theirs (table)", async () => {
    const { eventFor } = await import("../src/index.js");
    const view = new ViewState();
    const squadOf = (id: number): number => (id === 1 || id === 2 ? 0 : 1); // 1 = me, 2 = mate, 3 = enemy
    const f = (e: SimEvent): SimEvent | null => eventFor(e, 1, squadOf, view);
    const at = { x: 1, y: 2, z: 3 };
    expect(f({ e: "alarmPing", id: 3, squad: 1, ...at })).toMatchObject({ id: -1, squad: 1 });
    expect(f({ e: "alarmPing", id: 1, squad: 0, ...at })).toMatchObject({ id: 1 });
    expect(f({ e: "sound", kind: "step", owner: 3, ...at, quiet: false, weapon: null })).toMatchObject({ owner: -1 });
    expect(f({ e: "sound", kind: "step", owner: 1, ...at, quiet: false, weapon: null })).toMatchObject({ owner: 1 });
    expect(f({ e: "hit", shooter: 3, target: 2, kind: "player", dmg: 10, head: false, kill: false, ...at, sx: 0, sz: 0 })).toMatchObject({ shooter: -1, target: 2 });
    expect(f({ e: "hit", shooter: 1, target: 3, kind: "player", dmg: 10, head: false, kill: false, ...at, sx: 0, sz: 0 })).toMatchObject({ shooter: 1, target: -1 });
    expect(f({ e: "ripple", shooter: 3, phantom: 5000, ...at })).toMatchObject({ shooter: -1, phantom: -1 });
    expect(f({ e: "kill", killer: 3, victim: 2, weapon: null, head: false })).toMatchObject({ killer: 3, victim: 2 });
    expect(f({ e: "scan", owner: 3, ...at })).toBeNull();
    expect(f({ e: "scanMark", owner: 1, kind: "step", id: 3, ...at })).toMatchObject({ id: -1 });
  });

  it("a core an enemy carries has no position for you; your squad's carrier's core does", () => {
    const w = new World(BLACKSITE, { match: true, seed: 7 });
    const a = w.addPlayer("alice", 0);
    const b = w.addPlayer("bob", 1);
    const c = w.match!.cores.find((k) => k.state !== "carried")!;
    Object.assign(b.move, { x: c.x + 0.5, y: c.y, z: c.z, vx: 0, vy: 0, vz: 0, onGround: true });
    Object.assign(b.lastGround, { x: c.x + 0.5, y: c.y, z: c.z });
    for (let i = 0; i < 90 && !b.move.carrying; i++) drive(w, b, BTN_INTERACT);
    expect(b.move.carrying).toBe(true);
    const toA = snapshotFor(w, a.id, [], new ViewState()).match!.cores.find((k) => k.id === c.id)!;
    const toB = snapshotFor(w, b.id, [], new ViewState()).match!.cores.find((k) => k.id === c.id)!;
    expect(toA).toMatchObject({ state: "carried", carrier: b.id, x: 0, y: 0, z: 0 });
    expect(toB.x).toBeCloseTo(b.move.x, 5);
    expect(toB.z).toBeCloseTo(b.move.z, 5);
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
  it("fills every squad to 2 with [BOT]s, every personality in play, and names humans safely", async () => {
    const { fillWithBots, addRosterBot, cleanName, SQUADS, SQUAD_SIZE } = await import("../src/index.js");
    const w = new World(BLACKSITE, { match: true, seed: 1 });
    w.addPlayer("me", 0);
    fillWithBots(w, "normal");
    const all = [...w.players.values()];
    expect(all).toHaveLength(SQUADS * SQUAD_SIZE);
    for (let s = 0; s < SQUADS; s++) expect(all.filter((p) => p.squad === s)).toHaveLength(SQUAD_SIZE);
    const bots = all.filter((p) => p.isBot);
    expect(bots.every((b) => b.name.startsWith("[BOT] "))).toBe(true);
    expect(new Set(bots.map((b) => b.name)).size).toBe(7);
    expect(new Set(bots.map((b) => b.style)).size).toBe(5);
    // a bot that leaves frees its name for the next one
    w.removePlayer(bots[2]!.id);
    expect(addRosterBot(w, bots[2]!.squad, "normal").name).toBe(bots[2]!.name);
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
    // dead: alice also hears around her living squadmate (her death screen spectates them)
    a.protectT = 0;
    w.damagePlayer(a, 1000, null, null, false);
    expect(a.alive).toBe(false);
    // the far step is 17 m from the mate, both far shots 26–27 m; the quiet step is 30 m from the mate: no
    expect(got(a.id)).toEqual([0, 1, 2, 4, 5, 6]);
  });
});
