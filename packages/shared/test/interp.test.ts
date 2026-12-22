import { describe, expect, it } from "vitest";
import { DelayLine, INTERP, InterpBuffer, NETSIM, SnapClock, TICK_DT, decodeClient, encode, type ClientMsg, type InterpPose } from "../src/index.js";

const T = TICK_DT * 1000;
const pose = (x: number, extra: Partial<InterpPose> = {}): InterpPose => ({ x, y: 0, z: 0, yaw: 0, pitch: 0, crouched: false, carrying: false, alive: true, ...extra });

describe("SnapClock (B7c)", () => {
  it("steady arrivals: the estimate is the newest tick, and late packets don't pull it back", () => {
    const c = new SnapClock();
    for (let t = 0; t < 60; t++) c.observe(t, 1000 + t * T + 40); // 40 ms latency, no jitter
    expect(c.serverTick(1000 + 59 * T + 40)).toBeCloseTo(59, 1);
    c.observe(60, 1000 + 60 * T + 40 + 70); // one packet 70 ms late
    expect(Math.abs(c.serverTick(1000 + 60 * T + 40) - 60)).toBeLessThan(0.1); // still on the fast path (minus the slow leak)
    expect(Math.abs(c.renderTick(1000 + 60 * T + 40, 100) - (60 - 100 / T))).toBeLessThan(0.1);
  });

  it("jitter doesn't shake the render time: it runs at 0.98–1.05 × real time", () => {
    const c = new SnapClock();
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    let prev = 0;
    let last: { now: number; r: number } | null = null;
    let checked = 0;
    for (let t = 0; t < 300; t++) {
      const now = Math.max(prev, t * T + 50 + rnd() * 60); // 50–110 ms one way, in order (one TCP stream)
      prev = now;
      c.observe(t, now);
      const r = c.renderTick(now, 100);
      if (last && t > 30 && now - last.now > 1) {
        const speed = (r - last.r) / ((now - last.now) / T);
        expect(speed).toBeGreaterThan(1 - INTERP.clockLeak - 1e-9);
        expect(speed).toBeLessThan(1 + INTERP.clockSlew + 1e-9);
        checked++;
      }
      last = { now, r };
    }
    expect(checked).toBeGreaterThan(200);
  });

  it("the first snapshots and a big stall snap the clock; a path that gets slower for good is followed (leak)", () => {
    const c = new SnapClock();
    for (let t = 0; t < 30; t++) c.observe(t, t * T + 20);
    for (let t = 30; t < 300; t++) c.observe(t, t * T + 120); // +100 ms from now on
    const now = 299 * T + 120;
    expect(c.serverTick(now)).toBeCloseTo(299, 0);
    // a path that got 300 ms faster (a stall cleared): snaps
    c.observe(300, 300 * T - 180);
    expect(c.serverTick(300 * T - 180)).toBeCloseTo(300, 1);
    c.reset();
    expect(c.ready).toBe(false);
  });
});

describe("InterpBuffer (B7c)", () => {
  it("interpolates between the two samples around the render tick; old samples are dropped", () => {
    const b = new InterpBuffer();
    for (let t = 10; t < 20; t++) b.push(t, pose(t * 0.2));
    expect(b.at(12.5)!.x).toBeCloseTo(2.5, 6);
    expect(b.at(15.25)!.x).toBeCloseTo(3.05, 6);
    expect(b.size).toBeLessThan(10); // everything before tick 15 is gone
    b.push(14, pose(99)); // older than the newest: ignored
    expect(b.at(15.5)!.x).toBeCloseTo(3.1, 6);
    expect(b.holds).toBe(0);
  });

  it("past the newest sample it holds (no extrapolation) and counts it; before the oldest it gives the oldest", () => {
    const b = new InterpBuffer();
    b.push(5, pose(1));
    b.push(6, pose(2));
    expect(b.at(4)!.x).toBe(1);
    expect(b.at(6)!.x).toBe(2);
    expect(b.holds).toBe(0);
    expect(b.at(9)!.x).toBe(2);
    expect(b.holds).toBe(1);
    expect(new InterpBuffer().at(3)).toBeNull();
  });

  it("a respawn teleport jumps at its tick instead of sliding across the map; dying switches at its tick", () => {
    const b = new InterpBuffer();
    b.push(1, pose(0));
    b.push(2, pose(INTERP.teleport + 5, { alive: false }));
    expect(b.at(1.9)!.x).toBe(0);
    expect(b.at(1.9)!.alive).toBe(true);
    expect(b.at(2)!.x).toBe(INTERP.teleport + 5);
    expect(b.at(2)!.alive).toBe(false);
  });

  it("yaw takes the short way round", () => {
    const b = new InterpBuffer();
    b.push(1, pose(0, { yaw: Math.PI * 2 - 0.1 }));
    b.push(2, pose(0, { yaw: 0.1 }));
    const y = b.at(1.5)!.yaw;
    expect(Math.abs(Math.sin(y))).toBeLessThan(1e-9); // through 0 / 2π, not through π
    expect(Math.cos(y)).toBeCloseTo(1, 9);
  });

  it("keeps at most INTERP.maxSamples", () => {
    const b = new InterpBuffer();
    for (let t = 0; t < 100; t++) b.push(t, pose(t));
    expect(b.size).toBe(INTERP.maxSamples);
    expect(b.first).toBe(100 - INTERP.maxSamples);
    expect(b.newest).toBe(99);
  });
});

