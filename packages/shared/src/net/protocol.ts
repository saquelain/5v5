import type { MoveState, PlayerInput } from "../sim/movement.js";

/** Messages from a client to the authoritative sim (worker or server). */
export type ClientMsg = { t: "join"; name: string } | { t: "input"; input: PlayerInput };

export interface PlayerSnap {
  id: number;
  name: string;
  squad: number;
  isBot: boolean;
  lastSeq: number;
  move: MoveState;
}

/** Messages from the authoritative sim to a client. */
export type ServerMsg =
  | { t: "welcome"; id: number; tick: number; mapName: string }
  | { t: "snapshot"; tick: number; players: PlayerSnap[] };

// B7 adds a binary codec (msgpackr) here. The worker uses structured clone, so no encoding is needed yet.
