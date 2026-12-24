import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { MAP_EVENT, ServerDecoder, TICK_DT, encode, type ClientMsg, type ServerMsg } from "@echo/shared";
import { MAX_HUMANS, Room, type Conn } from "../src/room.js";
import { startServer } from "../src/server.js";
import { FakeConn } from "./fake.js";

function room(dev = false): { r: Room; join: (name: string, extra?: Partial<Extract<ClientMsg, { t: "join" }>>) => FakeConn; step: (n?: number) => void } {
  const r = new Room({ bots: "normal", dev, seed: () => 7 });
  let now = 0;
  r.pump(now);
  return {
    r,
    join: (name, extra = {}) => {
      const c = new FakeConn();
      r.connect(c);
      r.message(c, { t: "join", name, ...extra });
      return c;
    },
    step: (n = 1) => {
      for (let i = 0; i < n; i++) {
        now += TICK_DT * 1000 + 0.01;
        r.pump(now);
      }
    },
  };
}

describe("characters (B10a)", () => {
  it("join and enter carry the pick, char changes it from the next life, junk is the standard kit, and a new match keeps it", () => {
    const { r, join, step } = room(true);
    const a = join("alice", { character: "ghost" });
    const w = join("wendy", { watch: true });
    step(2);
    const me = (c: ReturnType<typeof join>) => r.world!.players.get(c.last("welcome")!.id)!;
    expect(me(a).abil.character).toBe("ghost");
    r.message(w, { t: "enter", character: "spectre" });
    step();
    expect(me(w).abil.character).toBe("spectre");
    me(a).protectT = 0;
    r.message(a, { t: "char", character: "wraith" });
    step();
    expect(me(a).abil.character).toBe("ghost"); // mid-life: from the next one
    r.message(a, { t: "dev", cmd: "die" });
    step(30 * 6);
    expect(me(a).abil.character).toBe("wraith");
    r.message(w, { t: "char", character: "root" as never });
    step();
    expect(me(w).pick).toBe("operative");
    r.message(a, { t: "dev", cmd: "endMatch" });
    step(3);
    r.message(a, { t: "join", name: "alice" }); // Play again
    step(2);
    expect(me(a).abil.character).toBe("wraith");
  });
});

describe("loadout (B11a)", () => {
  it("join and enter carry the primary, loadout changes it from the next life, junk is the carbine, a new match keeps it", () => {
    const { r, join, step } = room(true);
    const a = join("alice", { primary: "longline" });
    const w = join("wendy", { watch: true });
    step(2);
    const me = (c: ReturnType<typeof join>) => r.world!.players.get(c.last("welcome")!.id)!;
    expect(me(a).gun.loadout[0]).toBe("longline");
    r.message(w, { t: "enter", primary: "wasp" });
    step();
    expect(me(w).gun.loadout[0]).toBe("wasp");
    me(a).protectT = 0;
    r.message(a, { t: "loadout", primary: "breacher" });
    step();
    expect(me(a).gun.loadout[0]).toBe("longline"); // mid-life
    r.message(a, { t: "dev", cmd: "die" });
    step(30 * 6);
    expect(me(a).gun.loadout[0]).toBe("breacher");
    r.message(w, { t: "loadout", primary: "minigun" as never });
    step();
    expect(me(w).primary).toBe("carbine");
    r.message(a, { t: "dev", cmd: "endMatch" });
    step(3);
    r.message(a, { t: "join", name: "alice" }); // Play again
    step(2);
    expect(me(a).gun.loadout[0]).toBe("breacher");
  });
});

