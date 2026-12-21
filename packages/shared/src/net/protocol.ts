import { Packr } from "msgpackr";
import type { BotLevel, BotStyle, MapEventKind } from "../constants.js";
import type { MoveState, PlayerInput } from "../sim/movement.js";
import type { GunState } from "../sim/weapons.js";
import type { Phantom } from "../sim/abilities.js";
import type { Core, Match, MapEvent, MatchStats } from "../sim/match.js";
import type { SimEvent, SimPlayer } from "../sim/world.js";

/** Offline modes the worker host can run. */
export type LocalMode = "skirmish" | "range";

/** Messages from a client to the authoritative sim (worker or server). */
export type ClientMsg =
  | { t: "join"; name: string; mode?: LocalMode; bots?: BotLevel; /** playtesting: force the map event, ~25 s in */ event?: MapEventKind }
  | { t: "input"; input: PlayerInput }
  /** Debug hooks for tests: the offline worker always takes them, the server only when started with ECHO_DEV=1. */
  | { t: "dev"; cmd: "die" }
  | { t: "dev"; cmd: "teleport"; x: number; y: number; z: number }
  | { t: "dev"; cmd: "endMatch" }
  | { t: "dev"; cmd: "shield" }
  | { t: "dev"; cmd: "event"; kind: MapEventKind };

/** What every client may know about a player (B7a). */
export interface PlayerSnap {
  id: number;
  name: string;
  squad: number;
  isBot: boolean;
  /** Bot personality (B5b), shown on the death screen. Undefined for humans. */
  style?: BotStyle;
  alive: boolean;
  protected: boolean;
  kills: number;
  deaths: number;
  killedBy: number;
  move: MoveState;
  /** Only in the snapshot sent to this player (B7a): nobody else gets your health, gun, charges or input ack. */
  own?: OwnSnap;
}

/** The private part of a player's snapshot, sent to that player only. */
export interface OwnSnap {
  /** The last input applied: the client drops older pending inputs and replays the rest (reconciliation). */
  lastSeq: number;
  hp: number;
  respawnT: number;
  /** B4b ability HUD state. */
  phantomCharges: number;
  phantomRecharge: number;
  scanCharges: number;
  scanRecharge: number;
  scanT: number;
  /** Seconds E has been held on a core (B6a pickup bar), 0 = not picking up. */
  pickupT: number;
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

/**
 * Snapshot of a player; `own` = the viewer is this player (adds the private part).
 * It references live sim state: serialize it at once (postMessage / encode).
 */
export function snapPlayer(p: SimPlayer, match: Match | null = null, own = false): PlayerSnap {
  const s: PlayerSnap = {
    id: p.id,
    name: p.name,
    squad: p.squad,
    isBot: p.isBot,
    alive: p.alive,
    protected: p.protectT > 0,
    kills: p.kills,
    deaths: p.deaths,
    killedBy: p.killedBy,
    move: p.move,
  };
  if (p.style) s.style = p.style;
  if (own) {
    s.own = {
      lastSeq: p.lastSeq,
      hp: p.hp,
      respawnT: p.respawnT,
      phantomCharges: p.abil.phantomCharges,
      phantomRecharge: p.abil.phantomRecharge,
      scanCharges: p.abil.scanCharges,
      scanRecharge: p.abil.scanRecharge,
      scanT: p.abil.scanT,
      pickupT: match?.pickup.get(p.id)?.t ?? 0,
      gun: p.gun,
    };
  }
  return s;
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
  stats: ({ id: number } & MatchStats)[];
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

/**
 * An input from the network, checked (B7a): the server never trusts a client. Null if it isn't a well-formed input;
 * otherwise a copy with every number finite and in range (sticks -1..1, pitch ±90°, 16 button bits, slot 0/1).
 */
export function sanitizeInput(raw: unknown): PlayerInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const num = (k: string): number | null => (typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : null);
  const seq = num("seq");
  const moveX = num("moveX");
  const moveZ = num("moveZ");
  const yaw = num("yaw");
  const pitch = num("pitch");
  const buttons = num("buttons");
  const slot = num("slot");
  if (seq === null || moveX === null || moveZ === null || yaw === null || pitch === null || buttons === null || slot === null) return null;
  if (!Number.isInteger(seq) || seq < 1 || !Number.isInteger(buttons) || buttons < 0 || buttons > 0xffff) return null;
  const clamp = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
  const TAU = Math.PI * 2;
  return {
    seq,
    moveX: clamp(moveX, 1),
    moveZ: clamp(moveZ, 1),
    yaw: ((yaw % TAU) + TAU) % TAU,
    pitch: clamp(pitch, Math.PI / 2),
    buttons,
    slot: slot === 1 ? 1 : 0,
  };
}

/**
 * Wire codec (B7a, TECH.md: msgpackr behind this one function pair). Record structures are on, and every
 * message carries its own structure definitions, so nothing is shared between messages or across a reconnect.
 * The worker skips it (postMessage clones); the WebSocket path always uses it.
 */
const packr = new Packr({ useRecords: true });

export function encode(msg: ClientMsg | ServerMsg): Uint8Array {
  return packr.pack(msg);
}

export function decodeServer(buf: Uint8Array): ServerMsg {
  return packr.unpack(buf) as ServerMsg;
}

/** Decode a client message. Untrusted input: returns null unless it is an object with a known `t`. */
export function decodeClient(buf: Uint8Array): ClientMsg | null {
  let m: unknown;
  try {
    m = packr.unpack(buf);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  const t = (m as { t?: unknown }).t;
  return t === "join" || t === "input" || t === "dev" ? (m as ClientMsg) : null;
}
