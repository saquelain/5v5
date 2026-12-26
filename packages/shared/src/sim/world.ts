import {
  BTN_COMBAT,
  DUMMY_RESPAWN,
  FRIENDLY_FIRE,
  LAGCOMP,
  MAX_HP,
  MAX_INPUTS_PER_TICK,
  MAX_QUEUED_INPUTS,
  LAND_SPEED,
  RESPAWN_TIME,
  SPAWN_PROTECT,
  TICK_DT,
  TICK_RATE,
  WEAPONS,
  type BotLevel,
  type BotStyle,
  type SoundKind,
  type WeaponId,
} from "../constants.js";
import { BoxGrid, type AABB } from "../math/aabb.js";
import type { GameMap, MapPoint } from "../map/types.js";
import { trace, type Target } from "./combat.js";
import { PRACTICE_DUMMIES, type DummyDef } from "./dummies.js";
import { newMoveState, sliding, stepMovement, type MoveState, type PlayerInput } from "./movement.js";
import { footstep, newStepTracker, type StepTracker } from "./sound.js";
import { botThink, defaultStyle, newBrain, resetBrain, type BotBrain } from "./bots/brain.js";
import { navFor, type NavGraph } from "./bots/nav.js";
import { damageAt, newGun, stepGun, type GunState, type Shot } from "./weapons.js";
import { Match, type MatchEvent, type MatchHost } from "./match.js";
import { InterpBuffer } from "../net/interp.js";

export interface SimPlayer {
  id: number;
  name: string;
  squad: number;
  isBot: boolean;
  /** Bot personality (B5b); undefined for humans. */
  style?: BotStyle;
  /** B11a: the primary weapon picked on the loadout screen: every spawn gets it (the sidearm is fixed). */
  primary: WeaponId;
  move: MoveState;
  gun: GunState;
  hp: number;
  alive: boolean;
  /** Seconds until respawn (while dead). */
  respawnT: number;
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
  | { e: "spawn"; id: number; x: number; y: number; z: number }
  /**
   * A sound (GDD §4.1), heard once where it happened. `quiet` = a walking/crouching step (4 m).
   * Hearing radius per kind: SOUND in constants.
   */
  | { e: "sound"; kind: SoundKind; owner: number; x: number; y: number; z: number; quiet: boolean; weapon: WeaponId | null }
  | MatchEvent;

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
export class World implements MatchHost {
  /** Collision (and what bullets and sight lines stop at): the map's boxes. */
  readonly grid: BoxGrid;
  readonly solids: readonly AABB[];
  tick = 0;
  readonly players = new Map<number, SimPlayer>();
  readonly dummies: Dummy[] = [];
  /** Bot brains (B5a), by player id. */
  readonly brains = new Map<number, BotBrain>();
  /** Sounds since the bots last thought: what they hear next tick. */
  private audible: SoundEvent[] = [];
  /**
   * Where every player was at the end of each recent tick (B8a lag compensation): the same buffers, and the same
   * interpolation, the clients draw them with, so a shot is judged against what the shooter saw.
   */
  private readonly pastPlayers = new Map<number, InterpBuffer>();
  /** Tests only (dev hook `holdBots`): bots stand still and don't shoot, so a browser test can't be shot dead. */
  holdBots = false;
  /** Events since the host last drained them (sent with the next snapshot). */
  events: SimEvent[] = [];
  private nextId = 1;
  /** The team deathmatch (R1), or null for free play (range, training, tests). */
  readonly match: Match | null;

  constructor(
    readonly map: GameMap,
    /** `target`: kills to win (cleaned to one of MATCH.targets). */
    opts: { practice?: boolean; match?: boolean; target?: number } = {},
  ) {
    this.grid = new BoxGrid(map.boxes);
    this.solids = map.boxes;
    this.match = opts.match ? new Match(opts.target === undefined ? {} : { target: opts.target }) : null;
    if (opts.practice) {
      for (const def of PRACTICE_DUMMIES) {
        this.dummies.push({ id: 1000 + this.dummies.length, kind: "dummy", x: def.x, y: def.y, z: def.z, crouched: !!def.crouched, alive: true, hp: MAX_HP, respawn: 0, def });
      }
    }
  }

