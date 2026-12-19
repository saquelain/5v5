// Headless smoke test: loads the built game, enters, walks forward, checks the sim moved the player.
// Usage: npm run build && npx vite preview --port 4173 (in packages/client), then: node scripts/smoke.cjs [url] [screenshotPath]
const { chromium } = require("playwright");

(async () => {
  const url = process.argv[2] || "http://localhost:4173/";
  const shot = process.argv[3];
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url);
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
  await page.waitForTimeout(400);
  const combat = await page.evaluate(() => window.__echo.combat());
  const gun = await page.evaluate(() => window.__echo.gun());
  await page.keyboard.press("KeyR");
  // Headless renders in software (~10-20 fps) and frames >100 ms are capped, so sim time runs slow: wait generously.
  await page.waitForTimeout(4000);
  const gunAfter = await page.evaluate(() => window.__echo.gun());
  const paused = await page.evaluate(() => !document.querySelector(".overlay").hidden);
  const perf = await page.evaluate(() => window.__echo.perf());
  if (shot) await page.screenshot({ path: shot });
  const moved = Math.hypot(end.x - start.x, end.z - start.z);
  const combatOk = combat.shotsFired >= 4 && combat.hitsShown >= 1 && gunAfter.mag[0] === 25;
  const result = { paused, combat: { shotsFired: combat.shotsFired, hitsShown: combat.hitsShown, magAfterBurst: gun.mag[0], magAfterReload: gunAfter.mag[0], reserve: gunAfter.reserve[0] }, moved: +moved.toFixed(2), start: [start.x, start.z].map((v) => +v.toFixed(2)), end: [end.x, end.y, end.z].map((v) => +v.toFixed(2)), zone: end.zone, correction: end.correction, perf, errors };
  console.log(JSON.stringify(result, null, 1));
  await browser.close();
  const ok = moved > 3 && errors.length === 0 && end.correction < 0.01 && combatOk;
  console.log(ok ? "SMOKE OK" : "SMOKE FAIL");
  process.exit(ok ? 0 : 1);
})();
