import { randomBytes } from "node:crypto";
import {
  MAPS,
  nextMapId,
  type MapId,
  MAP_EVENT_KINDS,
  RECONNECT,
  SQUADS,
  TICK_DT,
  World,
  cleanCharacter,
  cleanPrimary,
  cleanName,
  fillWithBots,
  handToRosterBot,
  seatHuman,
  sanitizeInput,
  LagQueue,
  ServerEncoder,
  ViewState,
  cleanLag,
  snapshotFor,
  type BotLevel,
  type CharacterId,
  type ClientMsg,
  type MapEventKind,
  type ServerMsg,
  type WeaponId,
} from "@echo/shared";

/** One connected client, as the room sees it. `send` takes an encoded message; `buffered` = bytes not yet sent. */
export interface Conn {
  send(data: Uint8Array): void;
  readonly buffered: number;
  close(code: number, reason: string): void;
}

interface Member {
  conn: Conn;
  name: string;
  squad: number;
  /** Player id in the current World (0 until joined). */
  id: number;
  /** What this member's client already has (B7b): body keys, roster, stats. New with every match. */
  view: ViewState;
  /** This connection's server → client codec (B7b): one per connection, for its whole life. */
  enc: ServerEncoder;
  /** B7c lag simulator (dev servers only): client → server messages and encoded server → client bytes wait here. */
  lagIn?: LagQueue<ClientMsg>;
  lagOut?: LagQueue<Uint8Array>;
  /** B8b: the token this seat can be taken back with (a new one with every welcome). */
  token: string;
  /** B9a: on the menu: gets spectator snapshots, holds no seat (id 0) until it sends `enter`. */
  watching: boolean;
  /** B10a: the character this member plays (kept across matches). */
  character: CharacterId;
  /** B11a: the primary weapon this member spawns with (kept across matches). */
  primary: WeaponId;
}

/** B8b: a seat whose connection dropped, held for RECONNECT.holdMs. Its operative stands idle in the World. */
interface HeldSeat {
  id: number;
  name: string;
  squad: number;
  since: number;
}

export interface RoomOptions {
  /** Bot difficulty when the room starts. */
  bots: BotLevel;
  /** Accept the test hooks (`dev` messages, `?event=`). Never on a public server. */
  dev: boolean;
  /** Seed for the next match (tests); random otherwise. */
  seed?: () => number;
  /** How long a dropped seat is held (B8b; tests shorten it). Default RECONNECT.holdMs. */
  holdMs?: number;
  /** B8c: the room's code (players type it to join) and whether quick play may put strangers in it. */
  code?: string;
  private?: boolean;
  /** B14c: the first match's map (default the Blacksite). A public room moves one map on every match after it. */
  map?: MapId;
}

/** Stop sending snapshots to a client this far behind (bytes queued): it skips ticks instead of lagging further. */
const MAX_BUFFERED = 512 * 1024;
export const MAX_HUMANS = 8;

/**
 * One room (B7a; B14c: on either map, see `mapId`): the same World as the offline worker, 8 players, every empty slot a [BOT].
 * A human who joins takes a bot's place (in the squad with the fewest humans: a dead bot first, never one carrying a
 * core if another will do). One whose connection drops keeps the seat for RECONNECT.holdMs (B8b): the operative
 * stands idle, and a `join` with the seat's token gets it back; after that a [BOT] takes the operative over where
 * it is. After the match, "Play again" from anyone starts the next match for everyone, in the same squads.
 * Several rooms and the matchmaker come in B8c.
 */
export class Room {
  world: World | null = null;
  private readonly members = new Map<Conn, Member>();
  /** B8b: dropped seats by token. */
  private readonly held = new Map<string, HeldSeat>();
  private level: BotLevel;
  private event: MapEventKind | undefined;
  private acc = 0;
  private last = -1;
  /** The time of the last `pump`, in the caller's time base (the lag simulator queues by it). */
  private now = 0;
  /** Encoded bytes of the last snapshot sent per member, for the health check. */
  lastSnapshotBytes = 0;
  /** B8c: when the room last became empty (no connection, no held seat); -1 while someone is in it. */
  emptySince = -1;

  /** B14c: the map of the current (or next) match. */
  mapId: MapId;

  constructor(private readonly opts: RoomOptions) {
    this.level = opts.bots;
    this.mapId = opts.map ?? "blacksite";
  }

  /** B14c: quick play rotates the map every match; a private room keeps the one it was opened with. */
  get nextMap(): MapId {
    return this.isPrivate ? this.mapId : nextMapId(this.mapId);
  }

