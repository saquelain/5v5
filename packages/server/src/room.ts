import {
  BLACKSITE,
  MAP_EVENT_KINDS,
  SQUADS,
  TICK_DT,
  World,
  addRosterBot,
  cleanName,
  fillWithBots,
  sanitizeInput,
  LagQueue,
  ServerEncoder,
  ViewState,
  cleanLag,
  snapshotFor,
  type BotLevel,
  type ClientMsg,
  type MapEventKind,
  type ServerMsg,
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
}

export interface RoomOptions {
  /** Bot difficulty when the room starts. */
  bots: BotLevel;
  /** Accept the test hooks (`dev` messages, `?event=`). Never on a public server. */
  dev: boolean;
  /** Seed for the next match (tests); random otherwise. */
  seed?: () => number;
}

/** Stop sending snapshots to a client this far behind (bytes queued): it skips ticks instead of lagging further. */
const MAX_BUFFERED = 512 * 1024;
export const MAX_HUMANS = 8;

/**
 * One BLACKSITE room (B7a): the same World as the offline worker, 8 players, every empty slot a [BOT].
 * A human who joins takes a bot's place (in the squad with the fewest humans); one who leaves is replaced by a bot.
 * After the match, "Play again" from anyone starts the next match for everyone, in the same squads.
 * B8 adds reconnect, mid-match hand-off rules, several rooms and the matchmaker.
 */
export class Room {
  world: World | null = null;
  private readonly members = new Map<Conn, Member>();
  private level: BotLevel;
  private event: MapEventKind | undefined;
  private acc = 0;
  private last = -1;
  /** The time of the last `pump`, in the caller's time base (the lag simulator queues by it). */
  private now = 0;
  /** Encoded bytes of the last snapshot sent per member, for the health check. */
  lastSnapshotBytes = 0;

  constructor(private readonly opts: RoomOptions) {
    this.level = opts.bots;
  }

  get humans(): number {
    return [...this.members.values()].filter((m) => m.id).length;
  }

  connect(conn: Conn): void {
    if (this.members.size >= MAX_HUMANS) {
      conn.close(4001, "room full");
      return;
    }
    this.members.set(conn, { conn, name: "", squad: -1, id: 0, view: new ViewState(), enc: new ServerEncoder() });
  }

  disconnect(conn: Conn): void {
    const m = this.members.get(conn);
    this.members.delete(conn);
    if (!m?.id || !this.world) return;
    this.world.removePlayer(m.id); // drops a carried core where they stood
    if (this.humans === 0) {
      this.world = null; // nobody left: the room sleeps, the next join starts a fresh match
      return;
    }
    addRosterBot(this.world, m.squad, this.level);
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
        m.name = cleanName(msg.name);
        const lag = this.opts.dev ? cleanLag(msg.lag) : null; // a test tool: never on a public server
        if (lag) {
          m.lagIn = new LagQueue<ClientMsg>(lag, 11);
          m.lagOut = new LagQueue<Uint8Array>(lag, 23);
        }
        if (!this.world) {
          // the first human sets the room up (difficulty; a forced event only on a dev server)
          this.level = (["easy", "normal", "hard"] as const).find((l) => l === msg.bots) ?? this.opts.bots;
          this.event = this.opts.dev ? MAP_EVENT_KINDS.find((k) => k === msg.event) : undefined;
          this.start();
        } else {
          this.place(m);
        }
      } else if (this.world?.match?.over) {
        this.start(); // Play again: a new match for everyone, same squads
      }
      return;
    }
    if (!m.id || !this.world) return;
    if (msg.t === "input") {
      const input = sanitizeInput(msg.input);
      if (input) this.world.queueInput(m.id, input);
      return;
    }
    if (msg.t === "dev" && this.opts.dev) this.dev(m.id, msg);
  }

  /** A new match: humans keep their squads, bots fill the rest. */
  private start(): void {
    const seed = this.opts.seed ? this.opts.seed() : Math.floor(Math.random() * 1e9);
    this.world = new World(BLACKSITE, { match: true, seed, ...(this.event ? { event: this.event } : {}) });
    const joined = [...this.members.values()].filter((x) => x.name);
    for (const x of joined) x.id = 0;
    for (const x of joined) this.place(x, x.squad >= 0 ? x.squad : undefined);
    fillWithBots(this.world, this.level);
    this.acc = 0;
    this.last = -1; // the clock starts at the next pump, in the caller's time base
  }

  /** Put a human in: their old squad, or the one with the fewest humans; a bot there makes room. */
  private place(m: Member, squad?: number): void {
    const w = this.world!;
    const humansIn = (s: number): number => [...this.members.values()].filter((x) => x.id && x.squad === s).length;
    let sq = squad ?? 0;
    if (squad === undefined) for (let s = 1; s < SQUADS; s++) if (humansIn(s) < humansIn(sq)) sq = s;
    const bot = [...w.players.values()].find((p) => p.isBot && p.squad === sq);
    if (bot) w.removePlayer(bot.id);
    const p = w.addPlayer(m.name, sq);
    m.id = p.id;
    m.view = new ViewState();
    m.squad = sq;
    this.sendTo(m, { t: "welcome", id: p.id, tick: w.tick, mapName: w.map.name });
  }

  private dev(id: number, msg: Extract<ClientMsg, { t: "dev" }>): void {
    const w = this.world!;
    const p = w.players.get(id);
    if (!p) return;
    if (msg.cmd === "die") {
      p.protectT = 0;
      w.damagePlayer(p, 9999, null, null, false);
    } else if (msg.cmd === "teleport") Object.assign(p.move, { x: msg.x, y: msg.y, z: msg.z, vx: 0, vy: 0, vz: 0 });
    else if (msg.cmd === "shield") p.protectT = 600;
    else if (msg.cmd === "holdBots") w.holdBots = msg.on === true;
    else if (msg.cmd === "event") w.match?.forceEvent(msg.kind, 1);
    else if (msg.cmd === "endMatch" && w.match) w.match.timeLeft = 0;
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
    this.step(now);
    for (const m of this.members.values()) if (m.lagOut) for (const data of m.lagOut.take(now)) m.conn.send(data);
  }

  private step(now: number): void {
    const w = this.world;
    if (!w) return;
    if (this.last < 0) this.last = now;
    this.acc = Math.min(this.acc + (now - this.last) / 1000, 0.25);
    this.last = now;
    while (this.acc >= TICK_DT && this.world === w) {
      this.acc -= TICK_DT;
      w.step();
      const events = w.drainEvents();
      for (const m of this.members.values()) if (m.id) this.lastSnapshotBytes = this.sendTo(m, snapshotFor(w, m.id, events, m.view)) || this.lastSnapshotBytes;
    }
  }
}
