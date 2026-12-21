import { ServerDecoder, encode, type ClientMsg, type ServerMsg } from "@echo/shared";

/** Everything above this interface is identical offline and online (TECH.md). */
export interface Transport {
  send(msg: ClientMsg): void;
  onMessage(cb: (msg: ServerMsg) => void): void;
  readonly kind: "local" | "socket";
  /** Connection state: a local worker is always "open". */
  readonly status: "connecting" | "open" | "closed";
  /** Called once if the connection is lost (never for the local worker). */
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

  onClose(): void {
    // a worker on this machine doesn't disconnect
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
  /** This connection's half of the stream codec (B7b): it must see every server message, in order. */
  private readonly decoder = new ServerDecoder();

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.binaryType = "arraybuffer";
    this.ws.onopen = () => {
      this.status = "open";
      for (const m of this.queue) this.ws.send(m);
      this.queue.length = 0;
    };
    this.ws.onclose = (e) => {
      const was = this.status;
      this.status = "closed";
      this.closeCb(e.reason || (was === "connecting" ? "could not reach the server" : `connection lost (code ${e.code})`));
    };
  }

  send(msg: ClientMsg): void {
    const data = encode(msg) as Uint8Array<ArrayBuffer>; // msgpackr packs into a plain ArrayBuffer in the browser
    if (this.status === "open") this.ws.send(data);
    else if (this.status === "connecting") this.queue.push(data);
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
