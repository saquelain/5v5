import {
  BOT,
  BTN_ABILITY,
  BTN_COMBAT,
  CALM_FOR_TEAM_SPAWN,
  CHARACTERS,
  botCharacter,
  type CharacterId,
  DUMMY_RESPAWN,
  FRIENDLY_FIRE,
  LAGCOMP,
  MAX_HP,
  MAX_INPUTS_PER_TICK,
  MAX_QUEUED_INPUTS,
  LAND_SPEED,
  MAP_EVENT,
  PLAYER,
  RESPAWN_TIME,
  SPAWN_PROTECT,
  SPECTRE,
  TICK_DT,
  TICK_RATE,
  WEAPONS,
  type BotLevel,
  type BotStyle,
  type MapEventKind,
  type SoundKind,
  type WeaponId,
} from "../constants.js";
import { BoxGrid, type AABB } from "../math/aabb.js";
import { rayAABB } from "../math/ray.js";
import {
  newAbilities,
  scanRadius,
  stepAbilities,
  usePhantomCharge,
  useScanCharge,
  type Abilities,
  type Phantom,
  type RecordedSound,
} from "./abilities.js";
import type { GameMap } from "../map/types.js";
import { hitboxes, trace, type Target } from "./combat.js";
import { PRACTICE_DUMMIES, type DummyDef } from "./dummies.js";
import { newMoveState, sliding, stepMovement, type MoveState, type PlayerInput } from "./movement.js";
import { footstep, newStepTracker, type StepTracker } from "./sound.js";
import { botThink, defaultStyle, newBrain, resetBrain, type BotBrain, type ScanMark } from "./bots/brain.js";
import { navFor, type NavGraph } from "./bots/nav.js";
import { damageAt, newGun, stepGun, type GunState, type Shot } from "./weapons.js";
import { Match, type MatchEvent, type MatchHost } from "./match.js";
import { InterpBuffer } from "../net/interp.js";

/** B6b Alarm Sweep: a running player's position, shown to everyone. */
export type AlarmPing = { e: "alarmPing"; id: number; squad: number; x: number; y: number; z: number };

export interface SimPlayer {
  id: number;
  name: string;
  squad: number;
  isBot: boolean;
  /** Bot personality (B5b); undefined for humans. */
  style?: BotStyle;
  /** B10a: the character picked for the next life (applied on respawn, or now if just spawned). */
  pick?: CharacterId;
  /** B11a: the primary weapon picked on the loadout screen: every spawn gets it (the sidearm is fixed). */
  primary: WeaponId;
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
  /** Phantom + Scan Pulse charges and the 6 s history (B4b). */
  abil: Abilities;
  /** Where this player last stood on the ground: a dropped core lands here (B6a). */
  lastGround: { x: number; y: number; z: number };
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
   * A sound (GDD §4.1), heard once where it happened. `quiet` = a walking/crouching step (4 m).
   * Hearing radius per kind: SOUND in constants.
   */
  | { e: "sound"; kind: SoundKind; owner: number; x: number; y: number; z: number; quiet: boolean; weapon: WeaponId | null }
  | AbilityEvent
  | MatchEvent
  | AlarmPing;

export type SoundEvent = Extract<SimEvent, { e: "sound" }>;

/**
 * B4b events. `ripple`: a bullet passed through a phantom (everyone sees it: the tell).
 * `scan` / `scanMark`: only for the scanning player (`owner`). B7 must send them to that client only.
 */
export type AbilityEvent =
  | { e: "ripple"; shooter: number; phantom: number; x: number; y: number; z: number }
  | { e: "scan"; owner: number; x: number; y: number; z: number }
  | {
      e: "scanMark";
      owner: number;
      kind: "phantom" | "step";
      id: number;
      x: number;
      y: number;
      z: number;
      /** B10a SPECTRE: seconds the mark stays (Wide Scan: SPECTRE.markTime); absent = the scan's 2 s. */
      ttl?: number;
    };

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
  /** Collision: the map's boxes plus its doors (index map.boxes.length + d), doors off until sealed (B6b). */
  readonly grid: BoxGrid;
  /** What bullets and sight lines stop at: the map's boxes plus any sealed doors. */
  solids: readonly AABB[];
  /** Sealed doors (indices into map.doors) and the nav edges they cut (key from * nodes + to). */
  sealed: readonly number[] = [];
  navBlocked: ReadonlySet<number> | null = null;
  /** Bumped whenever doors change, so bots re-plan. */
  navEpoch = 0;
  private staticGrid: BoxGrid | null = null;
  /** Alarm pings since the bots last thought, and ticks to the next ping round. */
  private pings: AlarmPing[] = [];
  private alarmIn = 0;
  /** B12 Vent Purge: whether the vent zone is cut from the nav graph now, and ticks to the next damage step. */
  private ventCut = false;
  private ventIn = 0;
  tick = 0;
  readonly players = new Map<number, SimPlayer>();
  readonly dummies: Dummy[] = [];
  /** Bot brains (B5a), by player id. */
  readonly brains = new Map<number, BotBrain>();
  /** Sounds since the bots last thought: what they hear next tick (real ones and phantom replays). */
  private audible: SoundEvent[] = [];
  /** Scan marks since the bots last thought (each bot reads only its own). */
  private marks: ScanMark[] = [];
  /** Active phantoms (B4b). */
  readonly phantoms: Phantom[] = [];
  private nextPhantomId = 5000;
  /**
   * Where every player and phantom was at the end of each recent tick (B8a lag compensation): the same buffers,
   * and the same interpolation, the clients draw them with, so a shot is judged against what the shooter saw.
   */
  private readonly pastPlayers = new Map<number, InterpBuffer>();
  private readonly pastPhantoms = new Map<number, InterpBuffer>();
  /** Tests only (dev hook `holdBots`): bots stand still and don't shoot, so a browser test can't be shot dead. */
  holdBots = false;
  /** Events since the host last drained them (sent with the next snapshot). */
  events: SimEvent[] = [];
  private nextId = 1;
  /** The BLACKSITE match (B6a), or null for free play (range, tests). */
  readonly match: Match | null;

