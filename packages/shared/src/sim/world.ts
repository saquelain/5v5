import { DUMMY_RESPAWN, MAX_HP, MAX_INPUTS_PER_TICK, TICK_DT, TICK_RATE, WEAPONS, type WeaponId } from "../constants.js";
import { BoxGrid } from "../math/aabb.js";
import type { GameMap } from "../map/types.js";
import { trace, type Target } from "./combat.js";
import { PRACTICE_DUMMIES, type DummyDef } from "./dummies.js";
import { newMoveState, stepMovement, type MoveState, type PlayerInput } from "./movement.js";
import { damageAt, newGun, stepGun, type GunState, type Shot } from "./weapons.js";

export interface SimPlayer {
  id: number;
  name: string;
  squad: number;
  isBot: boolean;
  move: MoveState;
  gun: GunState;
  hp: number;
  /** Last input seq applied: the client reconciles from here. */
  lastSeq: number;
  inputs: PlayerInput[];
}

export interface Dummy extends Target {
  kind: "dummy";
  hp: number;
  respawn: number;
  def: DummyDef;
}

export type SimEvent =
  | { e: "shot"; shooter: number; weapon: WeaponId; o: [number, number, number]; ends: number[] }
  | { e: "hit"; shooter: number; target: number; kind: "dummy" | "player"; dmg: number; head: boolean; kill: boolean; x: number; y: number; z: number };

/** Movement + weapon step for one player. The client predicts with exactly this. */
export function stepPlayer(move: MoveState, gun: GunState, input: PlayerInput, grid: BoxGrid, playerId: number): Shot[] {
  stepMovement(move, input, grid, TICK_DT);
  return stepGun(gun, move, input, playerId, TICK_DT);
}

/**
 * The one authoritative simulation (TECH.md). Runs in a Web Worker offline and in Node online.
 * No DOM, no Node APIs, no wall-clock time: the host calls step() at TICK_RATE.
 */
export class World {
  readonly grid: BoxGrid;
  tick = 0;
  readonly players = new Map<number, SimPlayer>();
  readonly dummies: Dummy[] = [];
  /** Events since the host last drained them (sent with the next snapshot). */
  events: SimEvent[] = [];
  private nextId = 1;

  constructor(
    readonly map: GameMap,
    opts: { practice?: boolean } = {},
  ) {
    this.grid = new BoxGrid(map.boxes);
    if (opts.practice) {
      for (const def of PRACTICE_DUMMIES) {
        this.dummies.push({ id: 1000 + this.dummies.length, kind: "dummy", x: def.x, y: def.y, z: def.z, crouched: !!def.crouched, alive: true, hp: MAX_HP, respawn: 0, def });
      }
    }
  }

  addPlayer(name: string, squad: number, isBot = false): SimPlayer {
    const id = this.nextId++;
    const squadSpawns = this.map.spawns[squad % this.map.spawns.length]!;
    const sp = squadSpawns[(id - 1) % squadSpawns.length]!;
    const p: SimPlayer = { id, name, squad, isBot, move: newMoveState(sp.x, sp.y, sp.z, sp.yaw ?? 0), gun: newGun(), hp: MAX_HP, lastSeq: 0, inputs: [] };
    this.players.set(id, p);
    return p;
  }

  removePlayer(id: number): void {
    this.players.delete(id);
  }

  queueInput(id: number, input: PlayerInput): void {
    const p = this.players.get(id);
    if (!p || input.seq <= p.lastSeq) return;
    p.inputs.push(input);
  }

  step(): void {
    this.stepDummies();
    for (const p of this.players.values()) {
      // Each input is exactly one step (same as the client's prediction).
      // A capped number per tick stops input flooding; a backlog carries over.
      let n = 0;
      while (p.inputs.length > 0 && n < MAX_INPUTS_PER_TICK) {
        const input = p.inputs.shift()!;
        if (input.seq <= p.lastSeq) continue;
        const shots = stepPlayer(p.move, p.gun, input, this.grid, p.id);
        for (const s of shots) this.resolveShot(p, s);
        p.lastSeq = input.seq;
        n++;
      }
    }
    this.tick++;
  }

  drainEvents(): SimEvent[] {
    const ev = this.events;
    this.events = [];
    return ev;
  }

  private stepDummies(): void {
    const time = this.tick / TICK_RATE;
    for (const d of this.dummies) {
      if (!d.alive) {
        d.respawn -= TICK_DT;
        if (d.respawn <= 0) {
          d.alive = true;
          d.hp = MAX_HP;
        }
      }
      const { def } = d;
      if (def.bx !== undefined && def.bz !== undefined && def.period) {
        const ph = (time % def.period) / def.period;
        const k = ph < 0.5 ? ph * 2 : 2 - ph * 2;
        d.x = def.x + (def.bx - def.x) * k;
        d.z = def.z + (def.bz - def.z) * k;
      }
    }
  }

  /** Authoritative hit resolution. (Lag compensation arrives with networking in B8.) */
  private resolveShot(p: SimPlayer, s: Shot): void {
    const def = WEAPONS[s.weapon];
    const targets: Target[] = this.dummies; // players become targets in B3
    const ends: number[] = [];
    const dmgByTarget = new Map<Target, { dmg: number; head: boolean; x: number; y: number; z: number }>();
    for (let i = 0; i < s.dirs.length; i += 3) {
      const r = trace(this.map.boxes, targets, p.id, s.ox, s.oy, s.oz, s.dirs[i]!, s.dirs[i + 1]!, s.dirs[i + 2]!, def.range);
      ends.push(r.x, r.y, r.z);
      if (r.target) {
        const acc = dmgByTarget.get(r.target) ?? { dmg: 0, head: false, x: r.x, y: r.y, z: r.z };
        acc.dmg += damageAt(def, r.t, r.head);
        acc.head ||= r.head;
        dmgByTarget.set(r.target, acc);
      }
    }
    this.events.push({ e: "shot", shooter: p.id, weapon: s.weapon, o: [s.ox, s.oy, s.oz], ends });
    for (const [t, h] of dmgByTarget) {
      const d = t as Dummy;
      d.hp -= h.dmg;
      const kill = d.hp <= 0;
      if (kill) {
        d.alive = false;
        d.respawn = DUMMY_RESPAWN;
      }
      this.events.push({ e: "hit", shooter: p.id, target: t.id, kind: t.kind, dmg: h.dmg, head: h.head, kill, x: h.x, y: h.y, z: h.z });
    }
  }
}
