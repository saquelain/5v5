// B10a characters smoke: pick on the menu (no game start), play GHOST (Long Phantom, then peel), change to WRAITH
// on the pause screen (from the next life), Silent Run, the pick kept after a reload, training always the standard
// kit. Needs `npm run build` and a preview on :4173. Runs on Low. Usage: node scripts/smoke-characters.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  // B13a: GHOST, SPECTRE and WRAITH open at levels 2, 4 and 6: this smoke plays them, so it starts at level 6+
  await ctx.addInitScript(() => localStorage.setItem("echo.progress", JSON.stringify({ v: 1, xp: 99999, matches: 0, wins: 0, trained: true })));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const base = "http://localhost:4173/?quality=low&bots=easy";
  const ch = () => page.evaluate(() => window.__echo.character());
  const abilText = () => page.evaluate(() => document.querySelector(".abil").textContent.replace(/\s+/g, " ").trim());
  const ready = () => page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  await page.goto(base);
  await ready();

  // the menu: four cards, the standard kit picked; a pick doesn't start the game
  const cards = await page.evaluate(() => [...document.querySelectorAll(".chars:not(.loads) .ch")].map((c) => ({ id: c.dataset.c, on: c.classList.contains("on") })));
  await page.click('.ch[data-c="ghost"]');
  await page.waitForTimeout(300);
  const afterPick = await page.evaluate(() => ({ seat: window.__echo.seat().myId, menu: window.__echo.menu().on, stored: localStorage.getItem("echo.character"), blurb: document.querySelector(".chb").textContent, on: document.querySelector(".ch.on").dataset.c }));
  if (shot) await page.screenshot({ path: `${shot}-chars.png` });

  // enter as GHOST: Long Phantom, then Q again peels it (no second charge)
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => window.__echo.devHoldBots(true));
  await page.waitForFunction(() => window.__echo.character().own === "ghost", null, { timeout: 8000 }).catch(() => {});
  const ghost = await ch();
  const ghostHud = await abilText();
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(2500);
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyQ");
  const peelOn = await page.waitForFunction(() => window.__echo.character().peelable, null, { timeout: 5000 }).then(() => true).catch(() => false);
  const peelHud = await abilText();
  const charges1 = (await page.evaluate(() => window.__echo.abilities())).phantomCharges;
  await page.waitForTimeout(400);
  await page.keyboard.press("KeyQ");
  const peeled = await page.waitForFunction(() => !window.__echo.character().peelable, null, { timeout: 5000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(300);
  const charges2 = (await page.evaluate(() => window.__echo.abilities())).phantomCharges;
  if (shot) await page.screenshot({ path: `${shot}-ghost.png` });

  // pause: pick WRAITH mid-life: marked for the next life; die; WRAITH; F = Silent Run, no scan
  await page.evaluate(() => document.exitPointerLock()); // as Esc does in a real browser
  await page.waitForTimeout(500);
  await page.click('.ch[data-c="wraith"]');
  await page.waitForTimeout(300);
  const pending = await page.evaluate(() => ({ note: document.querySelector(".chd em").textContent, own: window.__echo.character().own, paused: !document.querySelector(".overlay").hidden }));
  if (shot) await page.screenshot({ path: `${shot}-pause.png` });
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__echo.devDie());
  await page.waitForFunction(() => window.__echo.character().own === "wraith", null, { timeout: 15000 }).catch(() => {});
  const wraith = await ch();
  const wraithHud = await abilText();
  const noteAfter = await page.evaluate(() => document.querySelector(".chd em").textContent);
  await page.keyboard.press("KeyF");
  await page.waitForFunction(() => window.__echo.character().silentT > 0, null, { timeout: 5000 }).catch(() => {});
  const silent = await ch();
  const silentHud = await abilText();
  const scansSeen = await page.evaluate(() => window.__echo.abilities().scansSeen ?? null);

  // reload: the pick is remembered
  await page.reload();
  await ready();
  const reloaded = await page.evaluate(() => ({ picked: window.__echo.character().picked, on: document.querySelector(".ch.on").dataset.c }));

  // training: the standard kit whatever the pick, and no picker
  await page.goto(base + "&mode=tutorial");
  await ready();
  const tutMenu = await page.evaluate(() => getComputedStyle(document.querySelector(".chars")).display);
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing && window.__echo.character().own, null, { timeout: 15000 }).catch(() => {});
  const tut = await ch();

  const checks = {
    fourCards: cards.map((c) => c.id).join() === "operative,ghost,spectre,wraith" && cards.find((c) => c.on)?.id === "operative",
    pickStaysOnMenu: afterPick.seat === 0 && afterPick.menu && afterPick.stored === "ghost" && afterPick.on === "ghost" && /9 s/.test(afterPick.blurb),
    entersAsGhost: ghost.own === "ghost" && /LONG PHANTOM/.test(ghostHud) && /SCAN/.test(ghostHud),
    peel: peelOn && /PEEL AWAY/.test(peelHud) && peeled && charges2 === charges1,
    nextLife: pending.paused && pending.own === "ghost" && /WRAITH FROM YOUR NEXT LIFE/.test(pending.note),
    respawnWraith: wraith.own === "wraith" && /SILENT RUN/.test(wraithHud) && noteAfter === "",
    silentRun: silent.silentT > 0 && /SILENT/.test(silentHud) && !/SCANNING/.test(silentHud),
    remembered: reloaded.picked === "wraith" && reloaded.on === "wraith",
    trainingStandard: tutMenu === "none" && tut.own === "operative",
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ cards, afterPick, ghost, ghostHud, peelOn, peelHud, charges1, charges2, pending, wraith, wraithHud, noteAfter, silent, silentHud, scansSeen, reloaded, tutMenu, tut, errors }, null, 1));
  const failed = Object.keys(checks).filter((k) => !checks[k]);
  if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
  console.log(failed.length ? "CHARACTERS SMOKE FAIL" : "CHARACTERS SMOKE OK");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
