import type { BotLevel, BotStyle } from "../constants.js";
import type { MoveState, PlayerInput } from "../sim/movement.js";
import type { GunState } from "../sim/weapons.js";
import type { Phantom } from "../sim/abilities.js";
import type { SimEvent, SimPlayer } from "../sim/world.js";

/** Offline modes the worker host can run. */
export type LocalMode = "skirmish" | "range";

/** Messages from a client to the authoritative sim (worker or server). */
export type ClientMsg =
  | { t: "join"; name: string; mode?: LocalMode; bots?: BotLevel }
  | { t: "input"; input: PlayerInput }
  /** Offline worker only (debug hook for tests): kill the local player. The online server ignores it. */
  | { t: "dev"; cmd: "die" };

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
}

export function snapPhantom(ph: Phantom): PhantomSnap {
  return { id: ph.id, owner: ph.owner, squad: ph.squad, ...ph.move };
}

/** Snapshot of a player. It references live sim state: serialize it at once (postMessage / encode). */
export function snapPlayer(p: SimPlayer): PlayerSnap {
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
  | { t: "snapshot"; tick: number; players: PlayerSnap[]; phantoms: PhantomSnap[]; targets: TargetSnap[]; events: SimEvent[] };

// B7 adds a binary codec (msgpackr) here. The worker uses structured clone, so no encoding is needed yet.
