import { BTN_INTERACT, MATCH, SQUADS, TICK_DT, TICK_RATE } from "../constants.js";
import { hash01 } from "../math/ray.js";
import type { GameMap, MapPoint } from "../map/types.js";
import type { SimPlayer } from "./world.js";

/**
 * BLACKSITE mode (B6a, GDD §3): Data Cores at 2 of 6 sites, hold E to pick one up, carry it (slower, a
 * hum residual every 2 s, dropped on death) to the one active extraction terminal, stand there 4 s
 * (paused while an enemy is within 4 m). 1 point per extraction; first to 5 or most after 7 minutes.
 * Pure sim: no DOM, no wall clock. Randomness comes from hash01(seed, n, k), so a seed replays a match.
 */
export interface Core {
  id: number;
  /** Core-site index it spawned at. */
  site: number;
  state: "site" | "carried" | "dropped";
  x: number;
  y: number;
  z: number;
  /** Player carrying it (0 = nobody). */
  carrier: number;
  /** Seconds of upload done at the terminal (0..MATCH.uploadTime). */
  upload: number;
  /** An enemy is close: the upload is paused. */
  contested: boolean;
  /** Ticks until the next hum residual while carried. */
  humIn: number;
}

export type MatchEvent =
  | { e: "core"; action: "spawn" | "pickup" | "drop" | "extract"; core: number; player: number; squad: number; x: number; y: number; z: number }
  | { e: "terminal"; action: "warn" | "move"; terminal: number }
  | { e: "matchEnd"; winner: number; scores: number[] };

/** Per player, for the results screen (and B6b's awards). */
export interface MatchStats {
  pickups: number;
  extractions: number;
  /** Carriers this player killed. */
  stopped: number;
}

/** What the World does for the match: make the hum, and report what happened. */
export interface MatchHost {
  readonly map: GameMap;
  readonly tick: number;
  readonly players: ReadonlyMap<number, SimPlayer>;
  emit(ev: MatchEvent): void;
  hum(p: SimPlayer): void;
}

export class Match {
  timeLeft: number = MATCH.time;
  readonly scores: number[] = Array.from({ length: SQUADS }, () => 0);
  readonly cores: Core[] = [];
  /** Index into map.terminals of the active terminal; `nextTerminal` is set once the move is announced. */
  terminal: number;
  nextTerminal = -1;
  terminalT: number = MATCH.terminalEvery;
  over = false;
  /** Winning squad, -1 = draw. */
  winner = -1;
  readonly stats = new Map<number, MatchStats>();
  /** Pickup progress per player: which core, how long E has been held on it. */
  readonly pickup = new Map<number, { core: number; t: number }>();
  /** Ticks at which a replacement core appears. */
  private readonly due: number[] = [];
  private nextCoreId = 1;
  private rolls = 0;

  constructor(
    private readonly map: GameMap,
    private readonly seed: number,
  ) {
    this.terminal = this.pick(map.terminals.length);
    for (let i = 0; i < MATCH.cores; i++) this.spawnCore(null);
  }

  /** A deterministic roll in [0, n). */
  private pick(n: number): number {
    return Math.min(n - 1, Math.floor(hash01(this.seed, this.rolls++, 91) * n));
  }

  statsOf(id: number): MatchStats {
    let s = this.stats.get(id);
    if (!s) this.stats.set(id, (s = { pickups: 0, extractions: 0, stopped: 0 }));
    return s;
  }

  get activeTerminal(): MapPoint {
    return this.map.terminals[this.terminal]!;
  }

  /** A core at a random site that doesn't hold one. */
  private spawnCore(host: MatchHost | null): void {
    const taken = new Set(this.cores.filter((c) => c.state === "site").map((c) => c.site));
    const free = this.map.coreSites.map((_, i) => i).filter((i) => !taken.has(i));
    if (free.length === 0) return;
    const site = free[this.pick(free.length)]!;
    const p = this.map.coreSites[site]!;
    const core: Core = { id: this.nextCoreId++, site, state: "site", x: p.x, y: p.y, z: p.z, carrier: 0, upload: 0, contested: false, humIn: 0 };
    this.cores.push(core);
    host?.emit({ e: "core", action: "spawn", core: core.id, player: 0, squad: -1, x: core.x, y: core.y, z: core.z });
  }

  carried(p: SimPlayer): Core | undefined {
    return this.cores.find((c) => c.state === "carried" && c.carrier === p.id);
  }

  /** The carrier died or left: the core falls where they last stood on the ground. */
  drop(host: MatchHost, p: SimPlayer, ground: { x: number; y: number; z: number }): void {
    const c = this.carried(p);
    p.move.carrying = false;
    if (!c) return;
    Object.assign(c, { state: "dropped", carrier: 0, upload: 0, contested: false, x: ground.x, y: ground.y, z: ground.z });
    host.emit({ e: "core", action: "drop", core: c.id, player: p.id, squad: p.squad, x: c.x, y: c.y, z: c.z });
  }