  get code(): string {
    return this.opts.code ?? "";
  }

  get isPrivate(): boolean {
    return this.opts.private === true;
  }

  /** B8c: seats a new player could take (held seats are taken). */
  get seatsFree(): number {
    return this.world ? MAX_HUMANS - this.humans - this.held.size : MAX_HUMANS;
  }

  /** B8c: whether a match is on that a quick-play joiner can drop into (not the results screen). */
  get playing(): boolean {
    return !!this.world && !this.world.match?.over;
  }

  /** B8c: the seat this token holds is in this room (held, or still connected: see `liveSeat`). */
  holds(token: unknown): boolean {
    return typeof token === "string" && (this.held.has(token) || this.liveSeat(token) !== undefined);
  }

  /** A seated member with this token. A page reload's new join can reach the server before the old socket's close:
   *  the seat is not held yet, but the token is the same seat (2026-12-24). */
  private liveSeat(token: string, not?: Member): Member | undefined {
    if (!token) return undefined;
    for (const x of this.members.values()) if (x !== not && x.id && x.token === token) return x;
    return undefined;
  }

  get connections(): number {
    return this.members.size;
  }

  get humans(): number {
    return [...this.members.values()].filter((m) => m.id).length;
  }

  /** B9a: connections watching from the menu (no seat). They keep the match running. */
  get watchers(): number {
    return [...this.members.values()].filter((m) => m.watching).length;
  }

  /** Seats held for a dropped player (B8b). */
  get away(): number {
    return this.held.size;
  }

  connect(conn: Conn): void {
    // a connection that hasn't joined yet takes no seat (a returning player must always get theirs back), but
    // this many waiting sockets is no player
    if (this.members.size >= MAX_HUMANS * 2) {
      conn.close(4001, "room full");
      return;
    }
    this.members.set(conn, { conn, name: "", squad: -1, id: 0, view: new ViewState(), enc: new ServerEncoder(), token: "", watching: false, character: "operative", primary: "carbine" });
  }

  disconnect(conn: Conn): void {
    const m = this.members.get(conn);
    // lag simulator: what the client sent before the close is still on the wire, and a WebSocket (TCP) delivers it
    // before the close. Dropping it lost the smoke's devShield sent just before devDrop, so bots killed Bob.
    if (m?.lagIn) for (const msg of m.lagIn.drain()) this.handle(m, msg);
    this.members.delete(conn);
    if (!m?.id || !this.world) return;
    // hold the seat (B8b): the operative stays, idle; a core it carries falls now, so an idle carrier can't stall
    this.world.dropCore(m.id);
    this.held.set(m.token, { id: m.id, name: m.name, squad: m.squad, since: this.now });
  }

  /** B8b: seats held too long go to bots; nobody connected and nothing held = the room sleeps. */
  private expire(now: number): void {
    const w = this.world;
    if (!w) return;
    for (const [token, h] of this.held) {
      if (now - h.since < (this.opts.holdMs ?? RECONNECT.holdMs)) continue;
      this.held.delete(token);
      handToRosterBot(w, h.id, this.level);
    }
    if (this.humans === 0 && this.held.size === 0) {
      if (this.watchers === 0) this.world = null; // the next join starts a fresh match
      else if (w.match?.over) this.start(); // B9a: nobody seated to press Play again: the watchers get a new match
    }
  }

  message(conn: Conn, msg: ClientMsg): void {
    const m = this.members.get(conn);
    if (!m) return;
    if (m.lagIn) {
      m.lagIn.push(msg, this.now); // arrives later, in order (pump)
      return;
    }
    this.handle(m, msg);
  }

