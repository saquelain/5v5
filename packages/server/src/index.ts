// Entry point. Env: PORT (default 8787), BOTS=easy|normal|hard (default normal), ECHO_DEV=1 enables the test hooks,
// HOLD_MS (dev only) shortens how long a dropped seat is held (tests).
import { startServer } from "./server.js";

const dev = process.env.ECHO_DEV === "1";
const bots = (["easy", "normal", "hard"] as const).find((l) => l === process.env.BOTS) ?? "normal";
const holdMs = dev && Number(process.env.HOLD_MS) > 0 ? Number(process.env.HOLD_MS) : undefined;
const { port } = await startServer({ port: Number(process.env.PORT ?? 8787), dev, bots, ...(holdMs ? { holdMs } : {}) });
console.log(`[echo-server] listening on :${port}${dev ? " (dev hooks ON: never on a public server)" : ""}`);
