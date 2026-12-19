// Headless smoke test. Part 1 (practice range): walk, shoot a dummy, reload.
// Part 2 (skirmish, ?bots=hard): 7 [BOT]s that move around, a bot kill shows in the killfeed, die → death screen + spectate → respawn.
// Usage: npm run build && npx vite preview --port 4173 (in packages/client), then: node scripts/smoke.cjs [url] [screenshotPath]
const { chromium } = require("playwright");

(async () => {
  const url = process.argv[2] || "http://localhost:4173/";
  const sep = url.includes("?") ? "&" : "?";
  const shot = process.argv[3];
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + sep + "mode=range");
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 15000 });
  if (shot) await page.screenshot({ path: shot.replace(".png", "-menu.png") });
  await page.click(".overlay");
  const start = await page.evaluate(() => window.__echo.state());
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1500);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(300);
  const end = await page.evaluate(() => window.__echo.state());
  // B2: shoot a dummy. Face the nearest Yard Alpha dummy (-18,0,-18) and fire the carbine.
  await page.evaluate(() => {
    const st = window.__echo.state();
    const dx = -18 - st.x, dz = -18 - st.z;
    window.__echo.setLook(Math.atan2(-dx, -dz), Math.atan2(1.1 - 1.62, Math.hypot(dx, dz)));
  });
  await page.waitForTimeout(900); // weapon draw time
  // Hold fire until the authority confirms hits (headless FPS varies a lot, so no fixed window).
  await page.mouse.down();
  for (let t = 0; t < 40; t++) {
    await page.waitForTimeout(100);
    const c = await page.evaluate(() => window.__echo.combat());
    if (c.shotsFired >= 4 && c.hitsShown >= 1) break;
  }
  await page.mouse.up();
  // B4a: strafe right, away from where we fired: our own residual gunshots must replay 5–8 s
  // after the burst, on our LEFT, as hollow ring markers.
  await page.keyboard.down("KeyD");
  await page.waitForTimeout(1000);
  await page.keyboard.up("KeyD");
  const combat = await page.evaluate(() => window.__echo.combat());
  const gun = await page.evaluate(() => window.__echo.gun());
  await page.keyboard.press("KeyR");
  // Headless renders in software (~10-20 fps) and frames >100 ms are capped, so sim time runs slow: wait generously.
  await page.waitForTimeout(4000);
  const gunAfter = await page.evaluate(() => window.__echo.gun());
  // B4a (range, no bots, deterministic): wait for our own echo (5–8 s after the burst).
  let echoRange = null;
  for (let t = 0; t < 40; t++) {
    echoRange = await page.evaluate(() => window.__echo.audio());
    if (echoRange.ringEchoPings >= 1) break;
    await page.waitForTimeout(250);
  }
  if (shot) await page.screenshot({ path: shot.replace(".png", "-echo.png") });
  // left = negative angle; allow ±50° (we drift a little while strafing)
  const echoLeft = echoRange.lastEchoAngle !== null && Math.abs(echoRange.lastEchoAngle + Math.PI / 2) < 0.87;
  const echoOk = echoRange.ctx === "running" && echoRange.echoes >= 1 && echoRange.ringEchoPings >= 1 && echoLeft;
  // B4b (range): stand still, strafe away, turn back, Q: the phantom appears where we stood 6 s ago.
  // Shooting it must ripple (bullets pass through); F then marks it (and our pending echoes).
  await page.waitForTimeout(6500);
  const p0 = await page.evaluate(() => window.__echo.state());
  await page.keyboard.down("KeyD");
  await page.waitForTimeout(1000);
  await page.keyboard.up("KeyD");
  await page.waitForTimeout(200);
  await page.evaluate((p) => {
    const st = window.__echo.state();
    const dx = p.x - st.x, dz = p.z - st.z;
    window.__echo.setLook(Math.atan2(-dx, -dz), Math.atan2(1.0 - 1.62, Math.hypot(dx, dz)));
  }, p0);
  await page.keyboard.press("KeyQ");
  await page.waitForFunction(() => window.__echo.abilities().phantoms.length >= 1, null, { timeout: 3000 });
  const ab0 = await page.evaluate(() => window.__echo.abilities());
  const ph = ab0.phantoms[0];
  const phantomAtP0 = Math.hypot(ph.x - p0.x, ph.z - p0.z);
  await page.mouse.down();
  for (let t = 0; t < 20; t++) {
    await page.waitForTimeout(100);
    if ((await page.evaluate(() => window.__echo.abilities().ripplesSeen)) >= 1) break;
  }
  await page.mouse.up();
  await page.keyboard.press("KeyF");
  await page.waitForFunction(() => window.__echo.abilities().scanMarks >= 1, null, { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(250);
  if (shot) await page.screenshot({ path: shot.replace(".png", "-scan.png") });
  const ab = await page.evaluate(() => window.__echo.abilities());
  const phantomOk = phantomAtP0 < 0.5 && ab.phantomCharges === 1 && ab.phantomsUsed === 1 && ab.ripplesSeen >= 1 && ab.ripplesShown >= 1 && ab.scanMarks >= 1 && ab.scanCharges === 0;
  const abilities = { phantomAtP0: +phantomAtP0.toFixed(2), phantomCharges: ab.phantomCharges, ripples: ab.ripplesSeen, scanMarks: ab.scanMarks, marksActive: ab.marksActive, scanCharges: ab.scanCharges };
  const paused = await page.evaluate(() => !document.querySelector(".overlay").hidden);
  const perf = await page.evaluate(() => window.__echo.perf());
  if (shot) await page.screenshot({ path: shot });
  const moved = Math.hypot(end.x - start.x, end.z - start.z);
  const combatOk = combat.shotsFired >= 4 && combat.hitsShown >= 1 && gunAfter.mag[0] === 25 && echoOk && phantomOk;

  // ---- Part 2: skirmish, bots on hard (B5a: ?bots= reaches the worker)
  await page.goto(url + sep + "bots=hard");
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 15000 });
  const overlayHard = await page.evaluate(() => document.querySelector(".overlay").textContent.includes("bots on HARD"));
  await page.click(".overlay");
  await page.waitForTimeout(500);
  const roster = (await page.evaluate(() => window.__echo.combat())).players;
  const bots = roster.filter((p) => p.isBot);
  const botStart = new Map(bots.map((b) => [b.id, [b.x, b.z]]));
  // Die (debug hook), check the death screen and spectating, then the respawn.
  // Early in the match the [BOT] teammate is still alive, so there is someone to spectate.
  await page.waitForFunction(() => {
    const c = window.__echo.combat();
    return c.me.alive && c.players.some((p) => p.squad === c.me.squad && p.isBot && p.alive);
  }, null, { timeout: 15000 });
  const before = await page.evaluate(() => window.__echo.combat());
  await page.evaluate(() => window.__echo.devDie());
  await page.waitForFunction(() => window.__echo.combat().deathScreen, null, { timeout: 5000 });
  await page.waitForTimeout(700);
  const dead = await page.evaluate(() => window.__echo.combat());
  // the spectator camera sits behind the teammate (2.8 m back; the bot moves between reads, so allow 4.5 m)
  const specCam = await page.evaluate(() => {
    const c = window.__echo.combat();
    const mate = c.players.find((p) => p.squad === c.me.squad && p.isBot);
    const cam = window.__echo.camera();
    return Math.hypot(cam.x - mate.x, cam.z - mate.z);
  });
  if (shot) await page.screenshot({ path: shot.replace(".png", "-dead.png") });
  await page.waitForFunction((n) => window.__echo.combat().respawns > n, before.respawns, { timeout: 12000 });
  await page.waitForTimeout(300);
  const back = await page.evaluate(() => window.__echo.combat());
  const backState = await page.evaluate(() => window.__echo.state());
  // Bots fight each other: wait for the first kill in the killfeed (sim runs in real time in the worker).
  let sk = null;
  for (let t = 0; t < 90; t++) {
    await page.waitForTimeout(500);
    sk = await page.evaluate(() => window.__echo.combat());
    if (sk.killsSeen >= back.killsSeen + 1) break;
  }
  // B5a: bots walk the nav graph; nearly all of them should be somewhere else by now (dead ones respawn elsewhere too)
  const botsMoved = sk.players.filter((p) => p.isBot && Math.hypot(p.x - botStart.get(p.id)[0], p.z - botStart.get(p.id)[1]) > 3).length;
  const killfeedOk = sk.killsSeen >= back.killsSeen + 1 && sk.killfeedRows >= 1; // a kill between bots, after my own death
  // B4a: the bots' gunfire is heard in 3D and marked on the sound ring.
  const audio = await page.evaluate(() => window.__echo.audio());
  const audioOk = audio.ctx === "running" && audio.heard >= 1 && audio.ringPings >= 1;
  if (shot) await page.screenshot({ path: shot.replace(".png", "-skirmish.png") });
  const deathOk = dead.spectating.startsWith("SPECTATING [BOT]") && specCam < 4.5 && !dead.me.alive && dead.deathScreen && dead.deaths > before.deaths && back.me.alive && !back.deathScreen && back.me.hp === 100 && backState.correction < 0.01;
  const skirmish = {
    players: roster.length,
    bots: bots.length,
    botsTagged: bots.every((b) => b.name.startsWith("[BOT] ")),
    audio,
    overlayHard,
    botStyles: [...new Set(bots.map((b) => b.style))].sort(),
    botsMoved,
    killsSeen: sk.killsSeen,
    killfeedRows: sk.killfeedRows,
    damageTaken: back.damageTaken,
    dead: { respawnT: +dead.me.respawnT.toFixed(2), spectating: dead.spectating, camToMate: +specCam.toFixed(2), squad: dead.players.filter((p) => p.squad === dead.me.squad).map((p) => `${p.name}:${p.alive ? "alive" : "dead"}`) },
    respawned: { hp: back.me.hp, protected: back.me.protected, at: [backState.x, backState.z].map((v) => +v.toFixed(1)) },
  };
  const skirmishOk = overlayHard && skirmish.botStyles.length === 5 && !skirmish.botStyles.includes(null) && botsMoved >= 5 && audioOk && roster.length === 8 && bots.length === 7 && skirmish.botsTagged && killfeedOk && deathOk;
  const result = { abilities, echoRange: { echoes: echoRange.echoes, ringEchoPings: echoRange.ringEchoPings, heard: echoRange.heard, lastEchoAngleDeg: echoRange.lastEchoAngle === null ? null : Math.round((echoRange.lastEchoAngle * 180) / Math.PI) }, skirmish, paused, combat: { shotsFired: combat.shotsFired, hitsShown: combat.hitsShown, magAfterBurst: gun.mag[0], magAfterReload: gunAfter.mag[0], reserve: gunAfter.reserve[0] }, moved: +moved.toFixed(2), start: [start.x, start.z].map((v) => +v.toFixed(2)), end: [end.x, end.y, end.z].map((v) => +v.toFixed(2)), zone: end.zone, correction: end.correction, perf, errors };
  console.log(JSON.stringify(result, null, 1));
  await browser.close();
  const ok = moved > 3 && errors.length === 0 && end.correction < 0.01 && combatOk && skirmishOk;
  console.log(ok ? "SMOKE OK" : "SMOKE FAIL");
  process.exit(ok ? 0 : 1);
})();
