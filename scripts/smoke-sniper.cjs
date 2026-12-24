// Sniper smoke (2026-12-24 playtest): the Longline on the range. The scope comes up; a quick-scope (aim, shoot, let go at once) hands the arms'
// aimed bolt clip to its hip twin, so the bolt is never worked in the middle of the screen once the scope picture
// goes; held aim keeps the scope up through the bolt. Needs `npm run build` and a preview on :4173. Runs on Low.
// Usage: node scripts/smoke-sniper.cjs [screenshot-dir]
const { chromium } = require("playwright");

(async () => {
  const shots = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("http://localhost:4173/?quality=low&mode=range&shake=0");
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  await page.click(".overlay", { position: { x: 800, y: 300 } });
  await page.waitForFunction(() => window.__echo.playing && !!window.__echo.state(), null, { timeout: 25000 });
  for (let i = 0; i < 5; i++) {
    if ((await page.evaluate(() => window.__echo.weapon().held)) === "longline") break;
    await page.keyboard.press("KeyT");
    await page.waitForTimeout(1500);
  }
  await page.waitForFunction(() => window.__echo.guns().arms.armed === "longline", null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2000);
  // every predicted tick's aim, from the local player's gun (30 a second)
  await page.evaluate(() => {
    window.__ads = [];
    window.__echo.onFrame(() => {
      const g = window.__echo.gun();
      const a = window.__echo.guns().arms;
      window.__ads.push({ ads: g ? g.ads : 0, move: a.move, swaps: a.swaps, scope: window.__echo.weapon().scopeShown, mag: g ? g.mag[g.slot] : 0 });
    });
  });

  // ---- 1: scope up (its speed, 0.2 s, is the sim's and unit-tested; here: it comes up and shows)
  await page.mouse.down({ button: "right" });
  await page.waitForFunction(() => window.__echo.gun().ads >= 1, null, { timeout: 5000 });
  await page.waitForTimeout(400);
  const scopeUp = await page.evaluate(() => window.__echo.weapon().scopeShown);
  // ---- 2: held aim, shoot: the scope stays up through the bolt
  const s0 = await page.evaluate(() => window.__ads.length);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
  await page.waitForTimeout(1400);
  const held = await page.evaluate((f) => window.__ads.slice(f), s0);
  // ---- 3: quick-scope: shoot and let go of the aim at once
  await page.waitForTimeout(500);
  const swaps0 = await page.evaluate(() => window.__echo.guns().arms.swaps);
  const q0 = await page.evaluate(() => window.__ads.length);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
  await page.mouse.up({ button: "right" });
  await page.waitForFunction(() => window.__echo.gun().ads === 0, null, { timeout: 5000 }).catch(() => {});
  if (shots) await page.screenshot({ path: `${shots}/quickscope.png` });
  await page.waitForTimeout(800);
  const quick = await page.evaluate((f) => window.__ads.slice(f), q0);
  const { swaps: swaps1, lastSwap } = await page.evaluate(() => window.__echo.guns().arms);

  const info = {
    scopeUp,
    heldMoves: [...new Set(held.map((f) => f.move))],
    heldScopeAlways: held.length > 0 && held.every((f) => f.scope),
    heldShot: held.length ? held[0].mag - held[held.length - 1].mag : 0,
    quickMoves: [...new Set(quick.map((f) => f.move))],
    swaps: swaps1 - swaps0,
    lastSwap, // read from the arms: at a few fps the hip clip can come and go between two frames
    aimedWhileScopeDown: quick.filter((f) => !f.scope && (f.move === "AimFire" || f.move === "AimFireLast")).length,
    fps: held.length / 1.48,
  };
  const checks = {
    scopeUp: info.scopeUp,
    heldKeepsScope: info.heldScopeAlways && info.heldShot === 1,
    quickHandsOver: info.swaps >= 1 && info.lastSwap === "Fire",
    noAimedBoltMidScreen: info.aimedWhileScopeDown <= 1, // at most the frame the scope went (the handover is the next update)
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ info, errors: errors.slice(0, 3) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
