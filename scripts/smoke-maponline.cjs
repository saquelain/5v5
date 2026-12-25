// B14c smoke: maps online. The real server (dev hooks on) serves the built client; two real pages play quick play.
// Alice's page is built on DEAD CITY, so the new public room starts there. Bob's page is built on the Blacksite: he
// still lands in Alice's room (one queue), and his page reloads into DEAD CITY and back into the same room. Alice
// ends the match and presses Play again: the room rotates to the Blacksite, both pages reload into it and get their
// seats back without a click. The room line names the map and the next one. A private room opens on the page's map,
// keeps it, and its invite link carries it.
// Usage: npm run build, then: node scripts/smoke-maponline.cjs
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const path = require("node:path");

(async () => {
  const port = 8890 + Math.floor(Math.random() * 100);
  const server = spawn(process.execPath, ["--import", "tsx", path.join(__dirname, "../packages/server/src/index.ts")], {
    env: { ...process.env, PORT: String(port), ECHO_DEV: "1", BOTS: "easy", HOLD_MS: "20000", CLIENT_DIR: path.join(__dirname, "../packages/client/dist") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  server.stdout.on("data", (d) => (serverLog += d));
  server.stderr.on("data", (d) => (serverLog += d));
  for (let i = 0; i < 100 && !serverLog.includes(`listening on :${port}`); i++) await new Promise((r) => setTimeout(r, 100));
  if (!serverLog.includes(`listening on :${port}`)) {
    console.log(serverLog);
    console.log(`MAPONLINE SMOKE FAIL: the game server didn't start on :${port}`);
    server.kill();
    process.exit(1);
  }
  const base = `http://localhost:${port}/`;
  const errors = [];
  const checks = {};
  const info = {};
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const open = async (name, map) => {
      const ctx = await browser.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const p = { page, name, loads: 0 };
      page.on("framenavigated", (f) => f === page.mainFrame() && p.loads++);
      page.on("pageerror", (e) => errors.push(`${name}: ${e}`));
      page.on("console", (m) => m.type() === "error" && errors.push(`${name}: ${m.text()}`));
      await page.goto(`${base}?online&name=${name}&bots=easy&quality=low&models=0${map ? `&map=${map}` : ""}`);
      return p;
    };
    // the page is up on the map the room plays, and welcomed into it
    const settled = (p, mapName, ms = 40000) =>
      p.page
        .waitForFunction((n) => window.__echo && window.__echo.ready && window.__echo.map().name === n && window.__echo.map().welcome === n && window.__echo.net().room, mapName, { timeout: ms })
        .then(() => true)
        .catch(() => false);
    const net = (p) => p.page.evaluate(() => window.__echo.net());
    const roomLine = (p) => p.page.evaluate(() => document.querySelector(".room").textContent);

    const A = await open("Alice", "deadcity");
    checks.aliceOnDeadCity = await settled(A, "DEAD CITY");
    const code = (await net(A)).room;
    info.room = code;
    info.aliceLine = await roomLine(A);
    checks.roomLineNamesMaps = info.aliceLine.includes("DEAD CITY") && info.aliceLine.includes("next match THE BLACKSITE");
    await A.page.click(".play");
    checks.aliceSeated = await A.page.waitForFunction(() => window.__echo.playing && window.__echo.net().myId > 0, null, { timeout: 20000 }).then(() => true).catch(() => false);

    const B = await open("Bob"); // built on the Blacksite (no pick stored)
    checks.bobReloadedIntoDeadCity = await settled(B, "DEAD CITY");
    info.bobLoads = B.loads;
    info.bobUrl = B.page.url();
    checks.bobOneReload = B.loads === 2 && /map=deadcity/.test(info.bobUrl);
    checks.bobSameRoom = (await net(B)).room === code;
    await B.page.click(".play");
    checks.bobSeated = await B.page.waitForFunction(() => window.__echo.playing && window.__echo.net().myId > 0, null, { timeout: 20000 }).then(() => true).catch(() => false);

    // the match ends; Alice presses Play again: the room's next match is on the Blacksite
    await A.page.evaluate(() => window.__echo.devEndMatch());
    await A.page.waitForSelector(".results .again", { state: "visible", timeout: 20000 }).catch(() => {});
    const loadsA = A.loads;
    const loadsB = B.loads;
    await A.page.evaluate(() => window.__echo.playAgain());
    const [rotA, rotB] = await Promise.all([settled(A, "THE BLACKSITE"), settled(B, "THE BLACKSITE")]);
    checks.bothRotatedToBlacksite = rotA && rotB;
    info.bobAfter = await B.page.evaluate(() => ({ map: window.__echo.map(), alert: document.querySelector(".alert")?.textContent, net: window.__echo.net().myId }));
    info.reloadsAfterAgain = [A.loads - loadsA, B.loads - loadsB];
    checks.oneReloadEach = A.loads - loadsA === 1 && B.loads - loadsB === 1;
    const seatedBack = (p) => p.page.waitForFunction(() => window.__echo.net().myId > 0 && window.__echo.net().resumes >= 1, null, { timeout: 20000 }).then(() => true).catch(() => false);
    checks.seatsBackWithoutClick = (await seatedBack(A)) && (await seatedBack(B));
    const [nA, nB] = [await net(A), await net(B)];
    checks.sameRoomAfter = nA.room === code && nB.room === code;
    await A.page.waitForTimeout(1500);
    const roster = await A.page.evaluate(() => window.__echo.combat().players);
    info.humans = roster.filter((p) => !p.isBot).map((p) => p.name).sort();
    checks.bothHumansInMatch = info.humans.join() === "Alice,Bob";
    info.aliceLineAfter = await roomLine(A);
    checks.roomLineAfter = info.aliceLineAfter.includes("THE BLACKSITE") && info.aliceLineAfter.includes("next match DEAD CITY");

    // a private room opens on the page's map (?map= or the menu's last pick) and keeps it: no "next match"
    const C = await open("Carol", null);
    await C.page.goto(`${base}?room=new&map=deadcity&name=Carol&bots=easy&quality=low&models=0`);
    checks.privateOnPick = await C.page
      .waitForFunction(() => window.__echo && window.__echo.ready && window.__echo.map().welcome === "DEAD CITY" && window.__echo.net().roomPrivate, null, { timeout: 40000 })
      .then(() => true)
      .catch(() => false);
    const c = await C.page.evaluate(() => ({ row: window.__echo.map().rowShown, room: window.__echo.net().room, url: location.href, line: document.querySelector(".room").textContent }));
    info.carol = c;
    checks.privateNoRowOwnCode = c.row === false && c.url.includes(`room=${c.room}`) && c.room !== code;
    checks.privateLineNoNext = c.line.includes("DEAD CITY") && !c.line.includes("next match") && c.line.includes("map=deadcity");
    checks.noErrors = errors.length === 0;
  } finally {
    await browser.close();
    server.kill();
  }
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(JSON.stringify({ checks, info, errors: errors.slice(0, 5) }, null, 1));
  const n = Object.keys(checks).length;
  console.log(failed.length ? `MAPONLINE FAIL ${failed.join(", ")} (${n - failed.length}/${n})` : `MAPONLINE PASS ${n}/${n}`);
  process.exit(failed.length ? 1 : 0);
})();
