import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join as pathJoin } from "node:path";
import { describe, expect, it } from "vitest";
import { MAPS, ROOMS, TICK_DT, type ClientMsg } from "@echo/shared";
import { Lobby, cleanCode } from "../src/lobby.js";
import { MAX_HUMANS } from "../src/room.js";
import { startServer } from "../src/server.js";
import { FakeConn } from "./fake.js";

function lobby(extra: { maxRooms?: number; holdMs?: number; dev?: boolean } = {}) {
  const l = new Lobby({ bots: "easy", dev: extra.dev ?? false, ...extra });
  let now = 0;
  l.pump(now);
  const step = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      now += TICK_DT * 1000 + 0.01;
      l.pump(now);
    }
  };
  const wait = (ms: number): void => step(Math.ceil(ms / (TICK_DT * 1000)) + 1);
  const join = (name: string, extra: Partial<Extract<ClientMsg, { t: "join" }>> = {}): FakeConn => {
    const c = new FakeConn();
    l.connect(c);
    l.message(c, { t: "join", name, ...extra });
    return c;
  };
  const roomOf = (c: FakeConn): string | undefined => c.last("welcome")?.room;
  return { l, step, wait, join, roomOf };
}

describe("rooms and matchmaking (B8c)", () => {
  it("quick play fills one public match up to 6 people (3v3), then opens the next; it picks the fuller match", () => {
    const { l, join, step, wait, roomOf } = lobby({ holdMs: 2000 });
    const first = Array.from({ length: MAX_HUMANS }, (_, i) => join(`p${i}`));
    step(2);
    const code = roomOf(first[0]!)!;
    expect(code).toMatch(/^[A-HJKMNP-Z]{4}$/); // 4 letters, no I / L / O
    expect(first.every((c) => roomOf(c) === code && !c.last("welcome")!.private)).toBe(true);
    const extra = join("p8");
    step(2);
    const code2 = roomOf(extra)!;
    expect(code2).not.toBe(code);
    expect(l.rooms.size).toBe(2);
    expect(l.humans).toBe(MAX_HUMANS + 1);
    // a dropped player's held seat is not free: the next joiner goes to the other room
    l.disconnect(first[0]!);
    step(2);
    expect(roomOf(join("p9"))).toBe(code2);
    // all but one more leave the first room: after the hand-offs it has 1 person and 5 free seats, the newer room
    // 2 people. Quick play fills the fuller match, not the oldest one.
    for (const c of first.slice(1, MAX_HUMANS - 1)) l.disconnect(c);
    wait(2100);
    expect(l.rooms.get(code)!.seatsFree).toBe(MAX_HUMANS - 1);
    expect(roomOf(join("p10"))).toBe(code2);
  });

  it("a private room is found only by its code (any case, spaces ok); quick play never puts strangers in it", () => {
    const { l, join, step, roomOf } = lobby();
    const host = join("host", { room: "new" });
    step(2);
    const w = host.last("welcome")!;
    expect(w.private).toBe(true);
    const code = w.room!;
    const stranger = join("stranger");
    step(2);
    expect(roomOf(stranger)).not.toBe(code);
    const typed = code.toLowerCase().split("").join(" ");
    expect(cleanCode(typed)).toBe(code);
    const friend = join("friend", { room: typed });
    step(2);
    expect(roomOf(friend)).toBe(code);
    expect(friend.last("welcome")!.private).toBe(true);
    const room = l.rooms.get(code)!;
    expect([...room.world!.players.values()].filter((p) => !p.isBot).map((p) => p.name).sort()).toEqual(["friend", "host"]);
    // a code that isn't there, or can't be a code: refused, nothing opened
    const before = l.rooms.size;
    const wrong = join("x", { room: code === "ZZZZ" ? "YYYY" : "ZZZZ" });
    const junk = join("y", { room: "O0O0" });
    expect(wrong.closed?.code).toBe(4004);
    expect(junk.closed?.code).toBe(4004);
    expect(l.rooms.size).toBe(before);
  });

  it("a dropped player's token finds its room again, even after joining with ?room=new", () => {
    const { l, join, step } = lobby();
    const host = join("host", { room: "new" });
    join("other"); // a public room too
    step(2);
    const { room: code, token, id } = host.last("welcome")!;
    l.disconnect(host);
    step(5);
    const back = join("host", { token: token!, room: "new" });
    step(2);
    const w = back.last("welcome")!;
    expect(w).toMatchObject({ room: code, id, resumed: true });
    expect(l.rooms.size).toBe(2);
  });

  it("a page reload whose join beats the old socket's close takes the seat over, not a new room (quick play)", () => {
    const { l, join, step } = lobby();
    const bob = join("bob");
    join("other");
    step(2);
    const { room: code, token, id } = bob.last("welcome")!;
    const back = join("bob", { token: token! }); // the old tab's close has not reached the server yet
    step(2);
    expect(back.last("welcome")).toMatchObject({ room: code, id, resumed: true });
    expect(bob.closed?.code).toBe(4005); // the old connection is let go: it has no seat now
    l.disconnect(bob); // its close arrives late: the seat stays with the new page
    step(5);
    const room = [...l.rooms.values()][0]!;
    expect(l.rooms.size).toBe(1);
    expect(room.humans).toBe(2);
    expect(room.away).toBe(0);
    expect(back.closed).toBeNull();
  });

  it("a still-connected seat's token finds its room first, even with ?room=new (the routing, not just the room)", () => {
    const { l, join, step } = lobby();
    const host = join("host", { room: "new" });
    step(2);
    const { room: code, token, id } = host.last("welcome")!;
    const back = join("host", { token: token!, room: "new" }); // before the old close: must not open a second room
    step(2);
    expect(back.last("welcome")).toMatchObject({ room: code, id, resumed: true });
    expect(l.rooms.size).toBe(1);
  });

  it("the old token stops working once a seat is taken over (one seat, one tab)", () => {
    const { join, step } = lobby();
    const bob = join("bob");
    step(2);
    const { token, id } = bob.last("welcome")!;
    const back = join("bob", { token: token! });
    step(2);
    const again = join("bob", { token: token! }); // the replaced tab retries with what it had
    step(2);
    expect(back.last("welcome")!.id).toBe(id);
    expect(again.last("welcome")!.id).not.toBe(id);
    expect(again.last("welcome")!.resumed).toBeUndefined();
    expect(back.closed).toBeNull();
  });

  it("an empty public room closes at once; an empty private room keeps its code 10 min; held seats keep a room open", () => {
    const { l, join, step, wait } = lobby({ holdMs: 2000 });
    const pub = join("a");
    const priv = join("b", { room: "new" });
    step(2);
    const pubCode = pub.last("welcome")!.room!;
    const privCode = priv.last("welcome")!.room!;
    l.disconnect(pub); // held 2 s: the room stays
    step(2);
    expect(l.rooms.has(pubCode)).toBe(true);
    wait(2100); // the hand-off empties it: closed
    expect(l.rooms.has(pubCode)).toBe(false);
    l.disconnect(priv);
    wait(2100);
    expect(l.rooms.has(privCode)).toBe(true);
    expect(l.rooms.get(privCode)!.world).toBeNull(); // asleep: no sim running
    wait(ROOMS.privateIdleMs - 5000);
    expect(l.rooms.has(privCode)).toBe(true);
    const again = join("b", { room: privCode }); // a friend coming back within the 10 min wakes it
    step(2);
    expect(again.last("welcome")!.room).toBe(privCode);
    l.disconnect(again);
    wait(ROOMS.privateIdleMs + 3000);
    expect(l.rooms.has(privCode)).toBe(false);
    expect(join("b", { room: privCode }).closed?.code).toBe(4004);
  });

  it("at the room limit a new room is refused (4003); a socket that never joins is closed (4002); nothing counts before join", () => {
    const { l, join, step, wait, roomOf } = lobby();
    const hosts = Array.from({ length: ROOMS.max }, (_, i) => join(`h${i}`, { room: "new" }));
    step(1);
    // 20 codes, 80 letters: all different, and none of the look-alikes I, L, O (a 1-in-20000 chance by luck)
    const codes = hosts.map(roomOf);
    expect(new Set(codes).size).toBe(ROOMS.max);
    expect(codes.every((c) => /^[A-HJKMNP-Z]{4}$/.test(c ?? ""))).toBe(true);
    expect(join("c", { room: "new" }).closed?.code).toBe(4003);
    expect(join("d").closed?.code).toBe(4003); // quick play: both rooms are private
    const idle = new FakeConn();
    l.connect(idle);
    l.message(idle, { t: "input", input: { seq: 1, moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0, slot: 0 } });
    expect(idle.got).toHaveLength(0);
    wait(ROOMS.joinWithinMs - 500);
    expect(idle.closed).toBeNull();
    wait(1000);
    expect(idle.closed?.code).toBe(4002);
  });

  it("a finished match isn't offered to quick play; the next joiner gets a fresh room", () => {
    const { l, join, step, roomOf } = lobby({ dev: true });
    const a = join("a");
    step(2);
    const code = roomOf(a)!;
    l.message(a, { t: "dev", cmd: "endMatch" });
    step(3);
    expect(l.rooms.get(code)!.world!.match!.over).toBe(true);
    const b = join("b");
    step(2);
    expect(roomOf(b)).not.toBe(code);
    expect(l.rooms.size).toBe(2);
  });
});