  private handle(m: Member, msg: ClientMsg): void {
    if (msg.t === "ping") {
      this.sendTo(m, { t: "pong", t0: msg.t0 }); // through the same stream, in order (B7c)
      return;
    }
    if (msg.t === "join") {
      if (!m.id) {
        const lag = this.opts.dev ? cleanLag(msg.lag) : null; // a test tool: never on a public server
        if (lag && !m.lagIn) {
          // before the seat is chosen: a resumed seat is as lagged as a new one (its welcome too)
          m.lagIn = new LagQueue<ClientMsg>(lag, 11);
          m.lagOut = new LagQueue<Uint8Array>(lag, 23);
        }
        if (typeof msg.token === "string" && this.world) this.takeOver(msg.token, m);
        const seat = typeof msg.token === "string" && this.world ? this.held.get(msg.token) : undefined;
        if (seat && msg.token) {
          this.held.delete(msg.token);
          if (this.resume(m, seat)) return; // else: a new seat, below
        }
        if (this.world && this.humans + this.held.size >= MAX_HUMANS) {
          m.conn.close(4001, "room full");
          return;
        }
        m.name = cleanName(msg.name);
        m.watching = msg.watch === true;
        m.character = cleanCharacter(msg.character);
        m.primary = cleanPrimary(msg.primary);
        if (!this.world) {
          // the first human sets the room up (difficulty; a forced event only on a dev server)
          this.level = (["easy", "normal", "hard"] as const).find((l) => l === msg.bots) ?? this.opts.bots;
          this.event = this.opts.dev ? MAP_EVENT_KINDS.find((k) => k === msg.event) : undefined;
          this.start(); // seats m, or welcomes it as a watcher
        } else if (m.watching) {
          this.watchWelcome(m);
        } else {
          this.place(m);
        }
      } else if (this.world?.match?.over) {
        this.start(); // Play again: a new match for everyone, same squads
      }
      return;
    }
    if (msg.t === "enter") {
      if (!m.watching || !this.world) return;
      if (this.humans + this.held.size >= MAX_HUMANS) {
        m.conn.close(4001, "room full"); // filled up while they read the menu
        return;
      }
      m.watching = false;
      if (msg.character) m.character = cleanCharacter(msg.character);
      if (msg.primary) m.primary = cleanPrimary(msg.primary);
      this.place(m, undefined, true);
      return;
    }
    if (msg.t === "loadout") {
      m.primary = cleanPrimary(msg.primary);
      if (m.id && this.world) this.world.setPrimary(m.id, m.primary);
      return;
    }
    if (msg.t === "char") {
      m.character = cleanCharacter(msg.character);
      if (m.id && this.world) this.world.setCharacter(m.id, m.character);
      return;
    }
    if (msg.t === "dev" && this.opts.dev && this.world) this.dev(m.id, msg);
    if (!m.id || !this.world) return;
    if (msg.t === "input") {
      const input = sanitizeInput(msg.input);
      if (input) this.world.queueInput(m.id, input);
      return;
    }
  }

  /** The seat's old connection is still open (its close is late, or the tab was duplicated): let it go as if it had
   *  dropped, so the join below resumes the seat. 4005 tells that tab not to reconnect; its token is spent. */
  private takeOver(token: string, m: Member): void {
    const old = this.liveSeat(token, m);
    if (!old) return;
    this.disconnect(old.conn);
    old.conn.close(4005, "this seat was opened in another tab");
  }

  /** B8b: a returning player takes their seat back: same operative, a fresh view and codec state, a new token. */
  private resume(m: Member, seat: HeldSeat): boolean {
    const w = this.world!;
    const p = w.players.get(seat.id);
    if (!p || p.isBot) return false;
    m.id = seat.id;
    m.name = seat.name;
    m.squad = seat.squad;
    m.view = new ViewState();
    // the new client numbers its inputs from 1 again
    p.lastSeq = 0;
    p.inputs.length = 0;
    this.welcome(m, true);
    return true;
  }

  private welcome(m: Member, resumed: boolean, entered = false): void {
    const w = this.world!;
    m.token = randomBytes(16).toString("hex");
    this.sendTo(m, {
      t: "welcome",
      id: m.id,
      tick: w.tick,
      mapName: w.map.name,
      map: this.mapId,
      ...(this.isPrivate ? {} : { nextMap: this.nextMap }),
      token: m.token,
      ...(this.code ? { room: this.code } : {}),
      ...(this.isPrivate ? { private: true } : {}),
      ...(resumed ? { resumed } : {}),
      ...(entered ? { entered } : {}),
    });
  }

  /** B9a: a watcher's welcome (every new match sends one): no seat, so no token; a fresh view of the match. */
  private watchWelcome(m: Member): void {
    const w = this.world!;
    m.view = new ViewState();
    this.sendTo(m, {
      t: "welcome",
      id: 0,
      tick: w.tick,
      mapName: w.map.name,
      map: this.mapId,
      ...(this.isPrivate ? {} : { nextMap: this.nextMap }),
      watching: true,
      ...(this.code ? { room: this.code } : {}),
      ...(this.isPrivate ? { private: true } : {}),
    });
  }

