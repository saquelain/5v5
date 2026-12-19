import {
  CALM_FOR_TEAM_SPAWN,
  DUMMY_RESPAWN,
  FRIENDLY_FIRE,
  MAX_HP,
  MAX_INPUTS_PER_TICK,
  RESPAWN_TIME,
  LAND_SPEED,
  SPAWN_PROTECT,
  TICK_DT,
  TICK_RATE,
  WEAPONS,
  type SoundKind,
  type WeaponId,
} from "../constants.js";
import { BoxGrid } from "../math/aabb.js";
import type { GameMap } from "../map/types.js";
import { trace, type Target } from "./combat.js";
import { PRACTICE_DUMMIES, type DummyDef } from "./dummies.js";
import { newMoveState, stepMovement, type MoveState, type PlayerInput } from "./movement.js";
import { echoTick, footstep, newStepTracker, type StepTracker } from "./sound.js";
import { botThink, newBrain, type BotBrain } from "./sparringBot.js";
import { damageAt, newGun, stepGun, type GunState, type Shot } from "./weapons.js";

export interface SimPlayer {
  id: number;
  name: string;
  squad: number;
  isBot: boolean;
  move: MoveState;
  gun: GunState;
  hp: number;
  alive: boolean;
  /** Seconds until respawn (while dead). */
  respawnT: number;
  /** Seconds since this player last dealt or took damage. A teammate can spawn on you once it reaches CALM_FOR_TEAM_SPAWN. */
  calmT: number;
  /** Seconds of spawn protection left (0 = none). Firing ends it. */
  protectT: number;
  kills: number;
  deaths: number;
  /** Who killed this player last (0 = nobody / the world). The death camera looks at them. */
  killedBy: number;
  /** Footstep cadence (B4a). */
  steps: StepTracker;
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
  | {
      e: "hit";
      shooter: number;
      target: number;
      kind: "dummy" | "player";
      dmg: number;
      head: boolean;
      kill: boolean;
      x: number;
      y: number;
      z: number;
      /** Shooter position when firing: the victim's damage direction indicator points here. */
      sx: number;
      sz: number;
    }
  | { e: "kill"; killer: number; victim: number; weapon: WeaponId | null; head: boolean }
  | { e: "spawn"; id: number; x: number; y: number; z: number; onTeammate: boolean }
  /**
   * A sound (GDD §4.1). `echo` = the residual replay of an earlier sound, at the ORIGINAL position.
   * `quiet` = a walking/crouching step (4 m, no residual). Hearing radius per kind: SOUND in constants.
   */
  | { e: "sound"; kind: SoundKind; owner: number; x: number; y: number; z: number; echo: boolean; quiet: boolean; weapon: WeaponId | null };

export type SoundEvent = Extract<SimEvent, { e: "sound" }>;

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
  /** Placeholder sparring-bot brains (B3). B5 replaces them with the real bot AI. */
  readonly brains = new Map<number, BotBrain>();
  /** Residual echoes waiting to replay (GDD §4.1), in emission order. */
  readonly residuals: { at: number; ev: SoundEvent }[] = [];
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
    const p: SimPlayer = {
      id,
      name,
      squad,
      isBot,
      move: newMoveState(sp.x, sp.y, sp.z, sp.yaw ?? 0),
      gun: newGun(),
      hp: MAX_HP,
      alive: true,
      respawnT: 0,
      calmT: CALM_FOR_TEAM_SPAWN,
      protectT: SPAWN_PROTECT,
      kills: 0,
      deaths: 0,
      killedBy: 0,
      steps: newStepTracker(),
      lastSeq: 0,
      inputs: [],
    };
    this.players.set(id, p);
    return p;
  }

  /** A `[BOT]` player driven by the placeholder sparring brain. The name always carries the tag (CLAUDE.md hard rule). */
  addBot(name: string, squad: number): SimPlayer {
    const p = this.addPlayer(`[BOT] ${name}`, squad, true);
    this.brains.set(p.id, newBrain());
    return p;
  }

  removePlayer(id: number): void {
    this.players.delete(id);
    this.brains.delete(id);
  }

  queueInput(id: number, input: PlayerInput): void {
    const p = this.players.get(id);
    if (!p || input.seq <= p.lastSeq) return;
    p.inputs.push(input);
  }

  step(): void {
    this.stepDummies();
    this.replayResiduals();
    for (const [id, brain] of this.brains) {
      const p = this.players.get(id);
      if (p?.alive) p.inputs.push(botThink(p, brain, this.players.values(), this.map, this.tick));
    }
    for (const p of this.players.values()) {
      if (!p.alive) {
        // Dead: inputs are used up without effect, so the client's pending list drains.
        for (const input of p.inputs) p.lastSeq = Math.max(p.lastSeq, input.seq);
        p.inputs.length = 0;
        p.respawnT -= TICK_DT;
        if (p.respawnT <= 1e-9) this.respawn(p);
        continue;
      }
      p.calmT += TICK_DT;
      p.protectT = Math.max(0, p.protectT - TICK_DT);
      // Each input is exactly one step (same as the client's prediction).
      // A capped number per tick stops input flooding; a backlog carries over.
      let n = 0;
      while (p.inputs.length > 0 && n < MAX_INPUTS_PER_TICK) {
        const input = p.inputs.shift()!;
        if (input.seq <= p.lastSeq) continue;
        const bx = p.move.x;
        const bz = p.move.z;
        const wasGround = p.move.onGround;
        const fallSpeed = -p.move.vy;
        const reloadBefore = p.gun.reload;
        const shots = stepPlayer(p.move, p.gun, input, this.grid, p.id);
        if (shots.length > 0) p.protectT = 0;
        // ---- sounds (B4a)
        const m = p.move;
        const step = footstep(p.steps, { x: bx, z: bz }, m);
        if (step) this.sound(p, "step", m.x, m.y, m.z, step === "quiet");
        // fall speed before this tick's gravity is a slight underestimate: fine for a threshold
        if (!wasGround && m.onGround && fallSpeed > LAND_SPEED) this.sound(p, "land", m.x, m.y, m.z, false);
        if (reloadBefore === 0 && p.gun.reload > 0) this.sound(p, "reload", m.x, m.y, m.z, false);
        for (const s of shots) this.sound(p, "shot", s.ox, s.oy, s.oz, false, s.weapon);
        for (const s of shots) this.resolveShot(p, s);
        p.lastSeq = input.seq;
        n++;
      }
    }
    this.tick++;
  }

  /**
   * Damage a player (shots, and later the world). Returns the damage actually dealt:
   * 0 if the victim is dead or spawn-protected.
   */
  damagePlayer(victim: SimPlayer, dmg: number, attacker: SimPlayer | null, weapon: WeaponId | null, head: boolean): number {
    if (!victim.alive || victim.protectT > 0 || dmg <= 0) return 0;
    const dealt = Math.min(dmg, victim.hp);
    victim.hp -= dealt;
    victim.calmT = 0;
    if (attacker) attacker.calmT = 0;
    if (victim.hp <= 0) {
      victim.hp = 0;
      victim.alive = false;
      victim.respawnT = RESPAWN_TIME;
      victim.deaths++;
      victim.killedBy = attacker?.id ?? 0;
      victim.inputs.length = 0;
      if (attacker && attacker !== victim) attacker.kills++;
      this.events.push({ e: "kill", killer: attacker?.id ?? 0, victim: victim.id, weapon, head });
    }
    return dealt;
  }

  /** Emit a real sound now and (unless quiet) queue its residual echo. */
  private sound(p: SimPlayer, kind: SoundKind, x: number, y: number, z: number, quiet: boolean, weapon: WeaponId | null = null): void {
    const ev: SoundEvent = { e: "sound", kind, owner: p.id, x, y, z, echo: false, quiet, weapon };
    this.events.push(ev);
    if (!quiet) this.residuals.push({ at: echoTick(p.id, kind, this.tick), ev: { ...ev, echo: true } });
  }

  /** Residuals due this tick replay once, then are gone (owner moved, dead or left: it doesn't matter). */
  private replayResiduals(): void {
    let keep = 0;
    for (const r of this.residuals) {
      if (r.at <= this.tick) this.events.push(r.ev);
      else this.residuals[keep++] = r;
    }
    this.residuals.length = keep;
  }

  /** GDD §2: at a living teammate who has been out of combat for CALM_FOR_TEAM_SPAWN s, else at the squad spawn. */
  private respawn(p: SimPlayer): void {
    let mate: SimPlayer | null = null;
    for (const o of this.players.values()) {
      if (o !== p && o.squad === p.squad && o.alive && o.calmT >= CALM_FOR_TEAM_SPAWN && o.move.onGround && !o.move.crouched) mate = o;
    }
    let x: number, y: number, z: number, yaw: number;
    if (mate) {
      ({ x, y, z, yaw } = mate.move);
    } else {
      const spawns = this.map.spawns[p.squad % this.map.spawns.length]!;
      const sp = spawns[p.id % spawns.length]!;
      ({ x, y, z } = sp);
      yaw = sp.yaw ?? 0;
    }
    p.move = newMoveState(x, y, z, yaw);
    p.gun = newGun();
    p.steps = newStepTracker();
    p.hp = MAX_HP;
    p.alive = true;
    p.respawnT = 0;
    p.calmT = 0;
    p.protectT = SPAWN_PROTECT;
    const brain = this.brains.get(p.id);
    if (brain) Object.assign(brain, newBrain());
    this.events.push({ e: "spawn", id: p.id, x, y, z, onTeammate: !!mate });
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
    const targets: Target[] = [...this.dummies];
    for (const o of this.players.values()) {
      if (o === p || !o.alive || (!FRIENDLY_FIRE && o.squad === p.squad)) continue; // teammates: bullets pass through
      targets.push({ id: o.id, kind: "player", x: o.move.x, y: o.move.y, z: o.move.z, crouched: o.move.crouched, alive: true });
    }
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
      let dmg = h.dmg;
      let kill = false;
      if (t.kind === "player") {
        const victim = this.players.get(t.id)!;
        dmg = this.damagePlayer(victim, h.dmg, p, s.weapon, h.head);
        if (dmg <= 0) continue; // spawn-protected: no hit marker
        kill = !victim.alive;
      } else {
        const d = t as Dummy;
        d.hp -= dmg;
        kill = d.hp <= 0;
        if (kill) {
          d.alive = false;
          d.respawn = DUMMY_RESPAWN;
        }
      }
      this.events.push({ e: "hit", shooter: p.id, target: t.id, kind: t.kind, dmg, head: h.head, kill, x: h.x, y: h.y, z: h.z, sx: s.ox, sz: s.oz });
    }
  }
}
