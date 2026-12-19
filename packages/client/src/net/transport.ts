import type { ClientMsg, ServerMsg } from "@echo/shared";

/** Everything above this interface is identical offline and online (TECH.md). */
export interface Transport {
  send(msg: ClientMsg): void;
  onMessage(cb: (msg: ServerMsg) => void): void;
  readonly kind: "local" | "socket";
}

/** Practice mode: the authoritative sim runs in a Web Worker on this machine. */
export class LocalTransport implements Transport {
  readonly kind = "local" as const;
  private readonly worker = new Worker(new URL("../sim.worker.ts", import.meta.url), { type: "module" });

  send(msg: ClientMsg): void {
    this.worker.postMessage(msg);
  }

  onMessage(cb: (msg: ServerMsg) => void): void {
    this.worker.onmessage = (e: MessageEvent<ServerMsg>) => cb(e.data);
  }
}

// SocketTransport (WebSocket to packages/server) arrives in B7.
