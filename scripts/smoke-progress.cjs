// B13a progression smoke: a fresh profile is level 1 with GHOST, SPECTRE and WRAITH locked (a click says how to open
// them and doesn't pick); a match played to its end gives XP on the results (saved, kept after a reload); crossing
// level 2 opens GHOST; junk in the save is a fresh profile. Needs `npm run build` and a preview on :4173. Runs on Low.
// Usage: node scripts/smoke-progress.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const url = "http://localhost:4173/?quality=low&bots=easy";
  const ready = () => page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  const pr = () => page.evaluate(() => window.__echo.progress());
  const card = (c) => page.evaluate((c) => { const e = document.querySelector(`.chars:not(.loads) .ch[data-c="${c}"]`); return { lock: e.classList.contains("lock"), lk: e.querySelector(".lk").textContent, on: e.classList.contains("on") }; }, c);
  const blurb = () => page.evaluate(() => document.querySelector(".chars:not(.loads) .chb").textContent);
  /** Enter, end the match at once, wait for the results with their XP strip. */
  async function playToEnd(name) {
    await page.click(".overlay", { position: { x: 1100, y: 400 } });
    await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => window.__echo.devHoldBots(true));
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.__echo.devEndMatch());
    await page.waitForFunction(() => window.__echo.match().results && window.__echo.progress().xpText !== "", null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1800); // the bar fills
    if (shot) await page.screenshot({ path: `${shot}-${name}.png` });
    return pr();
  }

  await page.goto(url);
  await ready();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await ready();
  const fresh = await pr();
  const ghost0 = await card("ghost");
  const wraith0 = await card("wraith");
  await page.click('.ch[data-c="ghost"]');
  await page.waitForTimeout(200);
  const lockedClick = { picked: (await pr()).picked, blurb: await blurb(), on: (await card("ghost")).on, shook: await page.evaluate(() => document.querySelector('.ch[data-c="ghost"]').classList.contains("nope")) };
  if (shot) await page.screenshot({ path: `${shot}-menu.png` });

  const m1 = await playToEnd("results");
  await page.reload();
  await ready();
  const kept = await pr();

  // just below level 2: the next match opens GHOST
  await page.evaluate(() => localStorage.setItem("echo.progress", JSON.stringify({ v: 1, xp: 450, matches: 3, wins: 1, trained: false })));
  await page.reload();
  await ready();
  const m2 = await playToEnd("levelup");
  const ghost2 = await card("ghost");
  await page.reload();
  await ready();
  await page.click('.ch[data-c="ghost"]');
  await page.waitForTimeout(200);
  const pickedAfter = (await pr()).picked;

  await page.evaluate(() => localStorage.setItem("echo.progress", "{not json"));
  await page.reload();
  await ready();
  const junk = await pr();

  const checks = {
    freshLevel1: fresh.level === 1 && fresh.xp === 0 && fresh.chip.includes("LEVEL 1") && fresh.open.join() === "operative",
    lockedCards: ghost0.lock && ghost0.lk === "LEVEL 2" && wraith0.lock && wraith0.lk === "LEVEL 6",
    lockedClickNoPick: lockedClick.picked === "operative" && !lockedClick.on && lockedClick.shook && lockedClick.blurb.includes("unlocks at level 2"),
    matchXp: m1.xp >= 100 && m1.matches === 1 && !!m1.last && m1.last.total === m1.xp && m1.xpText.includes("MATCH PLAYED +100"),
    savedAfterReload: kept.xp === m1.xp && kept.matches === 1 && kept.chip.includes(`${kept.into} / ${kept.need} XP`),
    levelUp: m2.level === 2 && m2.xp === 450 + m2.last.total && m2.xpText.includes("LEVEL UP") && m2.xpText.includes("UNLOCKED: GHOST"),
    ghostOpens: !ghost2.lock && m2.open.includes("ghost") && pickedAfter === "ghost",
    junkIsFresh: junk.xp === 0 && junk.level === 1,
    noErrors: errors.length === 0,
  };
  const failed = Object.keys(checks).filter((k) => !checks[k]);
  console.log(JSON.stringify({ fresh, ghost0, lockedClick, m1: { xp: m1.xp, text: m1.xpText }, kept: { xp: kept.xp, chip: kept.chip }, m2: { xp: m2.xp, level: m2.level, text: m2.xpText }, ghost2, pickedAfter, junk: { xp: junk.xp }, checks, errors }, null, 1));
  if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
  console.log(failed.length ? "PROGRESS SMOKE FAIL" : "PROGRESS SMOKE OK");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
