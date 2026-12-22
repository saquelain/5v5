// The online host (B7a): the same World as the offline worker, in a Node room, over WebSocket (TECH.md).
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";
import { decodeClient, type BotLevel } from "@echo/shared";
import { Room, type Conn } from "./room.js";

export interface ServerOptions {
  /** 0 = any free port (tests). */
  port: number;
  dev: boolean;
  bots: BotLevel;
  seed?: () => number;
  holdMs?: number;
}

/** Start the HTTP + WebSocket server with one room. Resolves once listening. */
export function startServer(opts: ServerOptions): Promise<{ port: number; room: Room; close(): Promise<void> }> {
  const room = new Room({ bots: opts.bots, dev: opts.dev, ...(opts.seed ? { seed: opts.seed } : {}), ...(opts.holdMs ? { holdMs: opts.holdMs } : {}) });
  const http = createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(JSON.stringify({ ok: true, humans: room.humans, away: room.away, tick: room.world?.tick ?? 0, snapshotBytes: room.lastSnapshotBytes }));
      return;
    }
    res.writeHead(404).end();
  });

  // 64 KB is far above any client message (an input is ~40 bytes); bigger frames are refused by ws itself.
  const wss = new WebSocketServer({ server: http, maxPayload: 64 * 1024 });
  const alive = new WeakMap<WebSocket, boolean>();

  wss.on("connection", (ws) => {
    const conn: Conn = {
      send: (data) => ws.send(data, { binary: true }),
      get buffered() {
        return ws.bufferedAmount;
      },
      close: (code, reason) => ws.close(code, reason),
    };
    alive.set(ws, true);
    ws.on("pong", () => alive.set(ws, true));
    room.connect(conn);
    ws.on("message", (data, isBinary) => {
      if (!isBinary) return;
      const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
      const msg = decodeClient(buf);
      if (msg) room.message(conn, msg);
    });
    ws.on("close", () => room.disconnect(conn));
    ws.on("error", () => ws.terminate());
  });

  // Heartbeat (ws README): ping every 10 s, drop a client that didn't answer the last one (pulled cable, sleeping laptop).
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, 10_000);

  // The 30 Hz room clock: an accumulator, so timer jitter doesn't change the sim rate.
  const clock = setInterval(() => room.pump(), 4);

  return new Promise((resolve) => {
    http.listen(opts.port, () => {
      const port = (http.address() as AddressInfo).port;
      resolve({
        port,
        room,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(beat);
            clearInterval(clock);
            for (const ws of wss.clients) ws.terminate();
            wss.close();
            http.close(() => done());
          }),
      });
    });
  });
}
