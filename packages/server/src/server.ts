// The online host (B7a): the same World as the offline worker, in Node rooms (B8c: a Lobby of them), over WebSocket
// (TECH.md). B8c: it can also serve the built client from the same address, so a playtest needs one link.
import { readFile, stat } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";
import { decodeClient, type BotLevel } from "@echo/shared";
import { Lobby } from "./lobby.js";
import type { Conn } from "./room.js";

export interface ServerOptions {
  /** 0 = any free port (tests). */
  port: number;
  dev: boolean;
  bots: BotLevel;
  seed?: () => number;
  holdMs?: number;
  /** B8c: the most rooms at once (default ROOMS.max). */
  maxRooms?: number;
  /** B8c: serve this folder (the client build) over HTTP too; `/` redirects to `/?online`. */
  staticDir?: string;
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".glb": "model/gltf-binary",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/** A file from the client build, or false. Never outside `root` (no `..`, no absolute paths). */
async function serveFile(root: string, urlPath: string, res: ServerResponse): Promise<boolean> {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    return false;
  }
  if (rel.includes("\0")) return false;
  const file = normalize(join(root, rel.endsWith("/") ? rel + "index.html" : rel));
  if (file !== root && !file.startsWith(root.endsWith(sep) ? root : root + sep)) return false;
  try {
    if (!(await stat(file)).isFile()) return false;
    const body = await readFile(file);
    // hashed build files never change; the page itself must be fetched fresh after a deploy
    const cache = /[\\/]assets[\\/]/.test(file) ? "public, max-age=31536000, immutable" : "no-cache";
    res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": cache });
    res.end(body);
    return true;
  } catch {
    return false;
  }
}

/** Start the HTTP + WebSocket server and its lobby of rooms. Resolves once listening. */
export function startServer(opts: ServerOptions): Promise<{ port: number; lobby: Lobby; close(): Promise<void> }> {
  const lobby = new Lobby({
    bots: opts.bots,
    dev: opts.dev,
    ...(opts.seed ? { seed: opts.seed } : {}),
    ...(opts.holdMs ? { holdMs: opts.holdMs } : {}),
    ...(opts.maxRooms ? { maxRooms: opts.maxRooms } : {}),
  });
  const root = opts.staticDir ? normalize(opts.staticDir) : null;
  const http = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: true, rooms: lobby.rooms.size, humans: lobby.humans, away: lobby.away, snapshotBytes: lobby.snapshotBytes }));
      return;
    }
    if (root && req.method === "GET") {
      // the page served from here plays online, on this server: `/` → `/?online` (other queries pass through)
      if (url.pathname === "/" && !url.search) {
        res.writeHead(302, { location: "/?online" }).end();
        return;
      }
      void serveFile(root, url.pathname, res).then((done) => {
        if (!done) res.writeHead(404).end();
      });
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
    lobby.connect(conn);
    ws.on("message", (data, isBinary) => {
      if (!isBinary) return;
      const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
      const msg = decodeClient(buf);
      if (msg) lobby.message(conn, msg);
    });
    ws.on("close", () => lobby.disconnect(conn));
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

  // The 30 Hz room clocks: an accumulator each, so timer jitter doesn't change the sim rate.
  const clock = setInterval(() => lobby.pump(), 4);

  return new Promise((resolve) => {
    http.listen(opts.port, () => {
      const port = (http.address() as AddressInfo).port;
      resolve({
        port,
        lobby,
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
