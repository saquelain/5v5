// Entry point. Env: PORT (default 8787), BOTS=easy|normal|hard (default normal), ECHO_DEV=1 enables the test hooks.
import { startServer } from "./server.js";

const dev = process.env.ECHO_DEV === "1";
const bots = (["easy", "normal", "hard"] as const).find((l) => l === process.env.BOTS) ?? "normal";
const { port } = await startServer({ port: Number(process.env.PORT ?? 8787), dev, bots });
console.log(`[echo-server] listening on :${port}${dev ? " (dev hooks ON: never on a public server)" : ""}`);