describe("DelayLine: the lag simulator (B7c)", () => {
  it("adds the latency ± jitter, never reorders, and repeats exactly with the same seed", () => {
    const run = (seed: number): number[] => {
      const d = new DelayLine(75, 20, 0, seed);
      return Array.from({ length: 300 }, (_, i) => d.schedule(i * T));
    };
    const a = run(3);
    expect(run(3)).toEqual(a);
    expect(run(4)).not.toEqual(a);
    const delays = a.map((at, i) => at - i * T);
    for (let i = 1; i < a.length; i++) expect(a[i]!).toBeGreaterThanOrEqual(a[i - 1]!);
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(55);
    expect(Math.max(...delays)).toBeLessThanOrEqual(95 + 1e-9);
    const mean = delays.reduce((x, y) => x + y, 0) / delays.length;
    expect(mean).toBeGreaterThan(70);
    expect(mean).toBeLessThan(80);
  });

  it("a lost message arrives a retransmit later and holds up the ones behind it (one TCP stream)", () => {
    const d = new DelayLine(50, 0, 10, 9);
    const at = Array.from({ length: 1000 }, (_, i) => d.schedule(i * T));
    const delays = at.map((x, i) => x - i * T);
    const resent = delays.filter((x) => x >= 50 + NETSIM.retransmitMs - 1e-9).length;
    expect(resent).toBeGreaterThan(60);
    expect(resent).toBeLessThan(140); // ~10 %
    const held = delays.filter((x) => x > 50 + 1e-9 && x < 50 + NETSIM.retransmitMs - 1e-9).length;
    expect(held).toBeGreaterThan(0); // messages queued behind a resend arrive late too
    for (let i = 1; i < at.length; i++) expect(at[i]!).toBeGreaterThanOrEqual(at[i - 1]!);
  });
});

describe("ping (B7c)", () => {
  it("decodeClient takes a ping with a finite t0 and nothing else", () => {
    expect(decodeClient(encode({ t: "ping", t0: 1234.5 }))).toEqual({ t: "ping", t0: 1234.5 });
    expect(decodeClient(encode({ t: "ping", t0: 1, evil: "x" } as unknown as ClientMsg))).toEqual({ t: "ping", t0: 1 });
    expect(decodeClient(encode({ t: "ping", t0: "1" } as unknown as ClientMsg))).toBeNull();
    expect(decodeClient(encode({ t: "ping", t0: Infinity } as unknown as ClientMsg))).toBeNull();
    expect(decodeClient(encode({ t: "ping" } as unknown as ClientMsg))).toBeNull();
  });
});

describe("lag simulator settings and queue (B7c)", () => {
  it("cleanLag clamps, and says null when there is nothing to simulate", async () => {
    const { cleanLag } = await import("../src/index.js");
    expect(cleanLag({ lag: 150, jitter: 30, loss: 1 })).toEqual({ lag: 150, jitter: 30, loss: 1 });
    expect(cleanLag({ lag: 1e9, jitter: -5, loss: 99 })).toEqual({ lag: 1000, jitter: 0, loss: 50 });
    expect(cleanLag({ lag: 0, jitter: 0, loss: 0 })).toBeNull();
    expect(cleanLag({ lag: "100" })).toBeNull();
    expect(cleanLag(null)).toBeNull();
  });

  it("LagQueue hands messages out in order, once each, when due", async () => {
    const { LagQueue } = await import("../src/index.js");
    const q = new LagQueue<number>({ lag: 100, jitter: 20, loss: 5 }, 3);
    for (let i = 0; i < 200; i++) q.push(i, i * 10);
    const got: number[] = [];
    for (let t = 0; t < 5000; t += 7) got.push(...q.take(t));
    expect(got).toEqual(Array.from({ length: 200 }, (_, i) => i));
    expect(q.size).toBe(0);
    const q2 = new LagQueue<string>({ lag: 100, jitter: 0, loss: 0 }, 1);
    q2.push("a", 0);
    expect(q2.take(49)).toEqual([]);
    expect(q2.take(50)).toEqual(["a"]);
  });
});
