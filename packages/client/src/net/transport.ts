import { RECONNECT, ServerDecoder, encode, type ClientMsg, type ServerMsg } from "@echo/shared";

/** Everything above this interface is identical offline and online (TECH.md). */
export interface Transport {
  send(msg: ClientMsg): void;
  onMessage(cb: (msg: ServerMsg) => void): void;
  readonly kind: "local" | "socket";
  /** Connection state: a local worker is always "open". "reconnecting" (B8b): lost, trying again. */
  readonly status: "connecting" | "open" | "reconnecting" | "closed";
  /** Called once if the connection is lost; for the local worker, if its file fails to load or throws. */
  onClose(cb: (reason: string) => void): void;
}

/** Practice mode: the authoritative sim runs in a Web Worker on this machine. */
export class LocalTransport implements Transport {
  readonly kind = "local" as const;
  readonly status = "open" as const;
  private readonly worker = new Worker(new URL("../sim.worker.ts", import.meta.url), { type: "module" });

  send(msg: ClientMsg): void {
    this.worker.postMessage(msg);
  }

  onMessage(cb: (msg: ServerMsg) => void): void {
    this.worker.onmessage = (e: MessageEvent<ServerMsg>) => cb(e.data);
  }

  /**
   * A worker on this machine doesn't disconnect, but its file can fail to load (e.g. a page cached from before
   * a deploy asking for a worker file the new deploy no longer has) or the sim can throw: then nothing will ever
   * run, and the player must hear so rather than watch an empty town (fixed 2026-12-24, after a playtest).
   */
  onClose(cb: (reason: string) => void): void {
    this.worker.onerror = (e) => {
      e.preventDefault?.();
      cb(e.message ? `the game engine stopped (${e.message})` : "the game engine failed to load");
    };
  }
}

/**
 * Online (B7a): the same messages over a WebSocket to packages/server, msgpackr-encoded (shared codec).
 * Messages sent before the socket opens are queued, so main.ts doesn't care when it connects.
 */
export class SocketTransport implements Transport {
  readonly kind = "socket" as const;
  status: "connecting" | "open" | "closed" = "connecting";
  /** Bytes received, for the F3 overlay and the smoke test. */
  bytesIn = 0;
  messagesIn = 0;
  private readonly ws: WebSocket;
  private readonly queue: Uint8Array<ArrayBuffer>[] = [];
  private closeCb: (reason: string) => void = () => {};
  /** Set once the socket has opened (B8b: only a connection that worked is worth retrying). */
  opened = false;
  /** The server's close code (4001 room full, 4002 no join, 4003 server full, 4004 no such room, 4005 the seat moved to another tab: retrying won't help). */
  closeCode = 0;
  /** This connection's half of the stream codec (B7b): it must see every server message, in order. */
  private readonly decoder = new ServerDecoder();

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.binaryType = "arraybuffer";
    this.ws.onopen = () => {
      this.status = "open";
      this.opened = true;
      for (const m of this.queue) this.ws.send(m);
      this.queue.length = 0;
    };
    this.ws.onclose = (e) => {
      const was = this.status;
      this.status = "closed";
      this.closeCode = e.code;
      this.closeCb(e.reason || (was === "connecting" ? "could not reach the server" : `connection lost (code ${e.code})`));
    };
  }

  send(msg: ClientMsg): void {
    const data = encode(msg) as Uint8Array<ArrayBuffer>; // msgpackr packs into a plain ArrayBuffer in the browser
    // the socket can be closing before its close event arrives (a drop): sending then only logs an error
    if (this.status === "open") {
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(data);
    }
    else if (this.status === "connecting") this.queue.push(data);
  }

  /** Tests (B8b): drop this connection as a network failure would (the client then reconnects). */
  kill(): void {
    this.ws.close(4000, "test drop");
  }

  onMessage(cb: (msg: ServerMsg) => void): void {
    this.ws.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      this.bytesIn += e.data.byteLength;
      this.messagesIn++;
      cb(this.decoder.decode(new Uint8Array(e.data)));
    };
  }

  onClose(cb: (reason: string) => void): void {
    this.closeCb = cb;
  }
}

/**
 * Online with reconnect (B8b): a SocketTransport that, when a working connection drops, opens a new one (backoff
 * RECONNECT.retryMs, for up to RECONNECT.holdMs) and calls `onReopen` so main.ts can send `join` with the seat's
 * token. Each connection has its own stream decoder (the server starts a new encoder too). Messages sent while
 * reconnecting are dropped: inputs that old are no use. `onClose` fires once, when it gives up.
 */
export class ReconnectingSocket implements Transport {
  readonly kind = "socket" as const;
  status: Transport["status"] = "connecting";
  /** Connections opened after the first one (for the F3 overlay and the smoke test). */
  reconnects = 0;
  private sock: SocketTransport;
  private bytesBefore = 0;
  private msgsBefore = 0;
  private msgCb: (msg: ServerMsg) => void = () => {};
  private closeCb: (reason: string) => void = () => {};
  private reopenCb: () => void = () => {};
  private lostAt = 0;
  private tries = 0;

  constructor(
    private readonly url: string,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.sock = this.open();
  }

  get bytesIn(): number {
    return this.bytesBefore + this.sock.bytesIn;
  }

  get messagesIn(): number {
    return this.msgsBefore + this.sock.messagesIn;
  }

  private open(): SocketTransport {
    const s = new SocketTransport(this.url);
    s.onMessage((m) => {
      if (this.status !== "open") {
        this.status = "open"; // the first message is the proof (the socket's own open comes just before)
        this.tries = 0;
      }
      this.msgCb(m);
    });
    s.onClose((reason) => this.lost(s, reason));
    return s;
  }

  private lost(s: SocketTransport, reason: string): void {
    if (s !== this.sock || this.status === "closed") return;
    const fatal = !s.opened && this.reconnects === 0 && this.status === "connecting"; // never got in at all
    if (fatal || (s.closeCode >= 4001 && s.closeCode <= 4005)) return this.giveUp(reason); // a refusal, not a network drop
    if (this.status !== "reconnecting") this.lostAt = this.now();
    this.status = "reconnecting";
    const wait = RECONNECT.retryMs[Math.min(this.tries, RECONNECT.retryMs.length - 1)]!;
    if (this.now() - this.lostAt + wait > RECONNECT.holdMs) return this.giveUp(reason);
    this.tries++;
    setTimeout(() => {
      if (this.status !== "reconnecting") return;
      this.bytesBefore += this.sock.bytesIn;
      this.msgsBefore += this.sock.messagesIn;
      this.sock = this.open();
      this.reconnects++;
      this.reopenCb(); // queued by the new socket until it opens
    }, wait);
  }

  private giveUp(reason: string): void {
    this.status = "closed";
    this.closeCb(reason);
  }

  send(msg: ClientMsg): void {
    if (this.status === "reconnecting" && msg.t !== "join") return;
    this.sock.send(msg);
  }

  onMessage(cb: (msg: ServerMsg) => void): void {
    this.msgCb = cb;
  }

  onClose(cb: (reason: string) => void): void {
    this.closeCb = cb;
  }

  /** Tests (B8b): lose the current connection. */
  dropForTest(): void {
    this.sock.kill();
  }

  /** B8b: a new connection is on its way: send what joins it (the seat's token). */
  onReopen(cb: () => void): void {
    this.reopenCb = cb;
  }
}