  onKill(victim: SimPlayer, attacker: SimPlayer | null): void {
    if (attacker && attacker.squad !== victim.squad && this.carried(victim)) this.statsOf(attacker.id).stopped++;
  }

  private end(host: MatchHost): void {
    this.over = true;
    const best = Math.max(...this.scores);
    const leaders = this.scores.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
    this.winner = leaders.length === 1 ? leaders[0]! : -1;
    for (const c of this.cores) c.contested = false;
    host.emit({ e: "matchEnd", winner: this.winner, scores: [...this.scores] });
  }

  step(host: MatchHost): void {
    if (this.over) return;
    const dt = TICK_DT;
    const players = [...host.players.values()];

    // ---- clock
    this.timeLeft = Math.max(0, this.timeLeft - dt);

    // ---- terminal rotation, announced 15 s ahead (GDD §3)
    this.terminalT -= dt;
    if (this.nextTerminal < 0 && this.terminalT <= MATCH.terminalWarn) {
      const others = this.map.terminals.map((_, i) => i).filter((i) => i !== this.terminal);
      this.nextTerminal = others[this.pick(others.length)]!;
      host.emit({ e: "terminal", action: "warn", terminal: this.nextTerminal });
    }
    if (this.terminalT <= 0) {
      this.terminal = this.nextTerminal;
      this.nextTerminal = -1;
      this.terminalT = MATCH.terminalEvery;
      for (const c of this.cores) c.upload = 0; // the upload restarts at the new terminal
      host.emit({ e: "terminal", action: "move", terminal: this.terminal });
    }

    // ---- replacement cores
    for (let i = this.due.length - 1; i >= 0; i--) {
      if (this.due[i]! <= host.tick) {
        this.due.splice(i, 1);
        this.spawnCore(host);
      }
    }

    // ---- pickup: hold E within 2 m of a core on the floor for 1.5 s
    for (const p of players) {
      const holding = p.alive && !p.move.carrying && (p.abil.prevButtons & BTN_INTERACT) !== 0;
      let near: Core | null = null;
      if (holding) {
        let best: number = MATCH.pickupRadius;
        for (const c of this.cores) {
          if (c.state === "carried") continue;
          const d = Math.hypot(c.x - p.move.x, c.z - p.move.z);
          if (d <= best && Math.abs(c.y - p.move.y) < 1.5) {
            best = d;
            near = c;
          }
        }
      }
      const prog = this.pickup.get(p.id);
      if (!near) {
        this.pickup.delete(p.id);
        continue;
      }
      const t = prog && prog.core === near.id ? prog.t + dt : dt;
      if (t + 1e-9 >= MATCH.pickupTime) {
        this.pickup.delete(p.id);
        Object.assign(near, { state: "carried", carrier: p.id, upload: 0, contested: false, humIn: 0 });
        p.move.carrying = true;
        this.statsOf(p.id).pickups++;
        host.emit({ e: "core", action: "pickup", core: near.id, player: p.id, squad: p.squad, x: p.move.x, y: p.move.y, z: p.move.z });
        // anyone else working on this core loses it
        for (const [id, pr] of this.pickup) if (pr.core === near.id) this.pickup.delete(id);
      } else this.pickup.set(p.id, { core: near.id, t });
    }

    // ---- carriers: follow, hum, upload at the active terminal
    const term = this.activeTerminal;
    for (const c of [...this.cores]) {
      if (c.state !== "carried") continue;
      const p = host.players.get(c.carrier);
      if (!p || !p.alive) continue; // the World drops it on death/leave
      c.x = p.move.x;
      c.y = p.move.y;
      c.z = p.move.z;
      if (c.humIn-- <= 0) {
        host.hum(p);
        c.humIn = Math.round(MATCH.humEvery * TICK_RATE) - 1;
      }
      const atTerminal = Math.hypot(term.x - p.move.x, term.z - p.move.z) <= MATCH.terminalRadius && Math.abs(term.y - p.move.y) < 1.5;
      if (!atTerminal) {
        c.upload = 0;
        c.contested = false;
        continue;
      }
      c.contested = players.some(
        (o) => o.alive && o.squad !== p.squad && Math.hypot(o.move.x - p.move.x, o.move.z - p.move.z) <= MATCH.contestRadius && Math.abs(o.move.y - p.move.y) < 2.5,
      );
      if (c.contested) continue; // paused, not reset
      c.upload += dt;
      if (c.upload + 1e-9 >= MATCH.uploadTime) {
        this.cores.splice(this.cores.indexOf(c), 1);
        p.move.carrying = false;
        this.scores[p.squad] = (this.scores[p.squad] ?? 0) + 1;
        this.statsOf(p.id).extractions++;
        host.emit({ e: "core", action: "extract", core: c.id, player: p.id, squad: p.squad, x: term.x, y: term.y, z: term.z });
        this.due.push(host.tick + Math.round(MATCH.coreRespawn * TICK_RATE));
        if ((this.scores[p.squad] ?? 0) >= MATCH.scoreToWin) return this.end(host);
      }
    }

    if (this.timeLeft <= 0) this.end(host);
  }
}
