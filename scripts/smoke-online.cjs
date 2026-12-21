// Online smoke test (B7a): the real Node server (dev hooks on) and two real browser pages, Alice and Bob.
// Both join one room over WebSocket, see each other (named, not [BOT]), walk with near-zero correction, Alice shoots
// Bob and the server confirms the hit; nobody gets anyone else's private data; Bob leaves and a [BOT] takes his place.
// Usage: npm run build, then `npx vite preview --port 4173` in packages/client, then: node scripts/smoke-online.cjs [url] [screenshot]
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const path = require("node:path");

(async () => {
  const url = process.argv[2] || "http://localhost:4173/";
  const shot = process.argv[3];
  const port = 8790 + Math.floor(Math.random() * 100);
  const server = spawn("npx", ["tsx", path.join(__dirname, "../packages/server/src/index.ts")], { env: { ...process.env, PORT: String(port), ECHO_DEV: "1", BOTS: "easy" }, stdio: ["ignore", "pipe", "pipe"] });
  let serverLog = "";
  server.stdout.on("data", (d) => (serverLog += d));
  server.stderr.on("data", (d) => (serverLog += d));
  for (let i = 0; i < 100 && !serverLog.includes("listening"); i++) await new Promise((r) => setTimeout(r, 100));
  const errors = [];
  let ok = false;
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const open = async (name) => {
      const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(`${name}: ${e}`));
      page.on("console", (m) => m.type() === "error" && errors.push(`${name}: ${m.text()}`));
      await page.goto(`${url}?server=ws://localhost:${port}&name=${name}&bots=easy`);
      await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 20000 });
      return { page, ctx };
    };
    const A = await open("Alice");
    const B = await open("Bob");
    await A.page.click(".overlay");
    await B.page.click(".overlay");
    await B.page.waitForTimeout(800);
    const netA = await A.page.evaluate(() => window.__echo.net());
    const netB = await B.page.evaluate(() => window.__echo.net());
    const rosterA = await A.page.evaluate(() => window.__echo.combat().players);
    const rosterB = await B.page.evaluate(() => window.__echo.combat().players);
    const humansSeenByA = rosterA.filter((p) => !p.isBot).map((p) => p.name).sort();
    const humansSeenByB = rosterB.filter((p) => !p.isBot).map((p) => p.name).sort();
    const botsTagged = rosterA.filter((p) => p.isBot).every((p) => p.name.startsWith("[BOT] "));
    const overlayOnline = await A.page.evaluate(() => document.querySelector(".overlay").textContent.includes("ONLINE on ws://"));

    // Alice walks forward 1.5 s: prediction vs the server's answer
    await A.page.evaluate(() => window.__echo.devShield());
    await A.page.evaluate(() => window.__echo.devTeleport(-22, 0.05, -17));
    await A.page.waitForTimeout(400);
    const a0 = await A.page.evaluate(() => window.__echo.state());
    await A.page.keyboard.down("KeyW");
    let maxCorr = 0;
    for (let i = 0; i < 15; i++) {
      await A.page.waitForTimeout(100);
      maxCorr = Math.max(maxCorr, (await A.page.evaluate(() => window.__echo.net())).correction);
    }
    await A.page.keyboard.up("KeyW");
    await A.page.waitForTimeout(500);
    const a1 = await A.page.evaluate(() => window.__echo.state());
    const cB = await B.page.evaluate(() => window.__echo.combat());
    const aliceOnB = cB.players.find((p) => p.name === "Alice");
    const walked = Math.hypot(a1.x - a0.x, a1.z - a0.z);
    // B7b: if Alice is Bob's enemy she has no position in his roster, only an anonymous body near where she is
    const sameSquad = aliceOnB.squad === cB.me.squad;
    const aliceAnon = sameSquad || aliceOnB.x === null;
    const seenAt = sameSquad ? aliceOnB : cB.bodies.reduce((best, b) => (Math.hypot(b.x - a1.x, b.z - a1.z) < Math.hypot(best.x - a1.x, best.z - a1.z) ? b : best));
    const seenGap = Math.hypot(seenAt.x - a1.x, seenAt.z - a1.z);
    const bodyFieldsSame = new Set(cB.bodies.map((b) => b.keys)).size === 1;

    // Alice shoots Bob: both teleported into the open yard, Bob 5 m in front (Bob has no protection), Alice shielded
    await B.page.evaluate(() => window.__echo.devTeleport(-18, 0.05, -18));
    await A.page.evaluate(() => window.__echo.devTeleport(-18, 0.05, -13));
    await A.page.waitForTimeout(600);
    await A.page.evaluate(() => window.__echo.setLook(0, Math.atan2(1.0 - 1.62, 5)));
    await A.page.waitForTimeout(900);
    const bHp0 = (await B.page.evaluate(() => window.__echo.combat())).me.hp;
    await A.page.mouse.down();
    let hit = null;
    for (let t = 0; t < 30; t++) {
      await A.page.waitForTimeout(100);
      const c = await A.page.evaluate(() => window.__echo.combat());
      if (c.hitsShown >= 1) {
        hit = c;
        break;
      }
    }
    await A.page.mouse.up();
    await B.page.waitForTimeout(400);
    const bAfter = await B.page.evaluate(() => window.__echo.combat());
    if (shot) await B.page.screenshot({ path: shot });
    const leaksA = (await A.page.evaluate(() => window.__echo.net())).othersPrivate;
    const leaksB = (await B.page.evaluate(() => window.__echo.net())).othersPrivate;

    // Bob leaves: a [BOT] takes his place
    const bobSquad = rosterA.find((p) => p.name === "Bob").squad;
    await B.ctx.close();
    await A.page.waitForTimeout(1500);
    const afterLeave = await A.page.evaluate(() => window.__echo.combat().players);
    const health = await (await fetch(`http://localhost:${port}/health`)).json();
    const netEnd = await A.page.evaluate(() => window.__echo.net());

    const result = {
      net: { a: netA.status, b: netB.status, kind: netA.kind, kbIn: Math.round(netEnd.bytesIn / 1024), msgs: netEnd.messagesIn, kbPerMsg: +(netEnd.bytesIn / 1024 / netEnd.messagesIn).toFixed(2) },
      roster: { a: rosterA.length, b: rosterB.length, humansSeenByA, humansSeenByB, botsTagged, overlayOnline },
      move: { walked: +walked.toFixed(2), maxCorrection: +maxCorr.toFixed(4), aliceOnBGap: +seenGap.toFixed(2) },
      shoot: { hitsShownA: hit ? hit.hitsShown : 0, bobHpBefore: bHp0, bobHpAfter: bAfter.me.hp, bobDamageTaken: bAfter.damageTaken },
      privacy: { othersPrivateA: leaksA, othersPrivateB: leaksB, sameSquad, aliceAnon, bodiesOnB: cB.bodies.length, bodyFieldsSame },
      leave: { players: afterLeave.length, bobGone: !afterLeave.some((p) => p.name === "Bob"), bobSquad: afterLeave.filter((p) => p.squad === bobSquad).map((p) => p.name) },
      health,
      errors,
    };
    console.log(JSON.stringify(result, null, 1));
    ok =
      netA.status === "open" && netB.status === "open" && netA.kind === "socket" && rosterA.length === 8 && rosterB.length === 8 &&
      humansSeenByA.join() === "Alice,Bob" && humansSeenByB.join() === "Alice,Bob" && botsTagged && overlayOnline &&
      walked > 3 && maxCorr < 0.05 && seenGap < 1.0 &&
      !!hit && bAfter.damageTaken > 0 && bAfter.me.hp < bHp0 &&
      leaksA === 0 && leaksB === 0 && aliceAnon && bodyFieldsSame && cB.bodies.length >= 6 &&
      netEnd.bytesIn / netEnd.messagesIn < 750 &&
      afterLeave.length === 8 && afterLeave.filter((p) => p.squad === bobSquad).every((p) => p.name.startsWith("[BOT]")) &&
      health.humans === 1 && errors.length === 0;
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(ok ? "ONLINE SMOKE OK" : "ONLINE SMOKE FAIL");
  process.exit(ok ? 0 : 1);
})();
