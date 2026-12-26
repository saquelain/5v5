import { Packr, Unpackr } from "msgpackr";
import { cleanPrimary, type BotLevel, type BotStyle, type WeaponId } from "../constants.js";
import type { MapId } from "../map/maps.js";
import type { MoveState, PlayerInput } from "../sim/movement.js";
import type { GunState } from "../sim/weapons.js";
import type { Match, MatchStats } from "../sim/match.js";
import type { SimEvent, SimPlayer } from "../sim/world.js";

/** Offline modes the worker host can run. B9b: "tutorial" = the range's dummies, no bots (R2 rewrites its lessons). */
export type LocalMode = "skirmish" | "range" | "tutorial";

/** Messages from a client to the authoritative sim (worker or server). */
export type ClientMsg =
  | {
      t: "join";
      name: string;
      mode?: LocalMode;
      bots?: BotLevel;
      /** R1: kills to win an offline skirmish (cleaned to one of MATCH.targets); R3 brings it to private rooms. */
      target?: number;
      /** B8b: the token from the last welcome: within 30 s of a drop, the server gives the same seat back. */
      token?: string;
      /** B8c (online): "new" = a private room; a code = that room; absent = quick play. */
      room?: string;
      /** B7c lag simulator (?lag=&jitter=&loss=): the worker always takes it, the server only with ECHO_DEV=1. */
      lag?: { lag: number; jitter: number; loss: number };
      /**
       * B9a: watch the match from the menu without a seat: no operative of yours is in the World (bots can't
       * shoot you while you read the menu) and snapshots come as to a spectator. `enter` takes the seat.
       */
      watch?: boolean;
      /** B11a: the primary weapon (untrusted: cleaned to a loadout primary). */
      primary?: WeaponId;
      /** B14a: the map of an offline skirmish; B14c online: the map of a room this join opens (a private room keeps
       *  it; a new quick-play room starts on it, then rotates). Untrusted: cleaned to a known id. */
      map?: MapId;
    }
  /** B9a: a watcher takes a seat: in place of a [BOT] in their team (a dead one first). */
  | { t: "enter"; primary?: WeaponId }
  /** B11a: pick a primary, the same way (next life, or at once if still spawn-protected). */
  | { t: "loadout"; primary: WeaponId }
  | { t: "input"; input: PlayerInput }
  /** B7c: round-trip time. The authority echoes `t0` (the client's clock) at once in a pong. */
  | { t: "ping"; t0: number }
  /** Debug hooks for tests: the offline worker always takes them, the server only when started with ECHO_DEV=1. */
  | { t: "dev"; cmd: "die" }
  | { t: "dev"; cmd: "teleport"; x: number; y: number; z: number }
  | { t: "dev"; cmd: "endMatch" }
  | { t: "dev"; cmd: "shield" }
  /** Offline test hook (B13b): the nearest enemy dies as if you shot them with the gun in your hands. */
  | { t: "dev"; cmd: "frag"; head: boolean }
  | { t: "dev"; cmd: "holdBots"; on: boolean };

/** Who a player is (B7b slow lane): sent in `roster` only when someone joins, leaves or is replaced. */
export interface RosterEntry {
  id: number;
  name: string;
  isBot: boolean;
  /** Bot personality (B5b), shown on the death screen. Undefined for humans. */
  style?: BotStyle;
}

/** What every client may know about a player each tick (B7a). Names are in the roster (B7b). */
export interface PlayerSnap {
  id: number;
  squad: number;
  alive: boolean;
  protected: boolean;
  kills: number;
  deaths: number;
  killedBy: number;
  /**
   * Only for the viewer and their teammates (B7b). An enemy's position comes in `bodies` instead, under an
   * anonymous key, so a client can't tie a body on the map to a name.
   */
  move?: MoveState;
  /** Only in the snapshot sent to this player (B7a): nobody else gets your health, gun or input ack. */
  own?: OwnSnap;
}

/** The private part of a player's snapshot, sent to that player only. */
export interface OwnSnap {
  /** The last input applied: the client drops older pending inputs and replays the rest (reconciliation). */
  lastSeq: number;
  hp: number;
  respawnT: number;
  gun: GunState;
}

/**
 * An enemy body as the viewer sees it (B7b). `k` is a per-viewer key (>= BODY_KEY_BASE, so it never collides with
 * a player id): it follows the body without naming who it is.
 * Quantized (TECH.md netcode budget): x/y/z in cm (÷ BODY_POS), yaw/pitch in 1/10000 rad (÷ BODY_ANG),
 * yaw in [0, 2π). Use `bodyPose` to read one.
 */
export interface BodySnap {
  k: number;
  squad: number;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouched: boolean;
  /** B16i: mid-slide (the body plays its slide). */
  sliding: boolean;
}

/** Body keys start here: player ids count from 1. */
export const BODY_KEY_BASE = 1 << 20;
export const BODY_POS = 100;
export const BODY_ANG = 10000;