  constructor(
    readonly map: GameMap,
    opts: { practice?: boolean; match?: boolean; seed?: number; event?: MapEventKind; noEvent?: boolean } = {},
  ) {
    this.grid = new BoxGrid([...map.boxes, ...map.doors.map((d) => d.box)]);
    map.doors.forEach((_, i) => this.grid.setActive(map.boxes.length + i, false));
    this.solids = map.boxes;
    this.match = opts.match ? new Match(map, opts.seed ?? 1, { ...(opts.event ? { event: opts.event } : {}), ...(opts.noEvent ? { noEvent: true } : {}) }) : null;
    if (opts.practice) {
      for (const def of PRACTICE_DUMMIES) {
        this.dummies.push({ id: 1000 + this.dummies.length, kind: "dummy", x: def.x, y: def.y, z: def.z, crouched: !!def.crouched, alive: true, hp: MAX_HP, respawn: 0, def });
      }
    }
  }

  addPlayer(name: string, squad: number, isBot = false, character: CharacterId = "operative", primary: WeaponId = "carbine"): SimPlayer {
    const id = this.nextId++;
    const squadSpawns = this.map.spawns[squad % this.map.spawns.length]!;
    const sp = squadSpawns[(id - 1) % squadSpawns.length]!;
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
      calmT: CALM_FOR_TEAM_SPAWN,
      protectT: SPAWN_PROTECT,
      kills: 0,
      deaths: 0,
      killedBy: 0,
      steps: newStepTracker(),
      abil: newAbilities(character),
      lastGround: { x: sp.x, y: sp.y, z: sp.z },
      lastSeq: 0,
      inputs: [],
    };
    this.players.set(id, p);
    return p;
  }

  /**
   * B10a: pick a character. It takes effect at the next respawn, or at once if the player has just spawned
   * (still spawn-protected), so a pick on the menu or right after entering isn't a life late.
   */
  setCharacter(id: number, c: CharacterId): void {
    const p = this.players.get(id);
    if (!p || p.isBot) return;
    p.pick = c;
    if (p.alive && p.protectT > 0 && p.abil.character !== c) {
      const prev = p.abil.prevButtons;
      p.abil = newAbilities(c);
      p.abil.prevButtons = prev;
    }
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
    p.abil = newAbilities(botCharacter(p.style));
    this.brains.set(p.id, newBrain(level, p.style));
    return p;
  }

  /**
   * B8b: a human left for good and a bot drives their operative from where it is: same id, so the body, its hp,
   * gun, carried core, phantoms and kill credit carry on without a pop. The bot's own line on the board starts at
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

  /** B8b: a human's connection dropped (they may come back): a core they carry falls where they last stood. */
  dropCore(id: number): void {
    const p = this.players.get(id);
    if (p && this.match?.carried(p)) this.match.drop(this, p, p.lastGround);
  }

  /** Nav graph for this map, built on first use and shared by every World on the same map. */
  get nav(): NavGraph {
    // built on the map's own boxes, never with a door sealed (the graph is cached per map)
    return navFor(this.map, (this.staticGrid ??= new BoxGrid(this.map.boxes)));
  }

  /**
   * MatchHost (B6b Lockdown): seal exactly these doors. Collision, bullets and sight lines see them at once;
   * nav edges through them are cut and bots re-plan; anyone standing in a doorway is pushed out of it.
   */
  setDoors(sealed: number[]): void {
    const doors = this.map.doors;
    this.sealed = [...sealed];
    doors.forEach((_, i) => this.grid.setActive(this.map.boxes.length + i, sealed.includes(i)));
    this.solids = sealed.length ? [...this.map.boxes, ...sealed.map((i) => doors[i]!.box)] : this.map.boxes;
    this.navEpoch++;
    if (!sealed.length) {
      this.navBlocked = null;
      return;
    }
    const g = this.nav;
    const n = g.x.length;
    const cut = new Set<number>();
    for (let a = 0; a < n; a++) {
      for (const b of g.edges[a]!) {
        const dx = g.x[b]! - g.x[a]!;
        const dz = g.z[b]! - g.z[a]!;
        const len = Math.hypot(dx, dz);
        if (len < 1e-6) continue;
        for (const i of sealed) {
          const d = doors[i]!.box;
          // grown by the player's radius: an edge that scrapes the doorway can't be walked either
          const grown = { minX: d.minX - PLAYER.radius, maxX: d.maxX + PLAYER.radius, minY: d.minY, maxY: d.maxY, minZ: d.minZ - PLAYER.radius, maxZ: d.maxZ + PLAYER.radius };
          if (rayAABB(g.x[a]!, Math.max(g.y[a]!, g.y[b]!) + 0.5, g.z[a]!, dx / len, 0, dz / len, grown, len)) {
            cut.add(a * n + b);
            break;
          }
        }
      }
    }
    this.navBlocked = cut;
    // nobody gets sealed inside a door: push them out to the nearer side along its thin axis
    for (const p of this.players.values()) {
      const m = p.move;
      for (const i of sealed) {
        const d = doors[i]!.box;
        const r = PLAYER.radius + 0.02;
        if (m.x <= d.minX - r || m.x >= d.maxX + r || m.z <= d.minZ - r || m.z >= d.maxZ + r || m.y >= d.maxY || m.y + PLAYER.heightStand <= d.minY) continue;
        if (d.maxX - d.minX < d.maxZ - d.minZ) m.x = m.x < (d.minX + d.maxX) / 2 ? d.minX - r - 0.01 : d.maxX + r + 0.01;
        else m.z = m.z < (d.minZ + d.maxZ) / 2 ? d.minZ - r - 0.01 : d.maxZ + r + 0.01;
      }
    }
  }

  /**
   * B12 Vent Purge: from the warning on, nav edges INTO the vent zone are cut (bots stop going in, and one inside can
   * still walk out); while it runs, anyone inside takes MAP_EVENT.ventDps, in steps, from nobody.
   */
  private stepVent(): void {
    const m = this.match;
    const on = !!m && !m.over && m.ventOn;
    if (on !== this.ventCut) {
      this.ventCut = on;
      if (!on) this.setDoors([...this.sealed]); // back to just the doors' cuts (none, outside a Lockdown)
      else {
        const g = this.nav;
        const n = g.x.length;
        const inside = (i: number): boolean => m!.inVent(g.x[i]!, g.y[i]! + 0.5, g.z[i]!);
        const cut = new Set<number>(this.navBlocked ?? []);
        for (let a = 0; a < n; a++) {
          if (inside(a)) continue;
          for (const b of g.edges[a]!) if (inside(b)) cut.add(a * n + b);
        }
        this.navBlocked = cut;
        this.navEpoch++;
      }
    }
    if (!m?.eventActive("vent")) {
      this.ventIn = 0;
      return;
    }
    if (this.ventIn-- > 0) return;
    this.ventIn = Math.round(MAP_EVENT.ventEvery * TICK_RATE) - 1;
    for (const p of this.players.values()) {
      if (p.alive && m.inVent(p.move.x, p.move.y + 0.5, p.move.z)) this.damagePlayer(p, MAP_EVENT.ventDps * MAP_EVENT.ventEvery, null, null, false);
    }
  }

  /** Alarm Sweep (B6b): once a second while it runs, everyone moving faster than a walk is pinged to everyone. */
  private stepAlarm(): void {
    if (!this.match?.eventActive("alarm")) {
      this.alarmIn = 0;
      return;
    }
    if (this.alarmIn-- > 0) return;
    this.alarmIn = Math.round(MAP_EVENT.alarmEvery * TICK_RATE) - 1;
    for (const p of this.players.values()) {
      const m = p.move;
      if (!p.alive || !m.onGround || Math.hypot(m.vx, m.vz) <= PLAYER.speedWalk + 0.3) continue;
      const ping: AlarmPing = { e: "alarmPing", id: p.id, squad: p.squad, x: m.x, y: m.y, z: m.z };
      this.events.push(ping);
      this.pings.push(ping);
    }
  }

  removePlayer(id: number): void {
    const p = this.players.get(id);
    if (p && this.match) this.match.drop(this, p, p.lastGround);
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

  /** MatchHost: a core hum where the carrier is (recorded, so the carrier's phantom hums too). */
  hum(p: SimPlayer): void {
    this.sound(p.id, "hum", p.move.x, p.move.y, p.move.z, false, null, p.abil.tickSounds);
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
    this.stepPhantoms();
    if (this.brains.size) {
      const view = {
        map: this.map,
        grid: this.grid,
        solids: this.solids,
        nav: this.nav,
        blocked: this.navBlocked,
        navEpoch: this.navEpoch,
        sight: this.match?.eventActive("power") ? MAP_EVENT.powerSight : BOT.viewDist,
        alarm: !!this.match?.eventActive("alarm"),
        pings: this.pings,
        tick: this.tick,
        bodies: [...this.players.values(), ...this.phantoms],
        sounds: this.audible,
        marks: this.marks,
        squadOf: (id: number) => this.players.get(id)?.squad,
        match: this.match,
      };
      for (const [id, brain] of this.brains) {
        const p = this.players.get(id);
        if (!p?.alive) continue;
        if (this.holdBots) continue; // tests only
        p.inputs.push(botThink(p, brain, view));
        // a bot locked onto an enemy's phantom was taken in by it (Ghost Story, B6c)
        if (this.match && brain.target && brain.lostT === 0) {
          const ph = this.phantoms.find((x) => x.id === brain.target);
          if (ph && ph.squad !== p.squad) this.match.ghost(ph.owner, ph.id, p.id);
        }
      }
    }
    this.audible = [];
    this.marks = [];
    this.pings = [];
    for (const p of this.players.values()) {
      stepAbilities(p.abil, TICK_DT);
      if (!p.alive) {
        // Dead: inputs are used up without effect, so the client's pending list drains.
        for (const input of p.inputs) {
          p.lastSeq = Math.max(p.lastSeq, input.seq);
          p.abil.prevButtons = input.buttons; // Q held while dead must not fire on respawn
        }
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
      let pressed = 0;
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
        pressed |= input.buttons & ~p.abil.prevButtons;
        p.abil.prevButtons = input.buttons;
        // ---- sounds (B4a), also recorded for the phantom (B4b)
        const m = p.move;
        const rec = p.abil.tickSounds;
        const step = footstep(p.steps, { x: bx, z: bz }, m);
        // B10a WRAITH Silent Run: no footsteps or landings at all (and the phantom is silent too)
        const silent = p.abil.silentT > 0;
        if (step && !silent) this.sound(p.id, "step", m.x, m.y, m.z, step === "quiet", null, rec);
        // fall speed before this tick's gravity is a slight underestimate: fine for a threshold
        if (!silent && !wasGround && m.onGround && fallSpeed > LAND_SPEED) this.sound(p.id, "land", m.x, m.y, m.z, false, null, rec);
        if (reloadBefore === 0 && p.gun.reload > 0) this.sound(p.id, "reload", m.x, m.y, m.z, false, null, rec);
        // B16i: a slide starting scrapes (not during Silent Run)
        if (!silent && slideBefore === 0 && sliding(m)) this.sound(p.id, "slide", m.x, m.y, m.z, false, null, rec);
        for (const s of shots) this.sound(p.id, "shot", s.ox, s.oy, s.oz, false, s.weapon, rec, [s.dirs[0]!, s.dirs[1]!, s.dirs[2]!]);
        for (const s of shots) this.resolveShot(p, s, input.view);
        p.lastSeq = input.seq;
        n++;
      }
      // ---- history (one sample per tick), then abilities: Q replays up to and including this tick
      const m = p.move;
      if (m.onGround) Object.assign(p.lastGround, { x: m.x, y: m.y, z: m.z });
      p.abil.history.push({ x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch, crouched: m.crouched, carrying: m.carrying, sliding: sliding(m), sounds: p.abil.tickSounds });
      p.abil.tickSounds = [];
      if (pressed & BTN_ABILITY.PHANTOM) {
        // B10a GHOST: Q while the Long Phantom plays peels it away from your path (free); otherwise Q spends a charge
        const ph = p.abil.peelable ? this.phantoms.find((x) => x.id === p.abil.peelable && !x.peel) : undefined;
        if (ph) this.peelPhantom(ph);
        else if (usePhantomCharge(p.abil)) this.spawnPhantom(p);
      }
      // B10a: F is the character's: a scan (Scan Pulse, Wide Scan) or WRAITH's Silent Run (useScanCharge starts it)
      if (pressed & BTN_ABILITY.SCAN && useScanCharge(p.abil) && scanRadius(p.abil.character) > 0) this.scanPulse(p);
    }
    this.match?.step(this);
    this.stepAlarm();
    this.stepVent();
    this.tick++;
    this.recordPast();
  }

  /** B8a: one sample per player and phantom, at the tick a snapshot taken now carries. */
  private recordPast(): void {
    const keep = (past: Map<number, InterpBuffer>, id: number, m: MoveState | Phantom["move"], alive: boolean): void => {
      let b = past.get(id);
      if (!b) past.set(id, (b = new InterpBuffer()));
      b.push(this.tick, { x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch, crouched: m.crouched, carrying: m.carrying, alive });
    };
    for (const p of this.players.values()) keep(this.pastPlayers, p.id, p.move, p.alive);
    for (const ph of this.phantoms) keep(this.pastPhantoms, ph.id, ph.move, true);
    for (const id of this.pastPhantoms.keys()) if (!this.phantoms.some((ph) => ph.id === id)) this.pastPhantoms.delete(id);
  }

  /** The tick a shot is judged at (B8a): what the shooter saw, at most LAGCOMP.maxRewindMs back; null = now. */
  rewindTick(view: number | undefined): number | null {
    if (view === undefined || !Number.isFinite(view)) return null;
    const oldest = this.tick - (LAGCOMP.maxRewindMs * TICK_RATE) / 1000;
    return Math.min(this.tick, Math.max(oldest, view));
  }

  /** Where `id` was at tick `rt` (B8a), or null if it wasn't there yet (the shooter couldn't have seen it). */
  private pastPose(past: Map<number, InterpBuffer>, id: number, rt: number): ReturnType<InterpBuffer["peek"]> {
    const b = past.get(id);
    return b && rt >= b.first ? b.peek(rt) : null;
  }

  // ---------------------------------------------------------------- B4b Phantom + Scan Pulse

  private spawnPhantom(p: SimPlayer): void {
    const samples = p.abil.history.toArray();
    const first = samples[0]!;
    const id = this.nextPhantomId++;
    p.abil.peelable = CHARACTERS[p.abil.character].q === "longPhantom" ? id : 0;
    this.phantoms.push({
      id,
      owner: p.id,
      squad: p.squad,
      character: p.abil.character,
      samples,
      i: -1, // stepPhantoms moves it to sample 0 at the start of the next tick
      alive: true,
      move: { x: first.x, y: first.y, z: first.z, yaw: first.yaw, pitch: first.pitch, crouched: first.crouched, carrying: first.carrying, sliding: first.sliding },
    });
  }

  /**
   * B10a GHOST: from now on the phantom leaves the recorded path and runs straight on (where it faces), with the
   * movement code and loud steps, for the time its recording had left. Nothing on the wire changes.
   */
  private peelPhantom(ph: Phantom): void {
    const m = ph.move;
    const move = newMoveState(m.x, m.y, m.z, m.yaw);
    move.onGround = true;
    move.carrying = m.carrying;
    ph.peel = { move, steps: newStepTracker(), seq: 0 };
    const owner = this.players.get(ph.owner);
    if (owner) owner.abil.peelable = 0;
  }

  /** Advance every phantom one sample, making the sounds (and tracers) its owner made then. */
  private stepPhantoms(): void {
    let keep = 0;
    for (const ph of this.phantoms) {
      ph.i++;
      if (ph.peel) {
        if (ph.i >= ph.samples.length) continue; // its time is up: gone
        const pm = ph.peel.move;
        const before = { x: pm.x, z: pm.z };
        stepMovement(pm, { seq: ++ph.peel.seq, moveX: 0, moveZ: 1, yaw: pm.yaw, pitch: 0, buttons: 0, slot: 0 }, this.grid, TICK_DT);
        Object.assign(ph.move, { x: pm.x, y: pm.y, z: pm.z, yaw: pm.yaw, pitch: 0, crouched: false, sliding: false });
        const step = footstep(ph.peel.steps, before, pm);
        if (step) this.sound(ph.owner, "step", pm.x, pm.y, pm.z, step === "quiet", null, null, null, true);
        this.phantoms[keep++] = ph;
        continue;
      }
      const s = ph.samples[ph.i];
      if (!s) continue; // played out: gone
      Object.assign(ph.move, { x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch, crouched: s.crouched, carrying: s.carrying, sliding: s.sliding });
      for (const r of s.sounds) {
        this.sound(ph.owner, r.kind, r.x, r.y, r.z, r.quiet, r.weapon, null, null, true);
        if (r.kind === "shot" && r.dir && r.weapon) {
          // a fake tracer: map only, no damage (and it passes through everyone)
          const t = trace(this.solids, [], -1, r.x, r.y, r.z, r.dir[0], r.dir[1], r.dir[2], WEAPONS[r.weapon].range);
          this.events.push({ e: "shot", shooter: ph.owner, weapon: r.weapon, o: [r.x, r.y, r.z], ends: [t.x, t.y, t.z] });
        }
      }
      this.phantoms[keep++] = ph;
    }
    this.phantoms.length = keep;
  }

  /** GDD §4.3: phantoms within 20 m now; real loud footsteps while it lasts (see sound()). */
  private scanPulse(p: SimPlayer): void {
    const { x, y, z } = p.move;
    this.events.push({ e: "scan", owner: p.id, x, y, z });
    const radius = scanRadius(p.abil.character);
    // B10a SPECTRE: Wide Scan's phantom marks stay longer than the scan's 2 s
    const wide = CHARACTERS[p.abil.character].f === "wideScan";
    const near = (ax: number, ay: number, az: number): boolean => Math.hypot(ax - x, ay - y, az - z) <= radius;
    for (const ph of this.phantoms) {
      if (near(ph.move.x, ph.move.y, ph.move.z)) this.mark({ e: "scanMark", owner: p.id, kind: "phantom", id: ph.id, x: ph.move.x, y: ph.move.y, z: ph.move.z, ...(wide ? { ttl: SPECTRE.markTime } : {}) });
    }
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
      if (this.match) {
        this.match.onKill(victim, attacker);
        this.match.drop(this, victim, victim.lastGround);
      }
      if (attacker && attacker !== victim) attacker.kills++;
      this.events.push({ e: "kill", killer: attacker?.id ?? 0, victim: victim.id, weapon, head });
    }
    return dealt;
  }

  /**
   * Emit a sound now, heard once. `rec` records it for the owner's
   * phantom. Phantom sounds look exactly like real ones on the wire (same owner): only Scan Pulse tells.
   */
  private sound(
    owner: number,
    kind: SoundKind,
    x: number,
    y: number,
    z: number,
    quiet: boolean,
    weapon: WeaponId | null,
    rec: RecordedSound[] | null,
    dir: [number, number, number] | null = null,
    fromPhantom = false,
  ): void {
    const ev: SoundEvent = { e: "sound", kind, owner, x, y, z, quiet, weapon };
    this.events.push(ev);
    this.audible.push(ev);
    rec?.push({ kind, x, y, z, quiet, weapon, dir });
    // Scan Pulse: real, audible footsteps of other players near an active scanner get a white outline
    if (kind === "step" && !quiet && !fromPhantom) {
      for (const s of this.players.values()) {
        if (s.id === owner || !s.alive || s.abil.scanT <= 0) continue;
        if (Math.hypot(x - s.move.x, y - s.move.y, z - s.move.z) <= scanRadius(s.abil.character)) this.mark({ e: "scanMark", owner: s.id, kind: "step", id: owner, x, y, z });
      }
    }
  }

  /** A scan mark goes to its owner's screen and, for a bot, into its brain. */
  private mark(m: ScanMark): void {
    this.events.push(m);
    this.marks.push(m);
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
    p.gun = newGun(p.primary);
    p.steps = newStepTracker();
    if (p.pick && p.pick !== p.abil.character) p.abil = newAbilities(p.pick); // B10a: the new pick from this life on
    p.abil.history.clear(); // no phantom of a life you no longer have
    p.abil.tickSounds = [];
    p.hp = MAX_HP;
    p.alive = true;
    p.respawnT = 0;
    p.calmT = 0;
    p.protectT = SPAWN_PROTECT;
    const brain = this.brains.get(p.id);
    if (brain) resetBrain(brain);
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

  /**
   * Authoritative hit resolution, lag-compensated (B8a): with a `view` tick, players and phantoms are where the
   * shooter's screen drew them then (clamped, see rewindTick). Walls, dummies and who is alive NOW still count:
   * a target that has died since can't be hit again, and one that was dead on the shooter's screen can't be hit.
   */
  private resolveShot(p: SimPlayer, s: Shot, view?: number): void {
    const def = WEAPONS[s.weapon];
    const rt = this.rewindTick(view);
    const targets: Target[] = [...this.dummies];
    for (const o of this.players.values()) {
      if (o === p || !o.alive || (!FRIENDLY_FIRE && o.squad === p.squad)) continue; // teammates: bullets pass through
      const was = rt === null ? null : this.pastPose(this.pastPlayers, o.id, rt);
      if (was && !was.alive) continue; // dead (or not yet respawned) on the shooter's screen
      const at = was ?? o.move; // no history yet (just joined): where they are now
      targets.push({ id: o.id, kind: "player", x: at.x, y: at.y, z: at.z, crouched: at.crouched, alive: true });
    }
    const ends: number[] = [];
    const rippled = new Set<Phantom>();
    const dmgByTarget = new Map<Target, { dmg: number; head: boolean; x: number; y: number; z: number }>();
    for (let i = 0; i < s.dirs.length; i += 3) {
      const r = trace(this.solids, targets, p.id, s.ox, s.oy, s.oz, s.dirs[i]!, s.dirs[i + 1]!, s.dirs[i + 2]!, def.range);
      ends.push(r.x, r.y, r.z);
      // phantoms: the bullet passes through with a ripple (GDD §4.2 tell), never damage, never a hit marker
      for (const ph of this.phantoms) {
        if (rippled.has(ph)) continue; // any phantom, your own too: bullets always pass through with a ripple
        const at = rt === null ? ph.move : this.pastPose(this.pastPhantoms, ph.id, rt);
        if (!at) continue; // not on the shooter's screen yet
        const hb = hitboxes(at);
        const dx = s.dirs[i]!;
        const dy = s.dirs[i + 1]!;
        const dz = s.dirs[i + 2]!;
        const h = rayAABB(s.ox, s.oy, s.oz, dx, dy, dz, hb.body, r.t) ?? rayAABB(s.ox, s.oy, s.oz, dx, dy, dz, hb.head, r.t);
        if (!h) continue;
        rippled.add(ph);
        this.events.push({ e: "ripple", shooter: p.id, phantom: ph.id, x: s.ox + dx * h.t, y: s.oy + dy * h.t, z: s.oz + dz * h.t });
        if (ph.squad !== p.squad) this.match?.ghost(ph.owner, ph.id, p.id); // Ghost Story (B6c)
        this.brains.get(p.id)?.fakes.add(ph.id); // a bot that sees the ripple knows
      }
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