describe("maps online (B14c)", () => {
  const playAgain = (l: Lobby, c: FakeConn, step: (n?: number) => void): void => {
    l.message(c, { t: "dev", cmd: "endMatch" });
    step(3);
    l.message(c, { t: "join", name: "again" }); // Play again
    step(2);
  };

  it("quick play is one queue whatever your map; a new room starts on the opener's map, then rotates every match", () => {
    const { l, join, step, roomOf } = lobby({ dev: true });
    const a = join("a", { map: "deadcity" });
    step(2);
    const code = roomOf(a)!;
    const room = l.rooms.get(code)!;
    expect(a.last("welcome")).toMatchObject({ map: "deadcity", nextMap: "blacksite", mapName: MAPS.deadcity.name });
    expect(room.world!.map).toBe(MAPS.deadcity);
    const b = join("b", { map: "blacksite" }); // built on the other map: still this room (its page reloads)
    step(2);
    expect(roomOf(b)).toBe(code);
    expect(b.last("welcome")!.map).toBe("deadcity");
    expect(l.rooms.size).toBe(1);
    playAgain(l, a, step);
    expect(room.world!.map).toBe(MAPS.blacksite);
    for (const c of [a, b]) expect(c.last("welcome")).toMatchObject({ map: "blacksite", nextMap: "deadcity" });
    playAgain(l, b, step);
    expect(room.world!.map).toBe(MAPS.deadcity);
    expect(a.last("welcome")!.map).toBe("deadcity");
  });

  it("a private room keeps the map it was opened with; a junk map opens the Blacksite", () => {
    const { l, join, step, roomOf } = lobby({ dev: true });
    const host = join("host", { room: "new", map: "deadcity" });
    step(2);
    const room = l.rooms.get(roomOf(host)!)!;
    expect(host.last("welcome")!.map).toBe("deadcity");
    expect(host.last("welcome")!.nextMap).toBeUndefined();
    for (let i = 0; i < 2; i++) {
      playAgain(l, host, step); // checked after each match: with two maps, two rotations end where they began
      expect(room.world!.map).toBe(MAPS.deadcity);
      expect(host.last("welcome")!.map).toBe("deadcity");
    }
    const odd = join("odd", { room: "new", map: "dust" as never });
    step(2);
    expect(odd.last("welcome")!.map).toBe("blacksite");
    expect(l.rooms.get(roomOf(odd)!)!.world!.map).toBe(MAPS.blacksite);
  });
});