/** A body's pose in metres and radians. */
export function bodyPose(b: BodySnap): { x: number; y: number; z: number; yaw: number; pitch: number; crouched: boolean; sliding: boolean } {
  return { x: b.x / BODY_POS, y: b.y / BODY_POS, z: b.z / BODY_POS, yaw: b.yaw / BODY_ANG, pitch: b.pitch / BODY_ANG, crouched: b.crouched, sliding: b.sliding };
}

/**
 * Snapshot of a player; `own` = the viewer is this player (adds the private part), `pos` = send the position
 * (the viewer or a teammate). It references live sim state: serialize it at once (postMessage / encode).
 */
export function snapPlayer(p: SimPlayer, own = false, pos = true): PlayerSnap {
  const s: PlayerSnap = {
    id: p.id,
    squad: p.squad,
    alive: p.alive,
    protected: p.protectT > 0,
    kills: p.kills,
    deaths: p.deaths,
    killedBy: p.killedBy,
  };
  if (pos || own) s.move = p.move;
  if (own) {
    s.own = {
      lastSeq: p.lastSeq,
      hp: p.hp,
      respawnT: p.respawnT,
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
  | {
      t: "welcome";
      id: number;
      tick: number;
      mapName: string;
      /** B14c: the map's id. A client built on another map reloads into this one (online rooms rotate maps). */
      map?: MapId;
      /** B14c (quick play): the map of this room's next match (rooms rotate every match). */
      nextMap?: MapId;
      /** B8b (online): this seat's reconnect token, new with every welcome. Keep it to get the seat back. */
      token?: string;
      /** B8b: the same operative, same match, after a reconnect (not a new match). */
      resumed?: boolean;
      /** B8c (online): the room's code, and whether it is private (quick play never fills it). */
      room?: string;
      private?: boolean;
      /** B9a: a watcher's welcome: `id` is 0, no seat and no token yet. */
      watching?: boolean;
      /** B9a: the watcher took a seat in the match they were watching (not a new match). */
      entered?: boolean;
    }
  | { t: "pong"; t0: number }
  | {
      t: "snapshot";
      tick: number;
      /** Everyone's name and kind, only when it changed since this viewer's last snapshot (B7b). */
      roster?: RosterEntry[];
      players: PlayerSnap[];
      /** Enemies, anonymous and sorted by key (B7b). */
      bodies: BodySnap[];
      targets: TargetSnap[];
      match: MatchSnap | null;
      events: SimEvent[];
    };

/** R1 team deathmatch state: kills per team (index = team), the target, the clock (overtime counts down too). */
export interface MatchSnap {
  timeLeft: number;
  scores: number[];
  target: number;
  overtime: boolean;
  over: boolean;
  winner: number;
  /** Only when they changed since this viewer's last snapshot (B7b slow lane): keep the last ones. */
  stats?: ({ id: number } & MatchStats)[];
}

export function snapMatch(m: Match): MatchSnap {
  return {
    timeLeft: m.timeLeft,
    scores: [...m.scores],
    target: m.target,
    overtime: m.overtime,
    over: m.over,
    winner: m.winner,
    stats: [...m.stats].map(([id, s]) => ({ id, ...s })),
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
  const view = num("view");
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
    ...(view !== null && view >= 0 ? { view } : {}), // a claim: the World clamps it to its rewind window
  };
}

/**
 * Wire codec (B7a, TECH.md: msgpackr behind these functions). Client → server: stateless `encode`, every message
 * carries its own record structures. Server → client (B7b): a `ServerEncoder` / `ServerDecoder` pair per
 * connection with msgpackr's `sequential` mode: a record structure goes over once, later snapshots only point
 * at it (about half the bytes). The decoder must see every message of its encoder, in order: fine over one
 * WebSocket (TCP); a skipped message must be skipped BEFORE encoding (Room does). New connection = new pair.
 * The worker skips the codec (postMessage clones).
 */
const packr = new Packr({ useRecords: true });

export function encode(msg: ClientMsg | ServerMsg): Uint8Array {
  return packr.pack(msg);
}

export class ServerEncoder {
  private readonly p = new Packr({ useRecords: true, sequential: true });
  encode(msg: ServerMsg): Uint8Array {
    return this.p.pack(msg);
  }
}

export class ServerDecoder {
  private readonly u = new Unpackr({ useRecords: true, sequential: true });
  decode(buf: Uint8Array): ServerMsg {
    return this.u.unpack(buf) as ServerMsg;
  }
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
  if (t === "ping") {
    const t0 = (m as { t0?: unknown }).t0;
    return typeof t0 === "number" && Number.isFinite(t0) ? { t: "ping", t0 } : null; // nothing else rides along
  }
  // B11a: a primary rides along only if sent, and is always cleaned to a loadout primary
  const rawP = (m as { primary?: unknown }).primary;
  const primary = cleanPrimary(rawP);
  const withPrimary = rawP === undefined ? {} : { primary };
  if (t === "enter") return { t: "enter", ...withPrimary }; // B9a: nothing else rides along
  if (t === "loadout") return { t: "loadout", primary }; // B11a
  if (t === "join") return { ...(m as ClientMsg & { t: "join" }), ...withPrimary };
  return t === "input" || t === "dev" ? (m as ClientMsg) : null;
}
