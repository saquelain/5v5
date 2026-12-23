// Headless check of the High look (B16a). Gameplay is checked by smoke.cjs on Low; this checks only what High adds:
// it builds (baked AO mesh, post chain, light shafts, yard lamps) with no page errors; a Power Failure fades to full
// dark and HOLDS there (a pre-B16a bug sent it 1 → 0.9 → 1 every frame); switching to Low at runtime (what the
// automatic drop does) removes the post chain; ?quality=low starts on Low without baking the High mesh at all.
// B16b: firing on High makes tracers, particles and casings, and the effect pools empty again afterwards.
// Usage: npm run build && npx vite preview --port 4173 (in packages/client), then: node scripts/smoke-look.cjs [url] [shotPrefix]
const { chromium } = require("playwright");

(async () => {
  const url = process.argv[2] || "http://localhost:4173/";
  const sep = url.includes("?") ? "&" : "?";
  const shot = process.argv[3];
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors = [];
  const open = async (q) => {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(`${url}${sep}bots=easy&quality=${q}`);
    await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
    await page.click(".overlay", { position: { x: 900, y: 270 } }); // the backdrop, right of the menu panel
    await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {}); // B9a: the click takes the seat
    await page.evaluate(() => {
      window.__echo.devShield();
      window.__echo.devHoldBots(true);
      // the yard: a lamp-lit wall, a crate, sky
      window.__echo.devPhoto({ x: -19, y: 1.7, z: -19, yaw: 0.785, pitch: 0.12 });
    });
    await page.waitForTimeout(1500);
    return page;
  };

  const page = await open("high");
  const high = await page.evaluate(() => window.__echo.look());
  if (shot) await page.screenshot({ path: `${shot}-high.png` });
  // B16b: a burst of fire on High makes tracers, sparks/smoke and casings (and the pools empty again after)
  const fx0 = await page.evaluate(() => window.__echo.fx());
  // B11a: aim level, whatever the click did to the view: level shots hit the yard's walls (impacts, sparks)
  await page.evaluate(() => window.__echo.setLook(window.__echo.state().yaw, 0));
  await page.mouse.down();
  await page.waitForTimeout(1200);
  await page.mouse.up();
  const fx1 = await page.evaluate(() => window.__echo.fx());
  // effect time is frame time (capped per frame): at High's ~2 fps headless wait for the pools to empty (LESSONS 27)
  await page.waitForFunction(() => { const f = window.__echo.fx(); return f.glow === 0 && f.smoke === 0 && f.tracers === 0; }, null, { timeout: 30000, polling: 200 }).catch(() => {});
  const fx2 = await page.evaluate(() => window.__echo.fx());
  const combatFx = { tracers: fx1.tracersShown - fx0.tracersShown, spawned: fx1.spawned - fx0.spawned, casings: fx1.casings - fx0.casings, shotFrames: fx1.shotFrames - fx0.shotFrames, flashFrames: fx1.flashFrames - fx0.flashFrames, settled: { glow: fx2.glow, smoke: fx2.smoke, tracers: fx2.tracers } };
  await page.evaluate(() => window.__echo.devEvent("power"));
  await page.waitForFunction(() => window.__echo.match().event.phase === "active", null, { timeout: 5000 });
  await page.waitForFunction(() => window.__echo.match().darkness === 1, null, { timeout: 8000 }).catch(() => {});
  const held = [];
  for (let i = 0; i < 6; i++) {
    held.push(await page.evaluate(() => window.__echo.match().darkness));
    await page.waitForTimeout(250);
  }
  const flashlight = await page.evaluate(() => window.__echo.match().flashlight);
  if (shot) await page.screenshot({ path: `${shot}-power.png` });
  await page.evaluate(() => window.__echo.devQuality("low"));
  await page.waitForTimeout(800);
  const switched = await page.evaluate(() => window.__echo.look());
  await page.close();

  const lowPage = await open("low");
  const low = await lowPage.evaluate(() => window.__echo.look());
  if (shot) await lowPage.screenshot({ path: `${shot}-low.png` });
  await lowPage.close();
  await browser.close();

  const checks = {
    highBuilt: high.quality === "high" && high.post === true && high.mapVertices > 20000 && high.bakeMs < 3000,
    atmosphere: high.shafts >= 4 && high.sconces >= 8,
    powerHolds: held.every((d) => d === 1),
    flashlightOn: flashlight > 15,
    muzzleFlash: combatFx.shotFrames >= 1 && combatFx.flashFrames === combatFx.shotFrames, // every frame with a shot draws it
    combatFx: combatFx.tracers >= 3 && combatFx.spawned >= 20 && combatFx.casings >= 2 /* my own shots (tracers also count others') */ && combatFx.settled.glow === 0 && combatFx.settled.smoke === 0 && combatFx.settled.tracers === 0,
    switchedToLow: switched.quality === "low" && switched.post === false,
    lowStart: low.quality === "low" && low.post === false && low.mapVertices === 0, // Low never bakes the High mesh
    noErrors: errors.length === 0,
  };
  const failed = Object.keys(checks).filter((k) => !checks[k]);
  console.log(JSON.stringify({ high, combatFx, held, flashlight, switched, low, errors }, null, 2));
  if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
  console.log(failed.length ? "LOOK SMOKE FAIL" : "LOOK SMOKE OK");
  process.exit(failed.length ? 1 : 0);
})();
