import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN_ABILITY,
  World,
  decodeClient,
  decodeServer,
  encode,
  snapshotFor,
  type ClientMsg,
  type SimEvent,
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
  it("a real snapshot survives encode → decode exactly", () => {
    const { w, a } = match(300);
    for (let i = 0; i < 60; i++) {
      w.step();
      const snap = snapshotFor(w, a, w.drainEvents());
      const copy = (globalThis as unknown as { structuredClone<T>(v: T): T }).structuredClone(snap); // the snapshot points at live state: compare with a copy taken now
      expect(decodeServer(encode(snap))).toEqual(noNegZero(copy));
    }
  });

  it("client messages round-trip; garbage and unknown types are rejected, not thrown", () => {
    const input: ClientMsg = { t: "input", input: { seq: 7, moveX: -1, moveZ: 0.5, yaw: 1.25, pitch: -0.3, buttons: 1024 | 16, slot: 1 } };
    expect(decodeClient(encode(input))).toEqual(input);
    const join: ClientMsg = { t: "join", name: "Operative" };
    expect(decodeClient(encode(join))).toEqual(join);
    expect(decodeClient(new Uint8Array([0xc1, 0xff, 0x00]))).toBeNull();
    expect(decodeClient(new Uint8Array([]))).toBeNull();
    expect(decodeClient(encode({ t: "evil" } as unknown as ClientMsg))).toBeNull();
    expect(decodeClient(encode(42 as unknown as ClientMsg))).toBeNull();
  });

  it("an 8-player match snapshot stays small enough for 30 Hz (budget tightened in B7b)", () => {
    const { w, a } = match(600);
    let max = 0;
    for (let i = 0; i < 90; i++) {
      w.step();
      max = Math.max(max, encode(snapshotFor(w, a, w.drainEvents())).byteLength);
    }
    expect(max).toBeLessThan(8000); // ≤ 240 KB/s at 30 Hz: fine on broadband, B7b trims it
  });
});

describe("per-viewer snapshots (B7a)", () => {
  it("only the viewer's own entry carries health, gun, charges and the input ack", () => {
    const { w, a, b } = match(30);
    const snap = snapshotFor(w, a, []);
    expect(snap.players).toHaveLength(8);
    for (const p of snap.players) {
      if (p.id === a) expect(p.own).toMatchObject({ hp: 100, lastSeq: 0 });
      else expect(p.own).toBeUndefined();
      expect(p).not.toHaveProperty("hp");
      expect(p).not.toHaveProperty("gun");
    }
    expect(snapshotFor(w, b, []).players.find((p) => p.id === b)!.own).toBeDefined();
  });

  it("Scan Pulse and its marks go to their owner only; everything else to everyone", () => {
    const w = new World(BLACKSITE, { match: true, seed: 4 });
    const a = w.addPlayer("alice", 0);
    const b = w.addPlayer("bob", 1);
    w.queueInput(a.id, { seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BTN_ABILITY.SCAN, slot: 0 });
    w.step();
    const events = w.drainEvents();
    expect(events.some((e) => e.e === "scan")).toBe(true);
    const toA = snapshotFor(w, a.id, events).events;
    const toB = snapshotFor(w, b.id, events).events;
    expect(toA.some((e) => e.e === "scan")).toBe(true);
    expect(toB.some((e) => e.e === "scan" || e.e === "scanMark")).toBe(false);
    expect(toB.length).toBe(events.filter((e) => e.e !== "scan" && e.e !== "scanMark").length);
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
