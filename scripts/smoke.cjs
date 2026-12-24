// Headless smoke test. Part 1 (practice range): walk, shoot a dummy, reload.
// Part 2 (skirmish, ?bots=hard): 7 [BOT]s that move around, a bot kill shows in the killfeed, die → death screen + spectate → respawn.
// Part 3 (B6a): pick up a Data Core, extract it at the terminal, end the match → results → Play again.
// B6c: holding Tab shows the scoreboard (8 rows), releasing hides it; the results show 6 award cards and a SCORE column.
// Part 4 (B6b): force each map event (dev hook): Power Failure (dark + flashlights), Alarm Sweep (running pings you),
// Lockdown (2 doors sealed: slabs shown, you can't walk through one, an open door still lets you through, all open after).
// Usage: npm run build && npx vite preview --port 4173 (in packages/client), then: node scripts/smoke.cjs [url] [screenshotPath]
// Runs on ?quality=low unless the url sets quality (see below); the High look is checked by scripts/smoke-look.cjs.
const { chromium } = require("playwright");

(async () => {
  // B16a: gameplay runs on the Low look unless the URL picks one. Headless SwiftShader draws the High post chain on
  // the CPU at ~2 fps at 720p, which breaks timing checks (a 1 s banner, a spectate read). High: scripts/smoke-look.cjs.
  const given = process.argv[2] || "http://localhost:4173/";
  const url = /[?&]quality=/.test(given) ? given : given + (given.includes("?") ? "&" : "?") + "quality=low";
  const sep = "&";
  const shot = process.argv[3];
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + sep + "mode=range");
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 15000 });
  if (shot) await page.screenshot({ path: shot.replace(".png", "-menu.png") });
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {}); // B9a: the click takes the seat
  const start = await page.evaluate(() => window.__echo.state());
  await page.keyboard.down("KeyW");
  // until 3.2 m walked, at most 4 s (a fixed 1.5 s gave 2.88 or 3.15 m on this page, before and after B16f: LESSONS 27)
  await page.waitForFunction((p0) => { const s = window.__echo.state(); return Math.hypot(s.x - p0.x, s.z - p0.z) > 3.2; }, start, { timeout: 4000, polling: 50 }).catch(() => {});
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
  // B4a: strafe right, away from where we fired
  // after the burst.
  await page.keyboard.down("KeyD");
  await page.waitForTimeout(1000);
  await page.keyboard.up("KeyD");
  const combat = await page.evaluate(() => window.__echo.combat());
  const gun = await page.evaluate(() => window.__echo.gun());
  await page.keyboard.press("KeyR");
  // Headless renders in software (~10-20 fps) and frames >100 ms are capped, so sim time runs slow: wait for the
  // full magazine, not a fixed time (LESSONS 27; a fixed 4 s failed once in B7c).
  await page.waitForFunction(() => window.__echo.gun().mag[0] === 25, null, { timeout: 12000 }).catch(() => {});
  const gunAfter = await page.evaluate(() => window.__echo.gun());
  // Sounds play once (2026-12-23: the 5–8 s echo replays were removed): standing still on the range (no bots),
  // nothing more arrives in the 6.5 s after the burst and reload.
  const audio0 = await page.evaluate(() => window.__echo.audio());
  // B4b (range): stand still, strafe away, turn back, Q: the phantom appears where we stood 6 s ago.
  // Shooting it must ripple (bullets pass through); F then marks it.
  await page.waitForTimeout(6500);
  const echoRange = await page.evaluate(() => window.__echo.audio());
  const echoOk = echoRange.ctx === "running" && echoRange.soundEvents === audio0.soundEvents;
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
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {}); // B9a: the click takes the seat
  await page.waitForTimeout(500);
  const c0 = await page.evaluate(() => window.__echo.combat());
  const roster = c0.players;
  const bots = roster.filter((p) => p.isBot);
  // B7b: enemies have no position in the roster, only anonymous bodies; my teammate keeps an id and a position
  const mateStart = new Map(bots.filter((b) => b.x !== null).map((b) => [b.id, [b.x, b.z]]));
  const bodyStart = c0.bodies.map((b) => [b.x, b.z]);
  const enemyAnon = bots.filter((b) => b.squad !== c0.me.squad).every((b) => b.x === null) && c0.bodies.length >= 6 && // B16e: + any enemy Phantom decoys (anonymous bodies too)
    new Set(c0.bodies.map((b) => b.keys)).size === 1;
  const anonWhy = { enemiesWithPos: bots.filter((b) => b.squad !== c0.me.squad && b.x !== null).length, bodies: c0.bodies.length, bodyKeySets: [...new Set(c0.bodies.map((b) => b.keys))] };
  // Die (debug hook), check the death screen and spectating, then the respawn.
  // The bots are held meanwhile: on hard the [BOT] teammate was sometimes killed in the second after my death,
  // and with nobody left to spectate the check failed (`spectating: ""`, both dead). Released after the respawn.
  await page.evaluate(() => window.__echo.devHoldBots(true));
  const heldFrom = Date.now();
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
  await page.evaluate(() => window.__echo.devHoldBots(false)); // they fight again: the killfeed and botsMoved need it
  const heldMs = Date.now() - heldFrom;
  const releasedAt = Date.now();
  // Bots fight each other: wait for the first kill in the killfeed (sim runs in real time in the worker).
  let sk = null;
  for (let t = 0; t < 90; t++) {
    await page.waitForTimeout(500);
    sk = await page.evaluate(() => window.__echo.combat());
    // and they walk at least as long as they were held, so botsMoved gets the time it had before the hold
    if (sk.killsSeen >= back.killsSeen + 1 && Date.now() - releasedAt >= heldMs) break;
  }
  // B5a: bots walk the nav graph; nearly all of them should be somewhere else by now (dead ones respawn elsewhere too).
  // B7b: enemies are anonymous bodies, so one only counts if it is 3 m from EVERY starting body (stricter): 4 of 7.
  const botsMoved =
    sk.players.filter((p) => mateStart.has(p.id) && Math.hypot(p.x - mateStart.get(p.id)[0], p.z - mateStart.get(p.id)[1]) > 3).length +
    sk.bodies.filter((b) => b.alive && bodyStart.every(([x, z]) => Math.hypot(b.x - x, b.z - z) > 3)).length;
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
    enemyAnon,
    killsSeen: sk.killsSeen,
    killfeedRows: sk.killfeedRows,
    damageTaken: back.damageTaken,
    dead: { respawnT: +dead.me.respawnT.toFixed(2), spectating: dead.spectating, camToMate: +specCam.toFixed(2), squad: dead.players.filter((p) => p.squad === dead.me.squad).map((p) => `${p.name}:${p.alive ? "alive" : "dead"}`) },
    respawned: { hp: back.me.hp, protected: back.me.protected, at: [backState.x, backState.z].map((v) => +v.toFixed(1)) },
  };
  const skirmishOk = overlayHard && skirmish.botStyles.length === 5 && !skirmish.botStyles.includes(null) && botsMoved >= 4 && enemyAnon && audioOk && roster.length === 8 && bots.length === 7 && skirmish.botsTagged && killfeedOk && deathOk;
  // ---- Part 3 (B6a): the BLACKSITE loop. Teleport (debug hook) onto a free core, hold E, carry it to the active
  // terminal, upload, score; then end the match, check the results panel, and Play again in one click.
  // bots have been playing since part 2: wait (≤ 20 s) for a moment the cores are on the floor, not snapshot one
  // instant (B16f: 2 of 4 runs caught both cores carried and 1 marker)
  await page.waitForFunction(() => window.__echo.match().markers >= 2, null, { timeout: 20000, polling: 100 }).catch(() => {});
  const m0 = await page.evaluate(() => window.__echo.match());
  let pickedUp = false;
  let extracted = false;
  let sawPickupBar = "";
  let sawUpload = "";
  let carryHud = null;
  for (let attempt = 0; attempt < 4 && !extracted; attempt++) {
    await page.waitForFunction(() => window.__echo.combat().me.alive && window.__echo.match().cores.some((c) => c.state !== "carried"), null, { timeout: 30000 });
    await page.evaluate(() => window.__echo.devShield()); // the test player never shoots back
    const core = (await page.evaluate(() => window.__echo.match())).cores.find((c) => c.state !== "carried");
    await page.evaluate((c) => window.__echo.devTeleport(c.x + 0.4, c.y + 0.05, c.z), core);
    await page.waitForTimeout(250);
    await page.keyboard.down("KeyE");
    for (let t = 0; t < 30; t++) {
      await page.waitForTimeout(100);
      const mm = await page.evaluate(() => window.__echo.match());
      if (mm.progress.includes("PICKING UP")) sawPickupBar = mm.progress;
      if (mm.carrying) break;
    }
    await page.keyboard.up("KeyE");
    const mc = await page.evaluate(() => window.__echo.match());
    if (!mc.carrying) continue; // a bot got there first, or we died: try again
    pickedUp = true;
    carryHud = { objective: mc.objective, markers: mc.markers };
    const scoreBefore = mc.scores[0];
    const term = await page.evaluate(() => window.__echo.terminalPos());
    await page.evaluate((t) => window.__echo.devTeleport(t.x + 0.6, t.y + 0.05, t.z), term);
    if (shot) {
      await page.waitForTimeout(600);
      await page.screenshot({ path: shot.replace(".png", "-carry.png") });
    }
    for (let t = 0; t < 120; t++) {
      await page.waitForTimeout(100);
      const mm = await page.evaluate(() => window.__echo.match());
      if (mm.progress) sawUpload = mm.progress;
      if (mm.scores[0] > scoreBefore) {
        extracted = true;
        break;
      }
      if (!mm.carrying) break; // killed on the terminal: go again
    }
  }
  const mAfter = await page.evaluate(() => window.__echo.match());
  // ---- B6c: hold Tab
  await page.keyboard.down("Tab");
  await page.waitForFunction(() => window.__echo.match().scoreboard, null, { timeout: 3000 }).catch(() => {});
  const tabDown = await page.evaluate(() => window.__echo.match());
  if (shot) await page.screenshot({ path: shot.replace(".png", "-board.png") });
  await page.keyboard.up("Tab");
  await page.waitForTimeout(300);
  const tabUp = await page.evaluate(() => window.__echo.match());
  const focusMoved = await page.evaluate(() => document.activeElement && document.activeElement !== document.body && document.activeElement.tagName !== "CANVAS");
  const board = { shown: tabDown.scoreboard, rows: tabDown.boardRows, order: tabDown.boardOrder, hiddenAfter: !tabUp.scoreboard, focusMoved };
  const boardOk = board.shown && board.rows === 8 && board.order.some((n) => n.startsWith("Operative")) && board.order.filter((n) => n.startsWith("[BOT]")).length === 7 && board.hiddenAfter && !focusMoved;
  await page.evaluate(() => window.__echo.devEndMatch());
  await page.waitForFunction(() => window.__echo.match().results, null, { timeout: 5000 });
  await page.waitForTimeout(1200); // the award cards deal in over about 1 s
  const ended = await page.evaluate(() => ({ m: window.__echo.match(), rows: document.querySelectorAll(".results tbody tr").length, title: document.querySelector(".results .rt").textContent, head: document.querySelector(".results thead").textContent }));
  if (shot) await page.screenshot({ path: shot.replace(".png", "-results.png") });
  await page.evaluate(() => window.__echo.playAgain());
  await page.waitForFunction(() => { const m = window.__echo.match(); return m && m.matchesPlayed === 2 && !m.over && window.__echo.ready; }, null, { timeout: 10000 });
  await page.waitForTimeout(500);
  const again = await page.evaluate(() => ({ m: window.__echo.match(), alive: window.__echo.combat().me.alive, players: window.__echo.combat().players.length }));
  const matchRes = {
    start: { bar: m0.bar, objective: m0.objective, markers: m0.markers, coresShown: m0.coresShown },
    pickedUp,
    sawPickupBar,
    carryHud,
    sawUpload,
    extracted,
    scores: mAfter.scores,
    coreEvents: mAfter.coreEvents,
    coreLog: mAfter.coreLog,
    feedRows: mAfter.feedRows,
    ended: { over: ended.m.over, results: ended.m.results, rows: ended.rows, title: ended.title, overlay: ended.m.overlay, awards: ended.m.awards },
    board,
    again: { matchesPlayed: again.m.matchesPlayed, timeLeft: +again.m.timeLeft.toFixed(1), scores: again.m.scores, results: again.m.results, alive: again.alive, players: again.players },
  };
  const matchOk =
    m0.bar.includes("FIRST TO 5") && m0.markers >= 2 && pickedUp && sawPickupBar.includes("PICKING UP") && carryHud.objective.includes("YOU HAVE A CORE") && extracted &&
    sawUpload.length > 0 && ended.m.over && ended.m.results && ended.rows === 8 && !ended.m.overlay && again.m.matchesPlayed === 2 && !again.m.results && again.m.timeLeft > 410 &&
    again.m.scores.every((x) => x === 0) && again.players === 8 &&
    boardOk && ended.head.includes("SCORE") && ended.m.awards.length === 6 && !ended.m.awards[0].includes("NOBODY") && !ended.m.scoreboard;
  // ---- Part 4 (B6b): map events, each forced to start in 1 s, then waited out.
  const ev = async () => page.evaluate(() => window.__echo.match());
  const waitPhase = async (phase, ms) => page.waitForFunction((ph) => window.__echo.match().event.phase === ph, phase, { timeout: ms });
  await page.evaluate(() => window.__echo.devShield());
  const solidsBase = (await ev()).solids;
  // Power Failure
  await page.evaluate(() => window.__echo.devEvent("power"));
  // the forced warning lasts 1 s: wait for its banner text itself, not for a poll that might land after it
  const powerWarn = await page
    .waitForFunction(() => { const b = window.__echo.match().banner; return b.includes("POWER FAILURE IN") ? b : false; }, null, { timeout: 3000, polling: 50 })
    .then((h) => h.jsonValue())
    .catch(() => "");
  await waitPhase("active", 3000);
  // the fade takes 0.35 s of frame time; headless SwiftShader draws only a few frames a second
  await page.waitForFunction(() => window.__echo.match().darkness > 0.99, null, { timeout: 4000 }).catch(() => {});
  const pw = await ev();
  if (shot) await page.screenshot({ path: shot.replace(".png", "-power.png") });
  await waitPhase("done", 25000);
  // the lights take 1 s of frame time to come back: wait for the state (LESSONS 27), not a fixed sleep
  await page.waitForFunction(() => window.__echo.match().darkness === 0, null, { timeout: 6000 }).catch(() => {});
  const pwAfter = await ev();
  const power = { warn: powerWarn, banner: pw.banner, darkness: +pw.darkness.toFixed(2), flashlight: pw.flashlight, beams: pw.beams, after: { darkness: pwAfter.darkness, flashlight: pwAfter.flashlight, beams: pwAfter.beams, banner: pwAfter.banner } };
  const powerOk = powerWarn.includes("POWER FAILURE IN") && pw.banner.includes("POWER FAILURE") && pw.darkness > 0.9 && pw.flashlight > 15 && /* 60 on low, 24 on high (B16a scales it for the polished floors) */  pw.beams >= 1 && pwAfter.darkness === 0 && pwAfter.flashlight === 0 && pwAfter.beams === 0 && pwAfter.banner === "";
  // Alarm Sweep: run in the open yard and get pinged
  await page.evaluate(() => window.__echo.devShield());
  await page.evaluate(() => window.__echo.devEvent("alarm"));
  await waitPhase("active", 4000);
  await page.evaluate(() => window.__echo.devTeleport(-22, 0.05, -17));
  await page.waitForTimeout(200);
  let alarmBanner = "";
  let pingMarkersMax = 0;
  const pingsBefore = (await ev()).pingsSeen;
  await page.keyboard.down("KeyW");
  for (let t = 0; t < 25; t++) {
    await page.evaluate((k) => window.__echo.setLook(k * 0.5, 0), t); // run in a circle
    await page.waitForTimeout(100);
    const mm = await ev();
    if (mm.banner.includes("PINGED")) alarmBanner = mm.banner;
    pingMarkersMax = Math.max(pingMarkersMax, mm.pingMarkers);
  }
  await page.keyboard.up("KeyW");
  if (shot) await page.screenshot({ path: shot.replace(".png", "-alarm.png") });
  const al = await ev();
  await waitPhase("done", 12000);
  const alarm = { banner: alarmBanner, pings: al.pingsSeen - pingsBefore, pingMarkersMax };
  const alarmOk = alarmBanner.includes("YOU WERE PINGED") && alarm.pings >= 1;
  // Lockdown
  await page.evaluate(() => window.__echo.devShield());
  await page.evaluate(() => window.__echo.devEvent("lockdown"));
  await waitPhase("active", 4000);
  await page.waitForTimeout(500);
  const ld = await ev();
  const sealed = ld.event.doors;
  const open = [0, 1, 2, 3].find((i) => !sealed.includes(i));
  const blocks = await page.evaluate((d) => ({ sealed: d.sealed.map((i) => window.__echo.doorBlocks(i)), open: window.__echo.doorBlocks(d.open) }), { sealed, open });
  // walk at a door from 1.2 m out for 1.5 s: s = how far past its middle we got (negative = stopped)
  const walkAt = async (i) => {
    const c = await page.evaluate((k) => window.__echo.doorCenter(k), i);
    const ax = c.thinX ? { x: 1, z: 0 } : { x: 0, z: 1 };
    await page.evaluate((p) => window.__echo.devTeleport(p.x, p.y, p.z), { x: c.x - ax.x * 1.2, y: c.y + 0.05, z: c.z - ax.z * 1.2 });
    await page.waitForTimeout(250);
    await page.evaluate((a) => window.__echo.setLook(Math.atan2(-a.x, -a.z), 0), ax);
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(1500);
    await page.keyboard.up("KeyW");
    const st = await page.evaluate(() => window.__echo.state());
    return { door: c.name, s: +((st.x - c.x) * ax.x + (st.z - c.z) * ax.z).toFixed(2) };
  };
  const throughSealed = await walkAt(sealed[0]);
  if (shot) {
    const c = await page.evaluate((k) => window.__echo.doorCenter(k), sealed[0]);
    const ax = c.thinX ? { x: 1, z: 0 } : { x: 0, z: 1 };
    await page.evaluate((p) => window.__echo.devTeleport(p.x, p.y, p.z), { x: c.x - ax.x * 3, y: c.y + 0.05, z: c.z - ax.z * 3 });
    await page.evaluate((a) => window.__echo.setLook(Math.atan2(-a.x, -a.z), -0.05), ax);
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot.replace(".png", "-lockdown.png") });
  }
  // hidden markers must not be drawn (the pool kept stale PING markers on screen before the [hidden] CSS fix)
  const staleMarkers = await page.evaluate(() => [...document.querySelectorAll(".mk")].filter((e) => e.hidden && getComputedStyle(e).display !== "none").length);
  const throughOpen = await walkAt(open);
  await waitPhase("done", 35000);
  await page.waitForTimeout(800);
  const ldAfter = await ev();
  const blocksAfter = await page.evaluate((d) => d.map((i) => window.__echo.doorBlocks(i)), sealed);
  const lockdown = { staleMarkers, banner: ld.banner, sealed, doorsShown: ld.doorsShown, solids: ld.solids - solidsBase, blocks, throughSealed, throughOpen, after: { doorsShown: ldAfter.doorsShown, solids: ldAfter.solids - solidsBase, blocks: blocksAfter } };
  const lockdownOk =
    staleMarkers === 0 && ld.banner.includes("LOCKDOWN") && sealed.length === 2 && ld.doorsShown === 2 && ld.solids === solidsBase + 2 && blocks.sealed.every(Boolean) && !blocks.open && throughSealed.s < -0.3 && throughOpen.s > 0.3 &&
    ldAfter.doorsShown === 0 && ldAfter.solids === solidsBase && blocksAfter.every((b) => !b);
  const events = { power, alarm, lockdown, feedRows: ldAfter.feedRows };
  const eventsOk = powerOk && alarmOk && lockdownOk;
  const result = { parts: { combatOk, skirmishOk, matchOk, eventsOk }, events, eventsOk: { powerOk, alarmOk, lockdownOk }, match: matchRes, abilities, noReplay: { before: audio0.soundEvents, after: echoRange.soundEvents, ctx: echoRange.ctx }, skirmish, anonWhy, paused, combat: { shotsFired: combat.shotsFired, hitsShown: combat.hitsShown, magAfterBurst: gun.mag[0], magAfterReload: gunAfter.mag[0], reserve: gunAfter.reserve[0] }, moved: +moved.toFixed(2), start: [start.x, start.z].map((v) => +v.toFixed(2)), end: [end.x, end.y, end.z].map((v) => +v.toFixed(2)), zone: end.zone, correction: end.correction, perf, errors };
  console.log(JSON.stringify(result, null, 1));
  await browser.close();
  const ok = moved > 3 && errors.length === 0 && end.correction < 0.01 && combatOk && skirmishOk && matchOk && eventsOk;
  console.log(ok ? "SMOKE OK" : "SMOKE FAIL");
  process.exit(ok ? 0 : 1);
})();
