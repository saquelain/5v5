import { INTERP, NETSIM, TICK_DT } from "../constants.js";

const TICK_MS = TICK_DT * 1000;

/**
 * Estimates the server's tick from snapshot arrivals (B7c). Each snapshot says "tick T was sent"; the offset
 * T·tick − arrival is largest for the least-delayed packets, so the target keeps the largest offset seen and
 * lets it fall slowly (`INTERP.clockLeak`), which follows a path that got slower for good. Late packets don't
 * pull it down. The offset used moves toward the target at most `clockSlew` faster than real time, so a fast
 * packet doesn't make bodies skip, and jumps only when it is `clockSnapMs` off. Reset it when ticks restart.
 */
export class SnapClock {
  private target = Number.NaN;
  private off = Number.NaN;
  private lastNow = 0;

  observe(tick: number, now: number): void {
    const o = tick * TICK_MS - now;
    if (Number.isNaN(this.target)) {
      this.target = this.off = o;
      this.lastNow = now;
      return;
    }
    const dt = Math.max(0, now - this.lastNow);
    this.lastNow = now;
    this.target = Math.max(o, this.target - INTERP.clockLeak * dt);
    const gap = this.target - this.off;
    if (Math.abs(gap) > INTERP.clockSnapMs) this.off = this.target;
    else if (gap > 0) this.off += Math.min(gap, INTERP.clockSlew * dt);
    else this.off = this.target; // falling: already slow (the leak)
  }

  get ready(): boolean {
    return !Number.isNaN(this.off);
  }

  /** The newest server tick that could have arrived by `now` (fractional). */
  serverTick(now: number): number {
    return (now + this.off) / TICK_MS;
  }

  /** The tick to draw others at: `delayMs` behind the estimate. */
  renderTick(now: number, delayMs: number): number {
    return this.serverTick(now) - delayMs / TICK_MS;
  }

  reset(): void {
    this.target = this.off = Number.NaN;
  }
}

/** A drawn pose. `alive` and `crouched` switch at the sample's tick; nothing else jumps (except a teleport). */
export interface InterpPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouched: boolean;
  carrying: boolean;
  alive: boolean;
  /** B16i: mid-slide (switches at the sample's tick, like `crouched`). */
  sliding?: boolean;
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/**
 * One body's snapshot history (B7c): `at(tick)` interpolates between the two samples around it. Past the
 * newest sample it holds the newest (no extrapolation: a guess that is wrong is worse than a pause) and counts
 * a hold; before the oldest it gives the oldest. Samples > INTERP.teleport m apart aren't slid between.
 */
export class InterpBuffer {
  private readonly s: { tick: number; p: InterpPose }[] = [];
  /** Calls that found no newer sample (the buffer ran dry): for the netcode stats. */
  holds = 0;

  push(tick: number, p: InterpPose): void {
    const last = this.s.at(-1);
    if (last && tick <= last.tick) return; // old or duplicate
    this.s.push({ tick, p });
    if (this.s.length > INTERP.maxSamples) this.s.shift();
  }

  get first(): number {
    return this.s[0]?.tick ?? Infinity;
  }

  get newest(): number {
    return this.s.at(-1)?.tick ?? -Infinity;
  }

  get size(): number {
    return this.s.length;
  }

  /** For drawing (the client): like `peek`, but counts a hold and drops samples it will never need again. */
  at(tick: number): InterpPose | null {
    const s = this.s;
    if (s.length && tick > s.at(-1)!.tick) this.holds++;
    const i = this.bracket(tick);
    if (i > 0) s.splice(0, i); // older than the bracket: never drawn again (the render time only goes forward)
    return this.peek(tick);
  }

  /** The index of the sample at or before `tick` (0 before the first, the last one past the end). */
  private bracket(tick: number): number {
    const s = this.s;
    if (s.length < 2 || tick <= s[0]!.tick) return 0;
    if (tick >= s.at(-1)!.tick) return s.length - 1;
    let i = s.length - 2;
    while (i > 0 && s[i]!.tick > tick) i--;
    return i;
  }

