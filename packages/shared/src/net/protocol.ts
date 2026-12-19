import type { MoveState, PlayerInput } from "../sim/movement.js";
import type { GunState } from "../sim/weapons.js";
import type { SimEvent } from "../sim/world.js";

/** Messages from a client to the authoritative sim (worker or server). */
export type ClientMsg = { t: "join"; name: string } | { t: "input"; input: PlayerInput };

export interface PlayerSnap {
  id: number;
  name: string;
  squad: number;
  isBot: boolean;
  lastSeq: number;
  hp: number;
  move: MoveState;
  gun: GunState;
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
  | { t: "snapshot"; tick: number; players: PlayerSnap[]; targets: TargetSnap[]; events: SimEvent[] };

// B7 adds a binary codec (msgpackr) here. The worker uses structured clone, so no encoding is needed yet.
