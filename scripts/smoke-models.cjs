// B16d models smoke: the user's models load and replace the box placeholders. On the range all five guns are
// models and each one you switch to is drawn; in a Blacksite match the three terminal consoles, the cores on the
// floor and all twelve lockdown doors use their models, and a sealed door shows; a terminal console is solid
// (walking into its screen stops you); on DEAD CITY the consoles are models too; with the terminal file blocked
// the game still runs on its boxes. Needs `npm run build` and a preview on :4173. Runs on Low.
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

  // ---- a Blacksite match: consoles, cores, doors
  await page.goto("http://localhost:4173/?quality=low&bots=easy");
  await ready();
  await enter();
  await page.evaluate(() => {
    window.__echo.devHoldBots(true);
    window.__echo.devShield();
  });
  await page.waitForFunction(() => { const m = window.__echo.models(); return m.terminals === 3 && m.doors === 12 && m.cores > 0 && m.realGuns.length === 2; }, null, { timeout: 30000 }).catch(() => {});
  const match = await models();
  await page.evaluate(() => window.__echo.devEvent("lockdown"));
  await page.waitForFunction(() => window.__echo.match().doorsShown > 0, null, { timeout: 25000 }).catch(() => {});
  const sealed = await page.evaluate(() => window.__echo.match().doorsShown);

  // the Reactor Floor console (x 5.40..6.63, faces +X): walk into its screen from 2 m out for 1.5 s
  await page.evaluate(() => window.__echo.devTeleport(8.6, 0, 0));
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__echo.setLook(Math.PI / 2, 0));
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1500);
  await page.keyboard.up("KeyW");
  const atConsole = await page.evaluate(() => window.__echo.state());
  if (shot) await page.screenshot({ path: `${shot}-console.png` });

  // ---- DEAD CITY: its consoles are models too
  await page.goto("http://localhost:4173/?quality=low&bots=easy&map=deadcity");
  await ready();
  await enter();
  await page.waitForFunction(() => window.__echo.models().terminals === 3, null, { timeout: 30000 }).catch(() => {});
  const city = await models();

  // ---- the terminal file blocked: boxes stay, the game runs
  await page.close();
  page = await ctx.newPage();
  const netErrors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && (/Failed to load resource/.test(m.text()) ? netErrors.push(m.text()) : errors.push(m.text())));
  await page.route("**/models/terminal.glb", (r) => r.abort());
  await page.goto("http://localhost:4173/?quality=low&bots=easy");
  await ready();
  await enter();
  await page.waitForFunction(() => window.__echo.models().failed.includes("terminal"), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const blocked = await models();
  const blockedPlaying = await page.evaluate(() => window.__echo.playing && window.__echo.state().alive !== false);

  const checks = {
    allFilesLoad: ["rifle", "rifle-case", "rifle-magazine", "pistol", "pistol-case", "pistol-magazine", "terminal", "datacore", "blastdoor"].every((n) => match.loaded.includes(n)) && match.failed.length === 0,
    // B16f: a match with the carbine and the Sidewinder never fetches the other three guns
    onlyLoadoutGuns: ["smg", "shotgun", "sniper"].every((n) => !match.requested.includes(n)) && first.realGuns.length === 2,
    fiveGunModels: range.realGuns.length === 5 && ["smg", "smg-case", "smg-magazine", "shotgun", "shotgun-shell", "sniper", "sniper-case", "sniper-magazine"].every((n) => range.loaded.includes(n)),
    switchesDrawModels: new Set(held).size === 5 && held.every((h) => range.realGuns.includes(h)),
    consolesAreModels: match.terminals === 3,
    coresAreModels: match.cores > 0 && match.cores === match.coresShown,
    doorsAreModels: match.doors === 12,
    lockdownShows: sealed > 0,
    consoleIsSolid: atConsole.x > 6.63 + 0.2 && atConsole.x < 7.6,
    deadCityConsoles: city.terminals === 3 && city.failed.length === 0,
    blockedFileKeepsBoxes: blocked.failed.includes("terminal") && blocked.terminals === 0 && blocked.doors === 12 && blockedPlaying,
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ range, held, match, sealed, atConsole: { x: atConsole.x, z: atConsole.z }, city: { terminals: city.terminals, failed: city.failed }, blocked: { failed: blocked.failed, terminals: blocked.terminals, doors: blocked.doors, playing: blockedPlaying }, netErrors: netErrors.length, errors: errors.slice(0, 5) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
