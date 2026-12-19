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
  const perf = await page.evaluate(() => window.__echo.perf());
  if (shot) await page.screenshot({ path: shot });
  const moved = Math.hypot(end.x - start.x, end.z - start.z);
  const result = { moved: +moved.toFixed(2), start: [start.x, start.z].map((v) => +v.toFixed(2)), end: [end.x, end.y, end.z].map((v) => +v.toFixed(2)), zone: end.zone, correction: end.correction, perf, errors };
  console.log(JSON.stringify(result, null, 1));
  await browser.close();
  const ok = moved > 3 && errors.length === 0 && end.correction < 0.01;
  console.log(ok ? "SMOKE OK" : "SMOKE FAIL");
  process.exit(ok ? 0 : 1);
})();