  addPlayer(name: string, squad: number, isBot = false, primary: WeaponId = "carbine"): SimPlayer {
    const id = this.nextId++;
    const sp = this.spawnPoint(squad, id);
    const p: SimPlayer = {
      id,
      name,
      squad,
      isBot,
      move: newMoveState(sp.x, sp.y, sp.z, sp.yaw ?? 0),
      gun: newGun(primary),
      primary,
      hp: MAX_HP,
      alive: true,
      respawnT: 0,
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

  /** B11a: pick a primary: from the next life, or at once while spawn-protected (like `setCharacter`). */
  setPrimary(id: number, w: WeaponId): void {
    const p = this.players.get(id);
    if (!p || p.isBot) return;
    p.primary = w;
    if (p.alive && p.protectT > 0 && p.gun.loadout[0] !== w) {
      const slot = p.gun.slot;
      const prev = p.gun.prevButtons;
      p.gun = newGun(w);
      p.gun.slot = slot;
      p.gun.prevButtons = prev;
    }
  }

  /** A `[BOT]` player driven by the bot brain. The name always carries the tag (CLAUDE.md hard rule). */
  addBot(name: string, squad: number, level: BotLevel = "normal", style?: BotStyle): SimPlayer {
    const p = this.addPlayer(`[BOT] ${name}`, squad, true);
    p.style = style ?? defaultStyle(p.id);
    this.brains.set(p.id, newBrain(level, p.style));
    return p;
  }

  /**
   * B8b: a human left for good and a bot drives their operative from where it is: same id, so the body, its hp,
   * gun and kill credit carry on without a pop. The bot's own line on the board starts at
   * zero (the human's kills aren't passed to a bot). Bots are always tagged [BOT].
   */
  handToBot(id: number, name: string, level: BotLevel = "normal", style?: BotStyle): SimPlayer | null {
    const p = this.players.get(id);
    if (!p || p.isBot) return null;
    p.isBot = true;
    p.name = `[BOT] ${name}`;
    p.style = style ?? defaultStyle(p.id);
    this.brains.set(p.id, newBrain(level, p.style)); // botThink numbers its inputs after the human's last one
    p.inputs.length = 0;
    p.kills = 0;
    p.deaths = 0;
    this.match?.stats.delete(p.id);
    return p;
  }

  /** Nav graph for this map, built on first use and shared by every World on the same map. */
  get nav(): NavGraph {
    return navFor(this.map, this.grid); // cached per map
  }

  removePlayer(id: number): void {
    this.players.delete(id);
    this.brains.delete(id);
    this.pastPlayers.delete(id);
  }

  queueInput(id: number, input: PlayerInput): void {
    const p = this.players.get(id);
    if (!p || input.seq <= p.lastSeq || p.inputs.length >= MAX_QUEUED_INPUTS) return;
    p.inputs.push(input);
  }

  /** MatchHost: report a match event. */
  emit(ev: MatchEvent): void {
    this.events.push(ev);
  }

  step(): void {
    if (this.match?.over) {
      // Match over: everyone is frozen, but inputs are still used up so clients' pending lists drain.
      for (const p of this.players.values()) {
        for (const input of p.inputs) p.lastSeq = Math.max(p.lastSeq, input.seq);
        p.inputs.length = 0;
      }
      this.tick++;
      return;
    }
    this.stepDummies();
    if (this.brains.size) {
      const view = {
        map: this.map,
        grid: this.grid,
        solids: this.solids,
        nav: this.nav,
        tick: this.tick,
        bodies: [...this.players.values()],
        sounds: this.audible,
        squadOf: (id: number) => this.players.get(id)?.squad,
        match: this.match,
      };
      for (const [id, brain] of this.brains) {
        const p = this.players.get(id);
        if (!p?.alive) continue;
        if (this.holdBots) continue; // tests only
        p.inputs.push(botThink(p, brain, view));
      }
    }
    this.audible = [];
    for (const p of this.players.values()) {
      if (!p.alive) {
        // Dead: inputs are used up without effect, so the client's pending list drains.
        for (const input of p.inputs) p.lastSeq = Math.max(p.lastSeq, input.seq);
        p.inputs.length = 0;
        p.respawnT -= TICK_DT;
        if (p.respawnT <= 1e-9) this.respawn(p);
        continue;
      }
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
        const slideBefore = p.move.slide;
        // B11a: T (swap primary, fresh ammo) is the practice range's alone; in a match the loadout screen picks it
        if (this.match) input.buttons &= ~BTN_COMBAT.CYCLE_PRIMARY;
        const shots = stepPlayer(p.move, p.gun, input, this.grid, p.id);
        if (shots.length > 0) p.protectT = 0;
        // ---- sounds (B4a)
        const m = p.move;
        const step = footstep(p.steps, { x: bx, z: bz }, m);
        if (step) this.sound(p.id, "step", m.x, m.y, m.z, step === "quiet", null);
        // fall speed before this tick's gravity is a slight underestimate: fine for a threshold
        if (!wasGround && m.onGround && fallSpeed > LAND_SPEED) this.sound(p.id, "land", m.x, m.y, m.z, false, null);
        if (reloadBefore === 0 && p.gun.reload > 0) this.sound(p.id, "reload", m.x, m.y, m.z, false, null);
        // B16i: a slide starting scrapes
        if (slideBefore === 0 && sliding(m)) this.sound(p.id, "slide", m.x, m.y, m.z, false, null);
        for (const s of shots) this.sound(p.id, "shot", s.ox, s.oy, s.oz, false, s.weapon);
        for (const s of shots) this.resolveShot(p, s, input.view);
        p.lastSeq = input.seq;
        n++;
      }
    }
    this.match?.step(this);
    this.tick++;
    this.recordPast();
  }

  /** B8a: one sample per player, at the tick a snapshot taken now carries. */
  private recordPast(): void {
    for (const p of this.players.values()) {
      let b = this.pastPlayers.get(p.id);
      if (!b) this.pastPlayers.set(p.id, (b = new InterpBuffer()));
      const m: MoveState = p.move;
      b.push(this.tick, { x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch, crouched: m.crouched, alive: p.alive });
    }
  }

  /** The tick a shot is judged at (B8a): what the shooter saw, at most LAGCOMP.maxRewindMs back; null = now. */
  rewindTick(view: number | undefined): number | null {
    if (view === undefined || !Number.isFinite(view)) return null;
    const oldest = this.tick - (LAGCOMP.maxRewindMs * TICK_RATE) / 1000;
    return Math.min(this.tick, Math.max(oldest, view));
  }

  /** Where `id` was at tick `rt` (B8a), or null if it wasn't there yet (the shooter couldn't have seen it). */
  private pastPose(id: number, rt: number): ReturnType<InterpBuffer["peek"]> {
    const b = this.pastPlayers.get(id);
    return b && rt >= b.first ? b.peek(rt) : null;
  }

  /**
   * Damage a player (shots, and later the world). Returns the damage actually dealt:
   * 0 if the victim is dead or spawn-protected.
   */
  damagePlayer(victim: SimPlayer, dmg: number, attacker: SimPlayer | null, weapon: WeaponId | null, head: boolean): number {
    if (!victim.alive || victim.protectT > 0 || dmg <= 0) return 0;
    const dealt = Math.min(dmg, victim.hp);
    victim.hp -= dealt;
    const brain = this.brains.get(victim.id);
    if (brain && attacker && attacker !== victim) {
      // a hit tells a bot where it came from, like the damage arc does for a player
      brain.alertAt = this.tick;
      brain.alertX = attacker.move.x;
      brain.alertY = attacker.move.y;
      brain.alertZ = attacker.move.z;
    }
    if (victim.hp <= 0) {
      victim.hp = 0;
      victim.alive = false;
      victim.respawnT = RESPAWN_TIME;
      victim.deaths++;
      victim.killedBy = attacker?.id ?? 0;
      victim.inputs.length = 0;
      this.match?.onKill(this, victim, attacker, head);
      if (attacker && attacker !== victim) attacker.kills++;
      this.events.push({ e: "kill", killer: attacker?.id ?? 0, victim: victim.id, weapon, head });
    }
    return dealt;
  }

  /** Emit a sound now, heard once (GDD §4.1); bots hear it next tick. */
  private sound(owner: number, kind: SoundKind, x: number, y: number, z: number, quiet: boolean, weapon: WeaponId | null): void {
    const ev: SoundEvent = { e: "sound", kind, owner, x, y, z, quiet, weapon };
    this.events.push(ev);
    this.audible.push(ev);
  }

  /**
   * R1: a team's spawn point. At the start (`id` given, nobody hunted yet) players spread over their side's points
   * by id; on a respawn, the point farthest from the nearest living enemy (ties: the lower index), so you don't
   * come back in someone's sights. Deterministic: no randomness in the sim.
   */
  private spawnPoint(squad: number, id?: number): MapPoint {
    const pts = this.map.spawns[squad % this.map.spawns.length]!;
    if (id !== undefined) return pts[(id - 1) % pts.length]!;
    let best = pts[0]!;
    let bestD = -1;
    for (const sp of pts) {
      let near = Infinity;
      for (const o of this.players.values()) {
        if (o.alive && o.squad !== squad) near = Math.min(near, Math.hypot(o.move.x - sp.x, o.move.z - sp.z));
      }
      if (near > bestD + 1e-6) {
        best = sp;
        bestD = near;
      }
    }
    return best;
  }

  /** R1: at the team's spawn point farthest from the enemy (see spawnPoint). */
  private respawn(p: SimPlayer): void {
    const sp = this.spawnPoint(p.squad);
    const { x, y, z } = sp;
    p.move = newMoveState(x, y, z, sp.yaw ?? 0);
    p.gun = newGun(p.primary);
    p.steps = newStepTracker();
    p.hp = MAX_HP;
    p.alive = true;
    p.respawnT = 0;
    p.protectT = SPAWN_PROTECT;
    const brain = this.brains.get(p.id);
    if (brain) resetBrain(brain);
    this.events.push({ e: "spawn", id: p.id, x, y, z });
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

  /**
   * Authoritative hit resolution, lag-compensated (B8a): with a `view` tick, players are where the
   * shooter's screen drew them then (clamped, see rewindTick). Walls, dummies and who is alive NOW still count:
   * a target that has died since can't be hit again, and one that was dead on the shooter's screen can't be hit.
   */
  private resolveShot(p: SimPlayer, s: Shot, view?: number): void {
    const def = WEAPONS[s.weapon];
    const rt = this.rewindTick(view);
    const targets: Target[] = [...this.dummies];
    for (const o of this.players.values()) {
      if (o === p || !o.alive || (!FRIENDLY_FIRE && o.squad === p.squad)) continue; // teammates: bullets pass through
      const was = rt === null ? null : this.pastPose(o.id, rt);
      if (was && !was.alive) continue; // dead (or not yet respawned) on the shooter's screen
      const at = was ?? o.move; // no history yet (just joined): where they are now
      targets.push({ id: o.id, kind: "player", x: at.x, y: at.y, z: at.z, crouched: at.crouched, alive: true });
    }
    const ends: number[] = [];
    const dmgByTarget = new Map<Target, { dmg: number; head: boolean; x: number; y: number; z: number }>();
    for (let i = 0; i < s.dirs.length; i += 3) {
      const r = trace(this.solids, targets, p.id, s.ox, s.oy, s.oz, s.dirs[i]!, s.dirs[i + 1]!, s.dirs[i + 2]!, def.range);
      ends.push(r.x, r.y, r.z);
      if (r.target) {
        const acc = dmgByTarget.get(r.target) ?? { dmg: 0, head: false, x: r.x, y: r.y, z: r.z };
        acc.dmg += damageAt(def, r.t, r.head, r.leg);
        acc.head ||= r.head;
        dmgByTarget.set(r.target, acc);
      }
    }
    this.events.push({ e: "shot", shooter: p.id, weapon: s.weapon, o: [s.ox, s.oy, s.oz], ends });
    let hitPlayer = false;
    for (const [t, h] of dmgByTarget) {
      let dmg = h.dmg;
      let kill = false;
      if (t.kind === "player") {
        const victim = this.players.get(t.id)!;
        dmg = this.damagePlayer(victim, h.dmg, p, s.weapon, h.head);
        if (dmg <= 0) continue; // spawn-protected: no hit marker
        kill = !victim.alive;
        hitPlayer = true;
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
    this.match?.shot(p.id, hitPlayer); // accuracy for the Sharpshooter award (B6c)
  }
}
