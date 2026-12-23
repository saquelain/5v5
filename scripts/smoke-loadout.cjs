// B11a loadout smoke: pick the Longline on the menu (no game start), scope in on the range (reticle up, gun model
// gone, zoomed FOV), one headshot drops a dummy, T still swaps on the range; in a match a pick on the pause screen
// comes with the next life; the pick survives a reload; training keeps the carbine. Needs `npm run build` and a
// preview on :4173. Runs on Low. Usage: node scripts/smoke-loadout.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const base = "http://localhost:4173/?quality=low";
  const wp = () => page.evaluate(() => window.__echo.weapon());
  const ready = () => page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  const backdrop = { position: { x: 1100, y: 400 } };

  // the range: the cards, a pick that stays on the menu
  await page.goto(base + "&mode=range");
  await ready();
  const cards = await page.evaluate(() => [...document.querySelectorAll(".loads .ch")].map((c) => ({ id: c.dataset.w, on: c.classList.contains("on") })));
  await page.click('.loads .ch[data-w="longline"]');
  await page.waitForTimeout(300);
  const afterPick = await page.evaluate(() => ({ seat: window.__echo.seat().myId, stored: localStorage.getItem("echo.primary"), on: document.querySelector(".loads .ch.on").dataset.w }));
  if (shot) await page.screenshot({ path: `${shot}-loadout.png` });
  await page.click(".overlay", backdrop);
  await page.waitForFunction(() => window.__echo.playing && window.__echo.weapon().held, null, { timeout: 15000 }).catch(() => {});
  const held = await wp();
  const baseFov = await page.evaluate(() => window.__echo.settings().applied.baseFov);

  // scope in on the Yard Alpha dummy's head, fire once
  await page.evaluate(() => {
    const st = window.__echo.state();
    const dx = -18 - st.x, dz = -18 - st.z;
    window.__echo.setLook(Math.atan2(-dx, -dz), Math.atan2(1.68 - 1.62, Math.hypot(dx, dz)));
  });
  await page.waitForTimeout(1200); // draw time
  await page.mouse.down({ button: "right" });
  await page.waitForFunction(() => window.__echo.weapon().scopeShown, null, { timeout: 8000 }).catch(() => {});
  // the FOV eases in over frames (slow headless): wait for it to settle
  await page.waitForFunction((f) => window.__echo.weapon().fov < f / 3.4 + 1, baseFov, { timeout: 8000 }).catch(() => {});
  const scoped = await wp();
  if (shot) await page.screenshot({ path: `${shot}-scope.png` });
  const before = await page.evaluate(() => window.__echo.combat().targets.filter((t) => !t.alive).length);
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForFunction((n) => window.__echo.combat().targets.filter((t) => !t.alive).length > n, before, { timeout: 6000 }).catch(() => {});
  const after = await page.evaluate(() => ({ down: window.__echo.combat().targets.filter((t) => !t.alive).length, shots: window.__echo.combat().shotsFired }));
  await page.mouse.up({ button: "right" });
  await page.waitForFunction((f) => !window.__echo.weapon().scopeShown && window.__echo.weapon().fov > f * 0.9, baseFov, { timeout: 8000 }).catch(() => {});
  const unscoped = await wp();
  // T on the range: Longline → carbine (the cycle wraps)
  await page.keyboard.press("KeyT");
  await page.waitForFunction(() => window.__echo.weapon().primary === "carbine", null, { timeout: 6000 }).catch(() => {});
  const cycled = await wp();

  // a match: enters with the Longline (the stored pick); a pick mid-life waits for the next life
  await page.goto(base + "&bots=easy");
  await ready();
  const menuOn = await page.evaluate(() => document.querySelector(".loads .ch.on").dataset.w);
  await page.click(".overlay", backdrop);
  await page.waitForFunction(() => window.__echo.playing && window.__echo.weapon().primary, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => window.__echo.devHoldBots(true));
  const inMatch = await wp();
  await page.waitForTimeout(2600); // spawn protection over
  await page.keyboard.press("KeyT"); // does nothing in a match
  await page.waitForTimeout(800);
  const tInMatch = await wp();
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForTimeout(500);
  await page.click('.loads .ch[data-w="wasp"]');
  await page.waitForTimeout(300);
  const pending = await page.evaluate(() => ({ note: document.querySelector(".loads .chd em").textContent, primary: window.__echo.weapon().primary }));
  if (shot) await page.screenshot({ path: `${shot}-pause.png` });
  await page.click(".overlay", backdrop);
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__echo.devDie());
  await page.waitForFunction(() => window.__echo.weapon().primary === "wasp", null, { timeout: 15000 }).catch(() => {});
  const respawned = await wp();
  const noteAfter = await page.evaluate(() => document.querySelector(".loads .chd em").textContent);

  await page.reload();
  await ready();
  const reloaded = await page.evaluate(() => ({ picked: window.__echo.weapon().picked, on: document.querySelector(".loads .ch.on").dataset.w }));

  await page.goto(base + "&mode=tutorial");
  await ready();
  const tutRow = await page.evaluate(() => getComputedStyle(document.querySelector(".loads")).display);
  await page.click(".overlay", backdrop);
  await page.waitForFunction(() => window.__echo.playing && window.__echo.weapon().primary, null, { timeout: 15000 }).catch(() => {});
  const tut = await wp();

  const near = (a, b, e) => Math.abs(a - b) < e;
  const checks = {
    fourCards: cards.map((c) => c.id).join() === "carbine,wasp,breacher,longline" && cards.find((c) => c.on)?.id === "carbine",
    pickStaysOnMenu: afterPick.seat === 0 && afterPick.stored === "longline" && afterPick.on === "longline",
    spawnsWithPick: held.primary === "longline" && held.held === "longline",
    scope: scoped.scoped && scoped.scopeShown && !scoped.gunDrawn && near(scoped.fov, baseFov / 3.4, 1.5),
    oneShotHead: after.down > before && after.shots >= 1,
    unscope: !unscoped.scopeShown && unscoped.gunDrawn && unscoped.fov > baseFov * 0.8,
    tOnRange: cycled.primary === "carbine",
    matchUsesPick: menuOn === "longline" && inMatch.primary === "longline",
    tNotInMatch: tInMatch.primary === "longline",
    nextLife: pending.primary === "longline" && /WASP SMG FROM YOUR NEXT LIFE/.test(pending.note),
    respawnWasp: respawned.primary === "wasp" && noteAfter === "",
    remembered: reloaded.picked === "wasp" && reloaded.on === "wasp",
    trainingCarbine: tutRow === "none" && tut.primary === "carbine",
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ cards, afterPick, held, baseFov, scoped, before, after, unscoped, cycled, menuOn, inMatch, tInMatch, pending, respawned, noteAfter, reloaded, tutRow, tut, errors }, null, 1));
  const failed = Object.keys(checks).filter((k) => !checks[k]);
  if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
  console.log(failed.length ? "LOADOUT SMOKE FAIL" : "LOADOUT SMOKE OK");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
