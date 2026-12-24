// B14a map pick smoke: DEAD CITY loads from ?map= (menu kicker, enter button, map row), the worker really runs it,
// its three levels are named places you can stand on, you can walk it, the Tab board and the results work; a pick
// on the map row is remembered and reloads into that map; training and the range stay on the Blacksite. B14b: the
// user's 13 props are drawn (80 copies) and their boxes hidden; with ?models=0 the boxes stay.
// Needs `npm run build` and a preview on :4173. Runs on Low (shots: Low and High).
// Usage: node scripts/smoke-map.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const ready = () => page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  const mp = () => page.evaluate(() => window.__echo.map());
  const welcomed = () => page.waitForFunction(() => window.__echo.map().welcome !== "", null, { timeout: 15000 }).catch(() => {});

  // ---- DEAD CITY from the URL
  await page.goto("http://localhost:4173/?quality=low&bots=easy&map=deadcity");
  await ready();
  await welcomed();
  const menu = await mp();
  await page.waitForFunction(() => (window.__echo.models().props || { drawn: [] }).drawn.length === 13, null, { timeout: 30000 }).catch(() => {});
  const props = await page.evaluate(() => window.__echo.models().props);
  if (shot) await page.screenshot({ path: `${shot}-menu.png` });

  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => window.__echo.devHoldBots(true));
  await page.waitForTimeout(400);
  const spawn = await page.evaluate(() => window.__echo.state());

  // walk forward for a second on the desert street
  await page.keyboard.down("KeyW");
  // until 3.2 m walked, at most 4 s (a fixed 1 s gave 2.6 m once B10c's character files decoded alongside: LESSONS 27)
  await page.waitForFunction((p0) => { const s = window.__echo.state(); return Math.hypot(s.x - p0.x, s.z - p0.z) > 3.2; }, spawn, { timeout: 4000, polling: 50 }).catch(() => {});
  await page.keyboard.up("KeyW");
  const walked = await page.evaluate(() => window.__echo.state());

  // stand on each level and read the zone (the sim's own zoneAt)
  const places = [
    ["Covered Bazaar", 0, 0.05, -24],
    ["Covered Bazaar Roof", 0, 4.05, -20],
    ["Cisterns", -6, -3.35, 2],
    ["Clock Plaza", 6, 0.05, 6],
    ["Old Hotel", 24, 0.05, 0],
  ];
  const zones = {};
  for (const [name, x, y, z] of places) {
    await page.evaluate(([x, y, z]) => window.__echo.devTeleport(x, y, z), [x, y, z]);
    await page.waitForTimeout(500);
    const s = await page.evaluate(() => window.__echo.state());
    zones[name] = { zone: s.zone, y: +s.y.toFixed(2), onGround: s.onGround };
  }
  // the Tab board names the map
  await page.keyboard.down("Tab");
  await page.waitForTimeout(300);
  const board = (await mp()).board;
  await page.keyboard.up("Tab");

  if (shot) {
    const cams = {
      plaza: { x: 14, y: 4.5, z: -14, yaw: Math.PI * 0.75, pitch: -0.12 },
      roofs: { x: 30, y: 6, z: -8, yaw: Math.PI / 2, pitch: -0.1 },
      yard: { x: -34, y: 5.5, z: -34, yaw: -Math.PI * 0.75, pitch: -0.15 },
      cisterns: { x: 8, y: -1.8, z: 8, yaw: Math.PI * 0.25, pitch: -0.08 },
    };
    for (const q of ["low", "high"]) {
      await page.evaluate((q) => window.__echo.devQuality(q), q);
      await page.waitForTimeout(q === "high" ? 2500 : 300);
      for (const [k, cam] of Object.entries(cams)) {
        await page.evaluate((c) => window.__echo.devPhoto(c), cam);
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${shot}-${q}-${k}.png` });
      }
    }
    await page.evaluate(() => window.__echo.devPhoto(null));
    await page.evaluate(() => window.__echo.devQuality("low"));
  }

  // play to the end: results come up
  await page.evaluate(() => window.__echo.devEndMatch());
  await page.waitForFunction(() => window.__echo.match() && window.__echo.match().over, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(800);
  const over = await page.evaluate(() => window.__echo.match().over);
  const resultsShown = await page.evaluate(() => !!document.querySelector(".results") && !document.querySelector(".results").hidden);
  if (shot) await page.screenshot({ path: `${shot}-results.png` });

  // ---- a pick on the map row: remembered, and the next plain visit opens it
  await page.goto("http://localhost:4173/?quality=low&bots=easy");
  await ready();
  await welcomed();
  const remembered = await mp(); // DEAD CITY was never picked here, only opened by URL: still the Blacksite
  await page.click('.maps .mp[data-id="deadcity"]');
  await page.waitForURL(/map=deadcity/, { timeout: 15000 }).catch(() => {});
  await ready();
  await welcomed();
  const picked = await mp();
  const stored = await page.evaluate(() => localStorage.getItem("echo.map"));
  await page.goto("http://localhost:4173/?quality=low&bots=easy");
  await ready();
  await welcomed();
  const plain = await mp();

  // ---- training and the range: always the Blacksite (the dummies are built there), no map row
  const forced = {};
  for (const mode of ["range", "tutorial"]) {
    await page.goto(`http://localhost:4173/?quality=low&map=deadcity&mode=${mode}`);
    await ready();
    await welcomed();
    forced[mode] = await mp();
    forced[mode].props = await page.evaluate(() => window.__echo.models().props);
  }
  // models off: the boxes stay
  await page.goto("http://localhost:4173/?quality=low&map=deadcity&models=0");
  await ready();
  await page.waitForTimeout(1500);
  const bare = await page.evaluate(() => window.__echo.models().props);

  const checks = {
    urlOpensDeadCity: menu.id === "deadcity" && menu.theme === "desert" && menu.welcome === "DEAD CITY",
    menuNamesIt: menu.kicker === "DEAD CITY" && menu.enter === "ENTER DEAD CITY",
    mapRow: menu.rowShown && menu.row.join(",") === "blacksite,deadcity*",
    spawnInCourtyard: ["Caravan Yard", "Palm Court", "Well Court", "Kiln Yard"].includes(spawn.zone),
    walks: Math.hypot(walked.x - spawn.x, walked.z - spawn.z) > 3,
    threeLevels: Object.entries(zones).every(([n, v]) => v.zone === n && v.onGround),
    boardNamesIt: /^DEAD CITY · FIRST TO \d+$/.test(board),
    results: over && resultsShown,
    urlIsNotRemembered: remembered.id === "blacksite",
    pickReloads: picked.id === "deadcity" && picked.welcome === "DEAD CITY" && stored === "deadcity",
    pickRemembered: plain.id === "deadcity" && plain.row.join(",") === "blacksite,deadcity*",
    rangeOnBlacksite: forced.range.id === "blacksite" && forced.range.welcome === "THE BLACKSITE" && !forced.range.rowShown,
    trainingOnBlacksite: forced.tutorial.id === "blacksite" && forced.tutorial.welcome === "THE BLACKSITE" && !forced.tutorial.rowShown,
    propsDrawn: !!props && props.drawn.length === 13 && props.copies === 80 && props.boxesHidden === 13,
    noPropsOnBlacksite: forced.range.props === null && forced.tutorial.props === null,
    noModelsKeepsBoxes: !!bare && bare.drawn.length === 0 && bare.boxesHidden === 0,
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ props, bare, menu, spawn: { x: spawn.x, z: spawn.z, zone: spawn.zone }, walked: { x: walked.x, z: walked.z }, zones, board, over, resultsShown, remembered: remembered.id, picked, stored, plain: plain.id, forced: { range: forced.range.welcome, tutorial: forced.tutorial.welcome }, errors: errors.slice(0, 5) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