describe("watch from the menu, then enter (B9a)", () => {
  it("a watcher holds no seat and nobody can shoot them; their snapshots are a spectator's", () => {
    const { r, join, step } = room();
    const w = join("wendy", { watch: true });
    step(3);
    const welcome = w.last("welcome")!;
    expect(welcome).toMatchObject({ id: 0, watching: true });
    expect(welcome.token).toBeUndefined();
    const players = [...r.world!.players.values()];
    expect(players).toHaveLength(8);
    expect(players.every((p) => p.isBot)).toBe(true); // all [BOT]: the menu reader isn't in the match
    expect(r.humans).toBe(0);
    expect(r.seatsFree).toBe(MAX_HUMANS);
    const snap = w.last("snapshot")!;
    expect(snap.players.every((p) => !p.own && !p.move)).toBe(true); // nobody's private part, no positions
    expect(snap.bodies).toHaveLength(8); // every operative as an anonymous body (the menu backdrop)
  });

  it("enter takes a bot's seat in the same match; the bot count drops by one", () => {
    const { r, join, step } = room();
    const w = join("wendy", { watch: true });
    step(5);
    const tick = r.world!.tick;
    r.message(w, { t: "enter" });
    step();
    const welcome = w.last("welcome")!;
    expect(welcome).toMatchObject({ entered: true });
    expect(welcome.id).toBeGreaterThan(0);
    expect(typeof welcome.token).toBe("string");
    expect(r.world!.tick).toBeGreaterThan(tick); // the same match, not a new one
    const players = [...r.world!.players.values()];
    expect(players).toHaveLength(8);
    expect(players.filter((p) => !p.isBot).map((p) => p.name)).toEqual(["wendy"]);
    expect(w.last("snapshot")!.players.find((p) => p.id === welcome.id)!.own).toBeDefined();
    r.message(w, { t: "enter" }); // a second enter changes nothing
    step();
    expect([...r.world!.players.values()].filter((p) => !p.isBot)).toHaveLength(1);
  });

  it("watchers keep the room's match alive and get a new one when it ends with nobody seated", () => {
    const { r, join, step } = room(true);
    const w = join("wendy", { watch: true });
    step(2);
    const first = r.world;
    r.message(w, { t: "dev", cmd: "holdBots", on: true }); // match-wide hooks work for a watcher (dev server)
    step();
    expect(r.world!.holdBots).toBe(true);
    r.message(w, { t: "dev", cmd: "endMatch" });
    step(3);
    expect(r.world).not.toBe(first); // a fresh match, not the results screen
    expect(r.world!.match!.over).toBe(false);
    expect(w.got.filter((m) => m.t === "welcome" && m.watching)).toHaveLength(2);
  });

  it("a seated player's Play again keeps watchers watching", () => {
    const { r, join, step } = room(true);
    const a = join("alice");
    const w = join("wendy", { watch: true });
    step(2);
    r.message(a, { t: "dev", cmd: "endMatch" });
    step(3);
    expect(r.world!.match!.over).toBe(true); // alice is seated: the results wait for Play again
    r.message(a, { t: "join", name: "alice" });
    step();
    expect([...r.world!.players.values()].filter((p) => !p.isBot).map((p) => p.name)).toEqual(["alice"]);
    expect(w.last("welcome")).toMatchObject({ id: 0, watching: true });
  });
});