  /** A new match: humans keep their squads, bots fill the rest. */
  private start(): void {
    this.held.clear(); // a dropped player comes back to the new match as a new seat
    if (this.world?.match?.over) this.mapId = this.nextMap; // B14c: the match after a finished one (Play again)
    const seed = this.opts.seed ? this.opts.seed() : Math.floor(Math.random() * 1e9);
    this.world = new World(MAPS[this.mapId], { match: true, seed, ...(this.event ? { event: this.event } : {}) });
    const joined = [...this.members.values()].filter((x) => x.name && !x.watching);
    for (const x of joined) x.id = 0;
    for (const x of joined) this.place(x, x.squad >= 0 ? x.squad : undefined);
    fillWithBots(this.world, this.level);
    for (const x of this.members.values()) if (x.watching) this.watchWelcome(x);
    this.acc = 0;
    this.last = -1; // the clock starts at the next pump, in the caller's time base
  }

  /** Put a human in: their old squad, or the one with the fewest humans; a bot there makes room. */
  private place(m: Member, squad?: number, entered = false): void {
    const w = this.world!;
    const humansIn = (s: number): number =>
      [...this.members.values()].filter((x) => x.id && x.squad === s).length + [...this.held.values()].filter((h) => h.squad === s).length;
    let sq = squad ?? 0;
    if (squad === undefined) for (let s = 1; s < SQUADS; s++) if (humansIn(s) < humansIn(sq)) sq = s;
    const p = seatHuman(w, m.name, sq, m.character, m.primary); // B8b: a dead bot's place first, never a carrier's if another will do
    m.id = p.id;
    m.view = new ViewState();
    m.squad = sq;
    this.welcome(m, false, entered);
  }

  private dev(id: number, msg: Extract<ClientMsg, { t: "dev" }>): void {
    const w = this.world!;
    // match-wide hooks work for a watcher too (B9a: tests hold the bots before entering)
    if (msg.cmd === "holdBots") w.holdBots = msg.on === true;
    else if (msg.cmd === "event") w.match?.forceEvent(msg.kind, 1);
    else if (msg.cmd === "endMatch" && w.match) w.match.timeLeft = 0;
    const p = w.players.get(id);
    if (!p) return;
    if (msg.cmd === "die") {
      p.protectT = 0;
      w.damagePlayer(p, 9999, null, null, false);
    } else if (msg.cmd === "teleport") Object.assign(p.move, { x: msg.x, y: msg.y, z: msg.z, vx: 0, vy: 0, vz: 0 });
    else if (msg.cmd === "shield") p.protectT = 600;
  }

  private sendTo(m: Member, msg: ServerMsg): number {
    if (m.conn.buffered > MAX_BUFFERED) return 0; // skipped before encoding: the stream codec never misses one
    const data = m.enc.encode(msg);
    if (m.lagOut) m.lagOut.push(data, this.now);
    else m.conn.send(data);
    return data.byteLength;
  }

  /** Advance the fixed 30 Hz clock (call often; it steps 0..n ticks) and send each human their own snapshot. */
  pump(now = performance.now()): void {
    this.now = now;
    for (const m of this.members.values()) if (m.lagIn) for (const msg of m.lagIn.take(now)) this.handle(m, msg);
    this.expire(now);
    this.step(now);
    for (const m of this.members.values()) if (m.lagOut) for (const data of m.lagOut.take(now)) m.conn.send(data);
    const empty = this.members.size === 0 && this.held.size === 0;
    if (!empty) this.emptySince = -1;
    else if (this.emptySince < 0) this.emptySince = now;
  }

  private step(now: number): void {
    const w = this.world;
    if (!w) return;
    if (this.last < 0) this.last = now;
    this.acc = Math.min(this.acc + (now - this.last) / 1000, 0.25);
    this.last = now;
    while (this.acc >= TICK_DT && this.world === w) {
      this.acc -= TICK_DT;
      // a held seat's operative stands still (an empty input a tick keeps gravity and timers running)
      for (const h of this.held.values()) {
        const p = w.players.get(h.id);
        if (p && !p.isBot) w.queueInput(h.id, { seq: p.lastSeq + 1, moveX: 0, moveZ: 0, yaw: p.move.yaw, pitch: p.move.pitch, buttons: 0, slot: p.gun.slot });
      }
      w.step();
      const events = w.drainEvents();
      // B9a: watchers get the spectator's view (viewer 0: every operative an anonymous body, no sounds)
      for (const m of this.members.values()) if (m.id || m.watching) this.lastSnapshotBytes = this.sendTo(m, snapshotFor(w, m.id, events, m.view)) || this.lastSnapshotBytes;
    }
  }
}