  /**
   * The pose at `tick`, leaving the buffer as it is. The server's lag compensation (B8a) asks this of its own
   * history for the tick a shooter was looking at, so it gets exactly what that client's `at` drew.
   */
  peek(tick: number): InterpPose | null {
    const s = this.s;
    if (!s.length) return null;
    const i = this.bracket(tick);
    if (i === s.length - 1 || tick <= s[0]!.tick) return s[i]!.p;
    const a = s[i]!;
    const b = s[i + 1]!;
    const A = a.p;
    const B = b.p;
    if (Math.hypot(B.x - A.x, B.z - A.z) > INTERP.teleport) return A; // respawn: jump at B's tick, don't slide
    const k = (tick - a.tick) / (b.tick - a.tick);
    return {
      x: A.x + (B.x - A.x) * k,
      y: A.y + (B.y - A.y) * k,
      z: A.z + (B.z - A.z) * k,
      yaw: lerpAngle(A.yaw, B.yaw, k),
      pitch: A.pitch + (B.pitch - A.pitch) * k,
      crouched: A.crouched,
      carrying: A.carrying,
      alive: A.alive,
      ...(A.sliding ? { sliding: true } : {}),
    };
  }
}

/**
 * The lag simulator's schedule for one direction (B7c, `?lag=&jitter=&loss=`): when each message arrives.
 * `latencyMs` one way, ± `jitterMs` uniform, `lossPct` % of messages "lost" and resent after
 * NETSIM.retransmitMs. It models one TCP stream (a WebSocket): arrivals never overtake each other, so a resent
 * message holds up the ones behind it, and the stream codec still sees every message in order.
 * Seeded, so a test run repeats exactly.
 */
export class DelayLine {
  private lastAt = -Infinity;
  private seed: number;

  constructor(
    readonly latencyMs: number,
    readonly jitterMs: number,
    readonly lossPct: number,
    seed = 1,
  ) {
    this.seed = seed >>> 0 || 1;
  }

  /** xorshift32 in [0, 1) */
  private rand(): number {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  /** The arrival time of a message sent at `now`. */
  schedule(now: number): number {
    let at = now + this.latencyMs + (this.rand() * 2 - 1) * this.jitterMs;
    if (this.rand() * 100 < this.lossPct) at += NETSIM.retransmitMs;
    at = Math.max(at, this.lastAt, now);
    this.lastAt = at;
    return at;
  }
}

/** Lag simulator settings (B7c): round trip ms (split evenly), ± jitter ms each way, % loss. */
export interface LagSettings {
  lag: number;
  jitter: number;
  loss: number;
}

/** Clamp what a client asked for; null when there is nothing to simulate. */
export function cleanLag(raw: unknown): LagSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const n = (k: string, max: number): number => (typeof r[k] === "number" && Number.isFinite(r[k]) ? Math.max(0, Math.min(max, r[k] as number)) : 0);
  const s = { lag: n("lag", 1000), jitter: n("jitter", 300), loss: n("loss", 50) };
  return s.lag || s.jitter || s.loss ? s : null;
}

/**
 * One direction of the lag simulator (B7c): messages wait in order until their `DelayLine` time. It runs in the
 * authority (the server room on a dev server, or the offline worker), where timers aren't held up by rendering,
 * so the browser sees simulated lag the way it sees a real network: before its own event loop.
 */
export class LagQueue<T> {
  private readonly q: { at: number; v: T }[] = [];
  private readonly line: DelayLine;

  constructor(s: LagSettings, seed: number) {
    this.line = new DelayLine(s.lag / 2, s.jitter, s.loss, seed);
  }

  push(v: T, now: number): void {
    this.q.push({ at: this.line.schedule(now), v });
  }

  /** Everything due by `now`, in order. */
  take(now: number): T[] {
    let n = 0;
    while (n < this.q.length && this.q[n]!.at <= now) n++;
    return n ? this.q.splice(0, n).map((x) => x.v) : [];
  }

  /** Everything still waiting, in order (a closing stream still delivers what was sent before the close). */
  drain(): T[] {
    return this.q.splice(0).map((x) => x.v);
  }

  get size(): number {
    return this.q.length;
  }
}
