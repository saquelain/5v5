import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { MAP_EVENT, ServerDecoder, TICK_DT, encode, type ClientMsg, type ServerMsg } from "@echo/shared";
import { MAX_HUMANS, Room, type Conn } from "../src/room.js";
import { startServer } from "../src/server.js";

/** A fake connection that decodes what the room sends. */
class FakeConn implements Conn {
  got: ServerMsg[] = [];
  closed: { code: number; reason: string } | null = null;
  buffered = 0;
  private readonly dec = new ServerDecoder(); // one stream decoder per connection, like the client's
  send(data: Uint8Array): void {
    this.got.push(this.dec.decode(data));
  }
  close(code: number, reason: string): void {
    this.closed = { code, reason };
  }
  last<T extends ServerMsg["t"]>(t: T): Extract<ServerMsg, { t: T }> | undefined {
    return this.got.filter((m) => m.t === t).at(-1) as Extract<ServerMsg, { t: T }> | undefined;
  }
}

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

  it("a leaving human is replaced by a [BOT] in the same squad; the last one leaving puts the room to sleep", () => {
    const { r, join, step } = room();
    const a = join("alice");
    const b = join("bob");
    step();
    const squadB = r.world!.players.get(b.last("welcome")!.id)!.squad;
    r.disconnect(b);
    const inSquad = [...r.world!.players.values()].filter((p) => p.squad === squadB);
    expect(inSquad).toHaveLength(2);
    expect(inSquad.every((p) => p.isBot)).toBe(true);
    expect(r.world!.players.size).toBe(8);
    r.disconnect(a);
    expect(r.world).toBeNull();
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
