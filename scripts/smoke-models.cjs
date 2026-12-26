// B16d models smoke: the user's models load and replace the box placeholders. On the range all five guns are
// models and each one you switch to is drawn; a match loads only your loadout's guns (R1: the core, terminal and
// door models went with their systems); with the rifle file blocked the game still runs on its box gun. Needs `npm run build` and a preview on :4173. Runs on Low.
// Usage: node scripts/smoke-models.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  let page = await ctx.newPage();
  const errors = [];
  const watch = (p) => {
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  };
  watch(page);
  const ready = () => page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  const enter = async () => {
    await page.click(".overlay", { position: { x: 1100, y: 400 } });
    await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
  };
  const models = () => page.evaluate(() => window.__echo.models());

  // ---- the range: five gun models; T and 2 switch, and the gun drawn is a model
  await page.goto("http://localhost:4173/?quality=low&mode=range");
  await ready();
  await enter();
  // B16f: a gun's files load once it is in your loadout: the carbine and the Sidewinder first, each T brings the next
  await page.waitForFunction(() => window.__echo.models().realGuns.length === 2, null, { timeout: 30000 }).catch(() => {});
  const first = await models();
  const held = [];
  const heldReal = async () => {
    const h = (await page.evaluate(() => window.__echo.weapon())).held;
    await page.waitForFunction((g) => window.__echo.models().realGuns.includes(g), h, { timeout: 20000, polling: 100 }).catch(() => {});
    held.push(h);
  };
  for (let k = 0; k < 4; k++) {
    await heldReal();
    await page.keyboard.press("KeyT");
    await page.waitForTimeout(600);
  }
  await page.keyboard.press("Digit2");
  await page.waitForTimeout(800);
  await heldReal();
  const range = await models();
  if (shot) await page.screenshot({ path: `${shot}-range.png` });

  // ---- a match: only the loadout's guns are fetched
  await page.goto("http://localhost:4173/?quality=low&bots=easy");
  await ready();
  await enter();
  await page.evaluate(() => {
    window.__echo.devHoldBots(true);
    window.__echo.devShield();
  });
  await page.waitForFunction(() => window.__echo.models().realGuns.length === 2, null, { timeout: 30000 }).catch(() => {});
  const match = await models();

  // ---- the rifle file blocked: the box gun stays, the game runs
  await page.close();
  page = await ctx.newPage();
  const netErrors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && (/Failed to load resource/.test(m.text()) ? netErrors.push(m.text()) : errors.push(m.text())));
  await page.route("**/models/rifle.glb", (r) => r.abort());
  await page.goto("http://localhost:4173/?quality=low&bots=easy");
  await ready();
  await enter();
  await page.waitForFunction(() => window.__echo.models().failed.includes("rifle"), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const blocked = await models();
  const blockedPlaying = await page.evaluate(() => window.__echo.playing && window.__echo.state().alive !== false);

  const checks = {
    allFilesLoad: ["rifle", "rifle-case", "rifle-magazine", "pistol", "pistol-case", "pistol-magazine"].every((n) => match.loaded.includes(n)) && match.failed.length === 0,
    noOldModels: !["terminal", "datacore", "blastdoor", "ghost", "spectre", "wraith"].some((n) => match.requested.includes(n)),
    // B16f: a match with the carbine and the Sidewinder never fetches the other three guns
    onlyLoadoutGuns: ["smg", "shotgun", "sniper"].every((n) => !match.requested.includes(n)) && first.realGuns.length === 2,
    fiveGunModels: range.realGuns.length === 5 && ["smg", "smg-case", "smg-magazine", "shotgun", "shotgun-shell", "sniper", "sniper-case", "sniper-magazine"].every((n) => range.loaded.includes(n)),
    switchesDrawModels: new Set(held).size === 5 && held.every((h) => range.realGuns.includes(h)),
    blockedFileKeepsBoxes: blocked.failed.includes("rifle") && !blocked.realGuns.includes("carbine") && blockedPlaying,
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ range, held, match, blocked: { failed: blocked.failed, realGuns: blocked.realGuns, playing: blockedPlaying }, netErrors: netErrors.length, errors: errors.slice(0, 5) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