describe("online room (B7a)", () => {
  it("the first human starts an 8-player match; humans take bots' places, spread over squads", () => {
    const { r, join, step } = room();
    const a = join("alice");
    const b = join("bob");
    step(2);
    const players = [...r.world!.players.values()];
    expect(players).toHaveLength(8);
    expect(players.filter((p) => !p.isBot).map((p) => p.name)).toEqual(["alice", "bob"]);
    const wa = a.last("welcome")!;
    const wb = b.last("welcome")!;
    expect(r.world!.players.get(wa.id)!.squad).not.toBe(r.world!.players.get(wb.id)!.squad);
    // each gets their own snapshot: own private part, nobody else's
    const sa = a.last("snapshot")!;
    expect(sa.players.find((p) => p.id === wa.id)!.own).toBeDefined();
    expect(sa.players.find((p) => p.id === wb.id)!.own).toBeUndefined();
    expect(b.last("snapshot")!.players.find((p) => p.id === wb.id)!.own).toBeDefined();
  });

  it("inputs move the player; malformed or replayed inputs are dropped", () => {
    const { r, join, step } = room();
    const a = join("alice");
    step();
    const id = a.last("welcome")!.id;
    const p = r.world!.players.get(id)!;
    const x0 = p.move.x;
    const z0 = p.move.z;
    // garbage first, each with a fresh seq: none may be applied (the ack stays 0, the position stays put and finite)
    const garbage = [
      { moveX: NaN, moveZ: 1, yaw: 0, pitch: 0, buttons: 0, slot: 0 },
      { moveX: 0, moveZ: 1, yaw: Infinity, pitch: 0, buttons: 0, slot: 0 },
      { moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: -5, slot: 0 },
      { moveX: "1", moveZ: 1, yaw: 0, pitch: 0, buttons: 0, slot: 0 },
    ];
    garbage.forEach((g, i) => r.message(a, { t: "input", input: { seq: i + 1, ...g } as never }));
    step(3);
    expect(p.lastSeq).toBe(0);
    expect([p.move.x, p.move.z]).toEqual([x0, z0]);
    for (let seq = 1; seq <= 30; seq++) {
      r.message(a, { t: "input", input: { seq, moveX: 0, moveZ: 1, yaw: p.move.yaw, pitch: 0, buttons: 0, slot: 0 } });
      step();
    }
    expect(Math.hypot(p.move.x - x0, p.move.z - z0)).toBeGreaterThan(3);
    expect(Number.isFinite(p.move.x) && Number.isFinite(p.move.z)).toBe(true);
    expect(a.last("snapshot")!.players.find((q) => q.id === id)!.own!.lastSeq).toBe(30);
  });

  it("a dropped human's seat is held 30 s, then a [BOT] takes over the operative where it is (B8b)", () => {
    const { r, join, step } = room();
    const a = join("alice");
    const b = join("bob");
    step(3);
    const w = r.world!;
    const id = b.last("welcome")!.id;
    const p = w.players.get(id)!;
    p.protectT = 600; // bots must not decide this test: an idle operative is shot sooner or later (LESSONS 58)
    // bob carries a core when the connection drops: it falls at once (an idle carrier would stall the match)
    const core = w.match!.cores.find((c) => c.state === "site")!;
    Object.assign(core, { state: "carried", carrier: id });
    p.move.carrying = true;
    r.disconnect(b);
    expect(core.state).toBe("dropped");
    expect(r.away).toBe(1);
    // mid-air when it dropped: an idle operative still falls (it gets an empty input every tick)
    p.move.y += 2;
    p.move.onGround = false;
    step(30);
    expect(p.move.onGround).toBe(true);
    const at = { x: p.move.x, z: p.move.z };
    step(30 * 25); // 25 s: still held, still bob, standing where he was (idle inputs: gravity, no movement)
    expect(p.isBot).toBe(false);
    expect(p.name).toBe("bob");
    expect(Math.hypot(p.move.x - at.x, p.move.z - at.z)).toBeLessThan(0.05);
    p.kills = 3;
    step(30 * 4);
    const humanSeq = p.lastSeq;
    step(30 * 2); // past 30 s: a bot drives the same operative, from the same spot, with its own (empty) line
    expect(r.away).toBe(0);
    expect(w.players.get(id)).toBe(p);
    expect(p.isBot).toBe(true);
    expect(p.name.startsWith("[BOT] ")).toBe(true);
    expect(p.kills).toBe(0);
    expect(w.players.size).toBe(8);
    // the others' roster (the slow lane) says so: the same id is now a [BOT]
    const roster = a.got.filter((m) => m.t === "snapshot" && m.roster).at(-1);
    expect(roster?.t === "snapshot" && roster.roster!.find((e) => e.id === id)).toMatchObject({ isBot: true });
    // and it plays: its inputs come after bob's last one, so they are used (checked over its first second: once it
    // fires, its protection ends and the match may kill it, which a map change can move earlier: LESSONS 58)
    expect(p.lastSeq).toBeGreaterThan(humanSeq + 15);
    // the last human leaving: the room sleeps only once that seat's hold is over too
    r.disconnect(a);
    step(2);
    expect(r.world).not.toBeNull();
    step(30 * 31);
    expect(r.world).toBeNull();
  });

  it("a join with the seat's token within 30 s gets the same operative back, once (B8b)", () => {
    const { r, join, step } = room(true);
    join("alice");
    const b = join("bob");
    step(3);
    const w1 = b.last("welcome")!;
    expect(w1.token).toMatch(/^[0-9a-f]{32}$/);
    const id = w1.id;
    r.world!.players.get(id)!.protectT = 600; // bots must not decide this test (LESSONS 58)
    r.disconnect(b);
    step(30 * 10);
    const back = join("someone else", { token: w1.token });
    const w2 = back.last("welcome")!;
    expect(w2).toMatchObject({ id, resumed: true });
    expect(w2.token).not.toBe(w1.token); // a new token with every welcome
    expect(r.world!.players.get(id)!.name).toBe("bob"); // the seat's name, not the new one
    expect(r.away).toBe(0);
    step(1);
    const snap = back.last("snapshot")!;
    expect(snap.roster?.length).toBe(8); // a fresh view: everything is sent again
    // the new client numbers its inputs from 1 again, and they move the operative
    const x0 = r.world!.players.get(id)!.move.x;
    for (let i = 1; i <= 15; i++) {
      r.message(back, { t: "input", input: { seq: i, moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0 } });
      step(1);
    }
    expect(Math.abs(r.world!.players.get(id)!.move.x - x0)).toBeGreaterThan(1);
    // the old token is spent: it is just a new player now
    const again = join("bob2", { token: w1.token });
    expect(again.last("welcome")!.id).not.toBe(id);
    expect(again.last("welcome")!.resumed).toBeUndefined();
    // and the resumed player is part of the next match (Play again), under the seat's name
    r.message(back, { t: "dev", cmd: "endMatch" });
    step(2);
    expect(r.world!.match!.over).toBe(true);
    const before = back.got.length;
    r.message(back, { t: "join", name: "x" });
    const next = back.got.slice(before).find((m) => m.t === "welcome");
    expect(next).toBeDefined();
    expect(r.world!.players.get(next!.t === "welcome" ? next!.id : 0)?.name).toBe("bob");
  });

  it("a join with a still-connected seat's token takes the seat over (a reload's join can beat the old close)", () => {
    const { r, join, step } = room(true);
    join("alice");
    const b = join("bob");
    step(3);
    const w1 = b.last("welcome")!;
    const id = w1.id;
    r.world!.players.get(id)!.protectT = 600; // bots must not decide this test (LESSONS 58)
    // no token, or an empty one, takes nothing (a socket that hasn't joined has token "")
    const nobody = join("x", { token: "" });
    expect(nobody.last("welcome")!.id).not.toBe(id);
    expect(b.closed).toBeNull();
    const back = join("someone else", { token: w1.token });
    expect(back.last("welcome")).toMatchObject({ id, resumed: true });
    expect(b.closed?.code).toBe(4005);
    expect(r.world!.players.get(id)!.name).toBe("bob");
    expect([r.humans, r.away, r.connections]).toEqual([3, 0, 3]);
    const seen = b.got.length;
    step(3);
    expect(b.got.length).toBe(seen); // the old connection gets nothing more
    const firstSnap = back.got.find((m) => m.t === "snapshot");
    expect(firstSnap?.t === "snapshot" && firstSnap.roster?.length).toBe(8); // a fresh view: everything again
    // its close comes now: the seat stays with the new connection
    r.disconnect(b);
    step(3);
    expect([r.humans, r.away]).toEqual([3, 0]);
    const x0 = r.world!.players.get(id)!.move.x;
    for (let i = 1; i <= 15; i++) {
      r.message(back, { t: "input", input: { seq: i, moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0 } });
      step(1);
    }
    expect(Math.abs(r.world!.players.get(id)!.move.x - x0)).toBeGreaterThan(1);
    // the taken-over token is spent: the old page's token is a new player now
    const stale = join("bob2", { token: w1.token });
    expect(stale.last("welcome")!.id).not.toBe(id);
    expect(back.closed).toBeNull();
  });

  it("held seats count toward the 8 (a returning player always fits); a joiner replaces a dead bot first, never a carrier if it can help it (B8b)", () => {
    const { r, join, step } = room();
    const conns = Array.from({ length: MAX_HUMANS }, (_, i) => join(`p${i}`));
    step(2);
    const tok = conns[3]!.last("welcome")!.token!;
    r.disconnect(conns[3]!);
    expect(join("late").closed?.code).toBe(4001);
    const back = join("p3", { token: tok });
    expect(back.closed).toBeNull();
    expect(back.last("welcome")!.resumed).toBe(true);

    const s = room();
    s.join("alice");
    s.step(2);
    const w = s.r.world!;
    // bob will go to squad 1: one of its bots is dead, the other carries a core
    const [b1, b2] = [...w.players.values()].filter((p) => p.isBot && p.squad === 1);
    const core = w.match!.cores.find((c) => c.state === "site")!;
    Object.assign(core, { state: "carried", carrier: b1!.id });
    b1!.move.carrying = true;
    w.damagePlayer(b2!, 1000, null, null, false);
    s.join("bob");
    expect(w.players.has(b2!.id)).toBe(false); // the dead one made room
    expect(w.players.has(b1!.id)).toBe(true);
    expect(core.state).toBe("carried");
  });

  it("test hooks and forced events work only on a dev server", () => {
    const pub = room(false);
    const a = pub.join("alice", { event: "lockdown" });
    pub.step();
    pub.r.message(a, { t: "dev", cmd: "endMatch" });
    pub.step(2);
    expect(pub.r.world!.match!.over).toBe(false);
    expect(pub.r.world!.match!.event.startAt).toBe(MAP_EVENT.at); // the normal 3:00 event, not forced to ~25 s in
    const dev = room(true);
    const d = dev.join("dev", { event: "lockdown" });
    dev.step();
    expect(dev.r.world!.match!.event.kind).toBe("lockdown");
    dev.r.message(d, { t: "dev", cmd: "endMatch" });
    dev.step(2);
    expect(dev.r.world!.match!.over).toBe(true);
  });

  it("Play again restarts only after the match is over, for everyone, in the same squads", () => {
    const { r, join, step } = room(true);
    const a = join("alice");
    const b = join("bob");
    step();
    const w1 = r.world;
    const squadOf = (c: FakeConn): number => r.world!.players.get(c.last("welcome")!.id)!.squad;
    const sa = squadOf(a);
    const sb = squadOf(b);
    r.message(a, { t: "join", name: "alice" }); // mid-match: ignored
    expect(r.world).toBe(w1);
    r.message(a, { t: "dev", cmd: "endMatch" });
    step(2);
    r.message(b, { t: "join", name: "bob" });
    expect(r.world).not.toBe(w1);
    expect(a.got.filter((m) => m.t === "welcome")).toHaveLength(2);
    expect(squadOf(a)).toBe(sa);
    expect(squadOf(b)).toBe(sb);
    expect(r.world!.players.size).toBe(8);
  });

  it("answers a ping with a pong carrying the same t0, in the same stream as the snapshots (B7c)", () => {
    const { r, join, step } = room();
    const a = join("alice");
    step(2);
    r.message(a, { t: "ping", t0: 4242.5 });
    step(1);
    const i = a.got.findIndex((m) => m.t === "pong");
    expect(a.got[i]).toEqual({ t: "pong", t0: 4242.5 });
    expect(a.got.slice(i + 1).some((m) => m.t === "snapshot")).toBe(true); // and the stream decodes on
  });

  it("the lag simulator (dev only) delays both directions by about half the round trip each, in order (B7c)", () => {
    const lagged = room(true);
    const a = lagged.join("alice", { lag: { lag: 200, jitter: 0, loss: 0 } });
    lagged.step(2); // 67 ms: the welcome is still on its way (100 ms one way)
    expect(a.got).toHaveLength(0);
    lagged.step(2); // 134 ms
    expect(a.got[0]!.t).toBe("welcome");
    expect(a.got.slice(1).every((m) => m.t === "snapshot")).toBe(true); // and in order: the stream decodes
    // a ping: 100 ms to the server, 100 ms back
    lagged.r.message(a, { t: "ping", t0: 1 });
    const before = a.got.length;
    lagged.step(5); // 167 ms
    expect(a.got.slice(before).some((m) => m.t === "pong")).toBe(false);
    lagged.step(2); // 233 ms
    expect(a.got.slice(before).some((m) => m.t === "pong")).toBe(true);
    // a public server ignores it
    const pub = room(false);
    const b = pub.join("bob", { lag: { lag: 200, jitter: 0, loss: 0 } });
    pub.step(1);
    expect(b.got[0]!.t).toBe("welcome");
  });

  it("under the lag simulator a drop still delivers what was sent before it, and a resumed seat stays lagged (B8b)", () => {
    const { r, join, step } = room(true);
    const lag = { lag: 200, jitter: 0, loss: 0 };
    join("alice");
    const b = join("bob", { lag });
    step(5);
    const w1 = b.last("welcome")!;
    const p = r.world!.players.get(w1.id)!;
    p.protectT = 0;
    // the online smoke's order: a shield, then the drop at once, while the shield is still on its way (100 ms)
    r.message(b, { t: "dev", cmd: "shield" });
    r.disconnect(b);
    step(1);
    expect(p.protectT).toBeGreaterThan(0);
    expect(r.away).toBe(1);
    // the seat comes back, and its welcome takes the lagged way too
    const back = join("bob", { token: w1.token, lag });
    expect(back.got).toHaveLength(0);
    step(4);
    expect(back.last("welcome")).toMatchObject({ id: w1.id, resumed: true });
    // inputs numbered from 1 again move him, through the delay line
    const x0 = p.move.x;
    for (let i = 1; i <= 15; i++) {
      r.message(back, { t: "input", input: { seq: i, moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0 } });
      step(1);
    }
    step(4);
    expect(p.lastSeq).toBe(15);
    expect(Math.abs(p.move.x - x0)).toBeGreaterThan(1);
  });

  it("refuses a 9th connection, names can't pose as bots, and a slow client skips snapshots", () => {
    const { r, join, step } = room();
    const conns = Array.from({ length: MAX_HUMANS }, (_, i) => join(i === 0 ? "[BOT] Kestrel" : `p${i}`));
    const ninth = join("late");
    expect(ninth.closed?.code).toBe(4001);
    step();
    const humans = [...r.world!.players.values()].filter((p) => !p.isBot);
    expect(humans).toHaveLength(8);
    expect(humans[0]!.name).toBe("Kestrel");
    const slow = conns[1]!;
    slow.buffered = 10 * 1024 * 1024;
    const before = slow.got.length;
    const other = conns[2]!.got.length;
    // B7b: a skipped snapshot must never reach the stream encoder, or the client's decoder falls out of step
    const enc = (r as unknown as { members: Map<Conn, { enc: { encode(m: unknown): Uint8Array } }> }).members.get(slow)!.enc;
    let encoded = 0;
    const real = enc.encode.bind(enc);
    enc.encode = (m) => (encoded++, real(m));
    step(3);
    expect(slow.got.length).toBe(before);
    expect(encoded).toBe(0);
    expect(conns[2]!.got.length).toBe(other + 3);
    slow.buffered = 0;
    step(2);
    expect(slow.got.length).toBe(before + 2); // and it decodes on as if nothing happened
  });
});

