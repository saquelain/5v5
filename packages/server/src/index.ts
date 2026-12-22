// Entry point. Env: PORT (default 8787), BOTS=easy|normal|hard (default normal), ECHO_DEV=1 enables the test hooks,
// HOLD_MS (dev only) shortens how long a dropped seat is held (tests). B8c: CLIENT_DIR=<client build folder> serves
// the game from the same address (`/` → `/?online`), which is how it is deployed (render.yaml). MAX_ROOMS caps the
// rooms (default ROOMS.max = 20; a 0.1-CPU host wants about 6, constants.ts ROOMS).
import { resolve } from "node:path";
import { startServer } from "./server.js";

const dev = process.env.ECHO_DEV === "1";
const bots = (["easy", "normal", "hard"] as const).find((l) => l === process.env.BOTS) ?? "normal";
const holdMs = dev && Number(process.env.HOLD_MS) > 0 ? Number(process.env.HOLD_MS) : undefined;
const staticDir = process.env.CLIENT_DIR ? resolve(process.env.CLIENT_DIR) : undefined;
const maxRooms = Number(process.env.MAX_ROOMS) > 0 ? Math.floor(Number(process.env.MAX_ROOMS)) : undefined;
const { port } = await startServer({
  port: Number(process.env.PORT ?? 8787),
  dev,
  bots,
  ...(holdMs ? { holdMs } : {}),
  ...(staticDir ? { staticDir } : {}),
  ...(maxRooms ? { maxRooms } : {}),
});
console.log(`[echo-server] listening on :${port}${staticDir ? `, serving ${staticDir}` : ""}${dev ? " (dev hooks ON: never on a public server)" : ""}`);
