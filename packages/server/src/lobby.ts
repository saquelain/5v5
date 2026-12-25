// B8c: every room on this server, and which one a player's first `join` goes to (TECH.md "Rooms B8c").
import { randomInt } from "node:crypto";
import { ROOMS, cleanMapId, type BotLevel, type ClientMsg, type MapId } from "@echo/shared";
import { Room, type Conn } from "./room.js";

export interface LobbyOptions {
  bots: BotLevel;
  dev: boolean;
  seed?: () => number;
  holdMs?: number;
  /** The most rooms at once (default ROOMS.max; MAX_ROOMS env on a small host). */
  maxRooms?: number;
}

/** Room codes: 4 letters with no look-alikes (no I, L, O: they pass for 1 and 0). */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";

/** A code as a player typed it: upper case, letters only; null if it can't be a code. */
export function cleanCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const c = raw.toUpperCase().replace(/[^A-Z]/g, "");
  return c.length === ROOMS.codeLength && [...c].every((ch) => CODE_LETTERS.includes(ch)) ? c : null;
}

/**
 * Routes each connection's first `join` (B8c):
 * - a token held by a room → that room (a reconnect always finds its seat, wherever it is);
 * - `room: "new"` → a new private room (quick play never fills it; its code is the invite);
 * - `room: CODE` → that room (4004 if there is none);
 * - nothing → quick play: the public room with a match on and the most players that still has a seat, else a new one.
 * At ROOMS.max rooms a new one is refused (4003). An empty public room closes at once; an empty private one keeps
 * its code for ROOMS.privateIdleMs, so friends can come back to it.
 */
export class Lobby {
  readonly rooms = new Map<string, Room>();
  private readonly of = new Map<Conn, Room>();
  private readonly waiting = new Map<Conn, number>();
  private now = 0;

  constructor(private readonly opts: LobbyOptions) {}

  connect(conn: Conn): void {
    this.waiting.set(conn, this.now);
  }

  disconnect(conn: Conn): void {
    this.waiting.delete(conn);
    const r = this.of.get(conn);
    this.of.delete(conn);
    r?.disconnect(conn);
  }

  message(conn: Conn, msg: ClientMsg): void {
    const r = this.of.get(conn);
    if (r) return r.message(conn, msg);
    if (msg.t !== "join" || !this.waiting.has(conn)) return; // nothing counts before the join
    this.waiting.delete(conn);
    const room = this.route(msg);
    if (typeof room === "number") return conn.close(room, room === 4004 ? "no such room" : "server full");
    this.of.set(conn, room);
    room.connect(conn);
    room.message(conn, msg);
  }

  private route(msg: Extract<ClientMsg, { t: "join" }>): Room | 4003 | 4004 {
    for (const r of this.rooms.values()) if (r.holds(msg.token)) return r;
    const map = cleanMapId(msg.map); // B14c: the map a room this join opens starts on (the joiner's page is built on it)
    if (msg.room === "new") return this.open(true, map) ?? 4003;
    if (msg.room !== undefined) return this.rooms.get(cleanCode(msg.room) ?? "") ?? 4004;
    const open = [...this.rooms.values()].filter((r) => !r.isPrivate && r.playing && r.seatsFree > 0);
    open.sort((a, b) => b.humans + b.away - (a.humans + a.away)); // fill rooms up: matches with people in them
    return open[0] ?? this.open(false, map) ?? 4003; // any map: one queue, the rooms rotate (B14c)
  }

  private open(priv: boolean, map: MapId): Room | null {
    if (this.rooms.size >= (this.opts.maxRooms ?? ROOMS.max)) return null;
    let code = "";
    do code = Array.from({ length: ROOMS.codeLength }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
    while (this.rooms.has(code));
    const { bots, dev, seed, holdMs } = this.opts;
    const room = new Room({ bots, dev, code, private: priv, map, ...(seed ? { seed } : {}), ...(holdMs ? { holdMs } : {}) });
    this.rooms.set(code, room);
    return room;
  }

  /** Run every room's clock, close idle rooms, and drop sockets that never joined. */
  pump(now = performance.now()): void {
    this.now = now;
    for (const [code, r] of this.rooms) {
      r.pump(now);
      if (r.emptySince >= 0 && now - r.emptySince >= (r.isPrivate ? ROOMS.privateIdleMs : 0)) this.rooms.delete(code);
    }
    for (const [conn, since] of this.waiting) {
      if (now - since < ROOMS.joinWithinMs) continue;
      this.waiting.delete(conn);
      conn.close(4002, "no join");
    }
  }

  get humans(): number {
    return [...this.rooms.values()].reduce((n, r) => n + r.humans, 0);
  }

  get away(): number {
    return [...this.rooms.values()].reduce((n, r) => n + r.away, 0);
  }

  get snapshotBytes(): number {
    return Math.max(0, ...[...this.rooms.values()].map((r) => r.lastSnapshotBytes));
  }
}