describe("over a real WebSocket (B7a)", () => {
  it("join → welcome → snapshots decode; inputs move you; the health check answers", async () => {
    const srv = await startServer({ port: 0, dev: false, bots: "easy" });
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${srv.port}`);
      const got: ServerMsg[] = [];
      const dec = new ServerDecoder();
      ws.on("message", (d) => got.push(dec.decode(new Uint8Array(d as Buffer))));
      await new Promise((r) => ws.on("open", r));
      ws.send(encode({ t: "join", name: "net" }));
      const until = async (f: () => boolean): Promise<void> => {
        for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 10));
        expect(f()).toBe(true);
      };
      await until(() => got.some((m) => m.t === "snapshot"));
      const id = (got.find((m) => m.t === "welcome") as Extract<ServerMsg, { t: "welcome" }>).id;
      const me = (): NonNullable<Extract<ServerMsg, { t: "snapshot" }>["players"][number]> =>
        (got.filter((m) => m.t === "snapshot").at(-1) as Extract<ServerMsg, { t: "snapshot" }>).players.find((p) => p.id === id)!;
      const start = { ...me().move! };
      for (let seq = 1; seq <= 20; seq++) ws.send(encode({ t: "input", input: { seq, moveX: 0, moveZ: 1, yaw: start.yaw, pitch: 0, buttons: 0, slot: 0 } }));
      await until(() => me().own!.lastSeq === 20);
      expect(Math.hypot(me().move!.x - start.x, me().move!.z - start.z)).toBeGreaterThan(2);
      const health = (await (await fetch(`http://127.0.0.1:${srv.port}/health`)).json()) as { ok: boolean; humans: number; snapshotBytes: number };
      expect(health).toMatchObject({ ok: true, humans: 1 });
      expect(health.snapshotBytes).toBeGreaterThan(100);
      ws.close();
    } finally {
      await srv.close();
    }
  });
});
