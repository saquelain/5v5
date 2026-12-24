// B16e rifle smoke: the user's rifle pack on the range. The carbine is the animated rifle; its eight recorded sounds
// and two flash images load; every shot plays a fire clip and the recorded shot; a reload with rounds left plays
// "Reload" and lasts 1.6 s, the last round locks the bolt back, a dry trigger starts "ReloadEmpty", which lasts
// 2.1 s and plays its four sounds; the old magazine falls to the floor; ammo comes back; with ?models=0 the
// carbine is the box gun and its reload still works. Needs `npm run build` and a preview on :4173. Runs on Low.
// Usage: node scripts/smoke-rifle.cjs
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const open = async (q) => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(`http://localhost:4173/?quality=low&mode=range&shake=0${q}`);
    await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
    await page.click(".overlay", { position: { x: 1100, y: 400 } });
    await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
    // the longest reload timer seen since the last reset, sampled every frame
    await page.evaluate(() => {
      window.__maxReload = 0;
      window.__echo.onFrame(() => {
        const g = window.__echo.gun();
        if (g) window.__maxReload = Math.max(window.__maxReload, g.reload);
      });
    });
    return page;
  };
  const gun = (page) => page.evaluate(() => window.__echo.gun());
  const rifle = (page) => page.evaluate(() => window.__echo.rifle());
  const played = (page) => page.evaluate(() => window.__echo.audio().samples.played);
  const reloadDone = (page) => page.waitForFunction(() => { const g = window.__echo.gun(); return g.reload === 0 && g.mag[g.slot] === 25; }, null, { timeout: 20000, polling: 50 }).catch(() => {});

  const page = await open("");
  await page.waitForFunction(() => window.__echo.rifle().animated && window.__echo.rifle().flashImages === 2 && window.__echo.audio().samples.ready.length === 8, null, { timeout: 30000 }).catch(() => {});
  const loaded = { rifle: await rifle(page), samples: await page.evaluate(() => window.__echo.audio().samples) };

  // ---- five shots, then R: a reload with rounds left
  const shots0 = (await page.evaluate(() => window.__echo.combat())).shotsFired;
  for (let i = 0; i < 5; i++) {
    await page.mouse.down();
    await page.waitForTimeout(60);
    await page.mouse.up();
    await page.waitForTimeout(220);
  }
  const fired = (await page.evaluate(() => window.__echo.combat())).shotsFired - shots0;
  const afterShots = { rifle: await rifle(page), played: await played(page), mag: (await gun(page)).mag[0] };
  await page.evaluate(() => (window.__maxReload = 0));
  await page.keyboard.press("KeyR");
  await reloadDone(page);
  const partial = { maxReload: await page.evaluate(() => window.__maxReload), rifle: await rifle(page), mag: (await gun(page)).mag[0] };

  // ---- empty it: hold the trigger until the magazine runs dry, then a dry trigger
  await page.mouse.down();
  await page.waitForFunction(() => window.__echo.gun().mag[0] === 0, null, { timeout: 20000, polling: 30 }).catch(() => {});
  await page.mouse.up();
  await page.waitForTimeout(300);
  const emptied = { rifle: await rifle(page), played: await played(page) };
  await page.evaluate(() => (window.__maxReload = 0));
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
  await reloadDone(page);
  await page.waitForTimeout(1500); // the bolt-release cue lands just before the ammo; the magazine settles
  const empty = { maxReload: await page.evaluate(() => window.__maxReload), rifle: await rifle(page), played: await played(page), mag: (await gun(page)).mag[0] };
  await page.close();

  // ---- no models: the box carbine, the drawn sounds, the reload still works
  const plain = await open("&models=0");
  await plain.waitForTimeout(500);
  await plain.mouse.down();
  await plain.waitForTimeout(60);
  await plain.mouse.up();
  await plain.waitForTimeout(300);
  await plain.keyboard.press("KeyR");
  await reloadDone(plain);
  const boxes = { rifle: await rifle(plain), mag: (await gun(plain)).mag[0] };

  const n = (o, k) => o[k] ?? 0;
  const checks = {
    rifleLoads: loaded.rifle.animated && loaded.rifle.flashImages === 2,
    eightSounds: loaded.samples.ready.length === 8 && loaded.samples.failed.length === 0,
    // a 60 ms tap can fire twice on a slow page (an auto gun, two input ticks): judge against what was fired
    everyShotAnimatedAndHeard: fired >= 5 && n(afterShots.rifle.clips, "Fire") === fired && n(afterShots.played, "rifle/shot") === fired,
    // the timer is read once a frame (~10 fps here), so the first reading is up to a few ticks into the reload
    partialReloadTime: partial.maxReload <= 1.6 + 1e-6 && partial.maxReload > 1.6 - 0.25 && n(partial.rifle.clips, "Reload") === 1 && partial.mag === 25,
    lastRoundLocksBolt: n(emptied.rifle.clips, "FireLast") === 1 && n(emptied.played, "rifle/bolt-locks-open") === 1,
    emptyReloadTime: empty.maxReload <= 2.1 + 1e-6 && empty.maxReload > 2.1 - 0.25 && empty.maxReload - partial.maxReload > 0.35 && n(empty.rifle.clips, "ReloadEmpty") === 1 && n(empty.rifle.clips, "DryFire") === 1 && empty.mag === 25,
    emptyReloadSounds: ["magazine-out", "magazine-in"].every((s) => n(empty.played, `rifle/${s}`) === 2) && ["handle-pull", "bolt-release", "empty-click"].every((s) => n(empty.played, `rifle/${s}`) === 1),
    magazinesDrop: empty.rifle.magsDropped === 2 && empty.rifle.magsLying === 2,
    casesLand: n(empty.played, "rifle/case-hits-ground") > 0,
    noModelsStillReloads: !boxes.rifle.animated && boxes.mag === 25 && Object.keys(boxes.rifle.clips).length === 0,
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ loaded: { ...loaded.rifle, ready: loaded.samples.ready.length, failed: loaded.samples.failed }, fired, afterShots, partial, emptied: emptied.rifle.clips, empty, boxes, errors: errors.slice(0, 5) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
