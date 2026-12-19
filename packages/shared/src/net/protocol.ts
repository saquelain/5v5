import type { BotLevel, BotStyle, MapEventKind } from "../constants.js";
import type { MoveState, PlayerInput } from "../sim/movement.js";
import type { GunState } from "../sim/weapons.js";
import type { Phantom } from "../sim/abilities.js";
import type { Core, Match, MapEvent } from "../sim/match.js";
import type { SimEvent, SimPlayer } from "../sim/world.js";

/** Offline modes the worker host can run. */
export type LocalMode = "skirmish" | "range";

/** Messages from a client to the authoritative sim (worker or server). */
export type ClientMsg =
  | { t: "join"; name: string; mode?: LocalMode; bots?: BotLevel; /** playtesting: force the map event, ~25 s in */ event?: MapEventKind }
  | { t: "input"; input: PlayerInput }
  /** Offline worker only (debug hook for tests): kill the local player. The online server ignores it. */
  | { t: "dev"; cmd: "die" }
  | { t: "dev"; cmd: "teleport"; x: number; y: number; z: number }
  | { t: "dev"; cmd: "endMatch" }
  | { t: "dev"; cmd: "shield" }
  | { t: "dev"; cmd: "event"; kind: MapEventKind };

export interface PlayerSnap {
  id: number;
  name: string;
  squad: number;
  isBot: boolean;
  /** Bot personality (B5b), shown on the death screen. Undefined for humans. */
  style?: BotStyle;
  lastSeq: number;
  hp: number;
  alive: boolean;
  respawnT: number;
  protected: boolean;
  kills: number;
  deaths: number;
  killedBy: number;
  /** B4b ability HUD state (only the owner needs it; B7 can drop it for others). */
  phantomCharges: number;
  phantomRecharge: number;
  scanCharges: number;
  scanRecharge: number;
  scanT: number;
  /** Seconds E has been held on a core (B6a pickup bar), 0 = not picking up. */
  pickupT: number;
  move: MoveState;
  gun: GunState;
}

/**
 * A phantom body. `owner`/`squad` are for teammates (who know it's a phantom) and rendering.
 * B7 NOTE: enemy clients must get phantoms and players in ONE anonymous body list, or a hacked
 * client could tell them apart. Offline (one local client) this list is fine.
 */
export interface PhantomSnap {
  id: number;
  owner: number;
  squad: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouched: boolean;
  /** Replays the core on its back if its owner carried one then (a phantom can't really carry). */
  carrying: boolean;
}

export function snapPhantom(ph: Phantom): PhantomSnap {
  return { id: ph.id, owner: ph.owner, squad: ph.squad, ...ph.move };
}

/** Snapshot of a player. It references live sim state: serialize it at once (postMessage / encode). */
export function snapPlayer(p: SimPlayer, match: Match | null = null): PlayerSnap {
  return {
    id: p.id,
    name: p.name,
    squad: p.squad,
    isBot: p.isBot,
    style: p.style,
    lastSeq: p.lastSeq,
    hp: p.hp,
    alive: p.alive,
    respawnT: p.respawnT,
    protected: p.protectT > 0,
    kills: p.kills,
    deaths: p.deaths,
    killedBy: p.killedBy,
    phantomCharges: p.abil.phantomCharges,
    phantomRecharge: p.abil.phantomRecharge,
    scanCharges: p.abil.scanCharges,
    scanRecharge: p.abil.scanRecharge,
    scanT: p.abil.scanT,
    pickupT: match?.pickup.get(p.id)?.t ?? 0,
    move: p.move,
    gun: p.gun,
  };
}

export interface TargetSnap {
  id: number;
  x: number;
  y: number;
  z: number;
  crouched: boolean;
  alive: boolean;
  hp: number;
}

/** Messages from the authoritative sim to a client. */
export type ServerMsg =
  | { t: "welcome"; id: number; tick: number; mapName: string }
  | { t: "snapshot"; tick: number; players: PlayerSnap[]; phantoms: PhantomSnap[]; targets: TargetSnap[]; match: MatchSnap | null; events: SimEvent[] };

/**
 * BLACKSITE match state (B6a). Core positions on the floor are public (HUD markers); a carried core's
 * position is the carrier's. B7 NOTE: send an enemy-carried core's position only when the carrier is visible.
 */
export interface MatchSnap {
  timeLeft: number;
  scores: number[];
  cores: { id: number; state: Core["state"]; x: number; y: number; z: number; carrier: number; upload: number; contested: boolean }[];
  terminal: number;
  /** Where the terminal is about to move (-1 = not announced yet), and seconds until it does. */
  nextTerminal: number;
  terminalT: number;
  over: boolean;
  winner: number;
  stats: { id: number; pickups: number; extractions: number; stopped: number }[];
  /** The map event (B6b). Doors only for a Lockdown. */
  event: MapEvent;
}

export function snapMatch(m: Match): MatchSnap {
  return {
    timeLeft: m.timeLeft,
    scores: [...m.scores],
    cores: m.cores.map((c) => ({ id: c.id, state: c.state, x: c.x, y: c.y, z: c.z, carrier: c.carrier, upload: c.upload, contested: c.contested })),
    terminal: m.terminal,
    nextTerminal: m.nextTerminal,
    terminalT: m.terminalT,
    over: m.over,
    winner: m.winner,
    stats: [...m.stats].map(([id, s]) => ({ id, ...s })),
    event: { ...m.event, doors: [...m.event.doors] },
  };
}

// B7 adds a binary codec (msgpackr) here. The worker uses structured clone, so no encoding is needed yet.
