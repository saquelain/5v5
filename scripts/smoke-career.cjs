// B13b career smoke: weapon mastery and daily challenges. A save seeded just short (carbine 95 points, today's
// challenges one kill from done); one headshot kill (the offline dev hook, through the real damage path) and the
// match's end: the carbine reaches rank I, the three challenges finish and pay, the results say so, a reload keeps
// it; a save from an old day shows today's fresh three. Needs `npm run build` and a preview on :4173. Runs on Low.
// Usage: node scripts/smoke-career.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const ready = () => page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  const pr = () => page.evaluate(() => window.__echo.progress());
  const seed = (save) => page.evaluate((s) => localStorage.setItem("echo.progress", JSON.stringify(s)), save);
  await page.goto("http://localhost:4173/?quality=low&bots=easy");
  await ready();
  const today = (await pr()).today;
  await seed({ v: 1, xp: 0, matches: 2, wins: 0, trained: true, mastery: { carbine: 95, wasp: 1500 }, daily: { day: today, ids: ["kills", "heads", "matches"], prog: [9, 2, 2], done: [false, false, false] } });
  await page.reload();
  await ready();
  const menu = await pr();
  if (shot) await page.screenshot({ path: `${shot}-menu.png` });

  await page.click(".overlay", { position: { x: 700, y: 650 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => window.__echo.devHoldBots(true));
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__echo.devFrag(true));
  await page.waitForFunction(() => (window.__echo.progress().myKills.weaponKills.carbine ?? 0) >= 1, null, { timeout: 5000 }).catch(() => {});
  const kills = (await pr()).myKills;
  await page.evaluate(() => window.__echo.devEndMatch());
  await page.waitForFunction(() => window.__echo.match().results && window.__echo.progress().xpText !== "", null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1800);
  const res = await pr();
  if (shot) await page.screenshot({ path: `${shot}-results.png` });
  const panelFits = await page.evaluate(() => { const r = document.querySelector(".results .panel").getBoundingClientRect(); const a = document.querySelector(".results .play.again").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, again: [a.top, a.bottom], vh: innerHeight }; });

  await page.reload();
  await ready();
  const kept = await pr();

  await seed({ ...kept, daily: { day: "2000-01-01", ids: ["kills", "heads", "matches"], prog: [9, 2, 2], done: [true, true, true] } });
  await page.reload();
  await ready();
  const newDay = await pr();

  const badge = (p, w) => (p.badges.find((x) => x.startsWith(w + ":")) || "").split(":")[1];
  const checks = {
    menuDaily: menu.dailyText.includes("DAILY CHALLENGES") && menu.dailyText.includes("Get 10 kills") && menu.dailyText.includes("9 / 10"),
    menuBadges: badge(menu, "carbine") === "MASTERY —" && badge(menu, "wasp") === "MASTERY V",
    killCounted: kills.weaponKills.carbine === 1 && kills.heads === 1 && kills.weaponHeads.carbine === 1,
    masteryRankUp: res.mastery.carbine === 95 + 15 && res.xpText.includes("MASTERY +100") && res.xpText.includes("K-7 CARBINE RANK UP · MASTERY I"),
    challengesPaid: res.daily.done.every(Boolean) && res.xpText.includes("CHALLENGES +550") && res.last.lines.some((l) => l.label === "CHALLENGE: GET 10 KILLS" && l.xp === 200) && res.xpText.includes("✓ Get 3 headshot kills 3/3"),
    xpAddsUp: res.xp === res.last.total && res.last.total === res.last.lines.reduce((a, l) => a + l.xp, 0),
    playAgainInView: panelFits.again[0] >= 0 && panelFits.again[1] <= panelFits.vh, // on a 720 px screen too
    keptAfterReload: kept.mastery.carbine === 110 && badge(kept, "carbine") === "MASTERY I" && kept.dailyText.includes("DONE"),
    newDayFresh: newDay.dailyText.includes("0 / ") && !newDay.dailyText.includes("DONE"),
    noErrors: errors.length === 0,
  };
  const failed = Object.keys(checks).filter((k) => !checks[k]);
  console.log(JSON.stringify({ menu: { daily: menu.dailyText, badges: menu.badges }, kills, res: { xp: res.xp, mastery: res.mastery, daily: res.daily, text: res.xpText }, panelFits, kept: { badges: kept.badges, daily: kept.dailyText }, newDay: newDay.dailyText, checks, errors }, null, 1));
  if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
  console.log(failed.length ? "CAREER SMOKE FAIL" : "CAREER SMOKE OK");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
