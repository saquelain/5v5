// B12 map events smoke: Core Surge (the bonus core, its marker and feed lines, gone when the surge ends untouched)
// and Vent Purge (the haze, the gas hurts you in the tunnels and not outside, the banner tells you, all clear after).
// Each is forced through the dev hook (it starts 1 s later). Needs `npm run build` and a preview on :4173. Runs on Low.
// Usage: node scripts/smoke-events.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("http://localhost:4173/?quality=low&bots=easy");
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => window.__echo.devHoldBots(true));
  const m = () => page.evaluate(() => window.__echo.match());
  const me = () => page.evaluate(() => window.__echo.combat().me);
  const phase = (ph, ms) => page.waitForFunction((p) => window.__echo.match().event.phase === p, ph, { timeout: ms }).catch(() => {});

  // ---- Core Surge (bots hold still and hold fire, so no shield: the gas below must be able to hurt us): stand at the reactor's south side facing north, toward the bonus core's spot (-6.5, 0, 0)
  await page.evaluate(() => {
    window.__echo.devTeleport(-6.5, 0.05, 8);
    window.__echo.setLook(0, -0.1);
  });
  await page.evaluate(() => window.__echo.devEvent("surge"));
  await phase("active", 5000);
  await page.waitForFunction(() => window.__echo.match().cores.some((c) => c.bonus), null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(600);
  const s1 = await m();
  if (shot) await page.screenshot({ path: `${shot}-surge.png` });
  const bonus = s1.cores.find((c) => c.bonus);
  await phase("done", 90000);
  await page.waitForTimeout(500);
  const s2 = await m();
  const surge = {
    banner: s1.banner,
    bonus: bonus ? [bonus.x, bonus.y, bonus.z] : null,
    labels: s1.markerLabels,
    feedDuring: s1.feedText,
    after: { bonusLeft: s2.cores.some((c) => c.bonus), feed: s2.feedText, banner: s2.banner },
  };

  // ---- Vent Purge: stand in the North Tunnel (-6, 0, -33)
  await page.evaluate(() => window.__echo.devTeleport(-6, 0.05, -33));
  await page.evaluate(() => window.__echo.setLook(Math.PI / 2, 0));
  await page.waitForFunction(() => !window.__echo.combat().me.protected, null, { timeout: 6000 }).catch(() => {});
  const hp0 = (await me()).hp;
  await page.evaluate(() => window.__echo.devEvent("vent"));
  await phase("active", 5000);
  await page.waitForFunction((h) => window.__echo.combat().me.hp <= h - 15, hp0, { timeout: 8000 }).catch(() => {});
  const v1 = await m();
  const hp1 = (await me()).hp;
  if (shot) await page.screenshot({ path: `${shot}-vent.png` });
  await page.waitForTimeout(1200);
  if (shot) await page.screenshot({ path: `${shot}-vent2.png` });
  // out of the tunnel, into the Security Checkpoint: no more damage
  await page.evaluate(() => window.__echo.devTeleport(0, 0.05, -17));
  await page.waitForTimeout(800);
  const hpOut = (await me()).hp;
  await page.waitForTimeout(2000);
  const hpOut2 = (await me()).hp;
  const v2 = await m();
  // the end's feed line shows for a few seconds: catch it as it comes, then wait for the haze to clear
  const clearLine = await page
    .waitForFunction(() => { const f = window.__echo.match().feedText; return f.includes("VENTS CLEAR") ? f : false; }, null, { timeout: 60000, polling: 100 })
    .then((h) => h.jsonValue())
    .catch(() => "");
  await page.waitForFunction(() => !window.__echo.match().ventShown, null, { timeout: 8000 }).catch(() => {});
  const v3 = await m();
  const vent = { hp0, hp1, hpOut, hpOut2, bannerIn: v1.banner, bannerOut: v2.banner, hazeDuring: v1.ventShown, hazeAfter: v3.ventShown, feed: clearLine, phaseAfter: v3.event.phase };

  const checks = {
    surgeBanner: surge.banner.includes("CORE SURGE"),
    bonusAtCentre: !!bonus && Math.hypot(bonus.x + 6.5, bonus.z) < 0.1,
    bonusMarker: surge.labels.some((l) => l.includes("BONUS CORE")),
    bonusFeed: surge.feedDuring.includes("BONUS CORE IN THE REACTOR"),
    bonusFades: !surge.after.bonusLeft && surge.after.feed.includes("BONUS CORE FADED") && surge.after.banner === "",
    ventHurts: hp1 <= hp0 - 15 && hp1 > 0,
    ventBanner: vent.bannerIn.includes("VENT PURGE") && vent.bannerIn.includes("IN THE GAS"),
    ventHaze: vent.hazeDuring && !vent.hazeAfter,
    outsideSafe: hpOut2 === hpOut && hpOut > 0 && !vent.bannerOut.includes("IN THE GAS"),
    ventClear: vent.feed.includes("VENTS CLEAR") && vent.phaseAfter === "done",
    noErrors: errors.length === 0,
  };
  const failed = Object.keys(checks).filter((k) => !checks[k]);
  console.log(JSON.stringify({ surge, vent, checks, errors }, null, 1));
  if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
  console.log(failed.length ? "EVENTS SMOKE FAIL" : "EVENTS SMOKE OK");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