describe("serving the client (B8c)", () => {
  it("/ → /?online, files from the build, hashed assets cached for good, nothing outside the folder", async () => {
    const dir = await mkdtemp(pathJoin(tmpdir(), "echo-static-"));
    await mkdir(pathJoin(dir, "dist", "assets"), { recursive: true });
    await writeFile(pathJoin(dir, "dist", "index.html"), "<!doctype html><title>t</title>");
    await writeFile(pathJoin(dir, "dist", "assets", "a-123.js"), "export {}");
    await writeFile(pathJoin(dir, "secret.txt"), "no");
    const srv = await startServer({ port: 0, dev: false, bots: "easy", staticDir: pathJoin(dir, "dist") });
    const base = `http://127.0.0.1:${srv.port}`;
    try {
      const root = await fetch(base + "/", { redirect: "manual" });
      expect(root.status).toBe(302);
      expect(root.headers.get("location")).toBe("/?online");
      const page = await fetch(base + "/?online");
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toContain("text/html");
      expect(page.headers.get("cache-control")).toBe("no-cache");
      const js = await fetch(base + "/assets/a-123.js");
      expect(js.headers.get("content-type")).toContain("text/javascript");
      expect(js.headers.get("cache-control")).toContain("immutable");
      for (const bad of ["/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets/../../secret.txt", "/nope.js"]) expect((await fetch(base + bad)).status).toBe(404);
      const health = (await (await fetch(base + "/health")).json()) as { ok: boolean; rooms: number };
      expect(health).toMatchObject({ ok: true, rooms: 0 });
    } finally {
      await srv.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
