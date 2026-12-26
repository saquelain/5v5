// R1 smoke: an offline team deathmatch in a real browser, played to the end by the real bots.
// ?target=10 so it ends in about 1.5 minutes. Checks: 3v3 (you + 2 [BOT]s blue against 3 [BOT]s tan), the score bar
// (scores, clock, FIRST TO 10), your kills score for your team (devFrag), a death respawns you, the match ends the
// moment a team reaches 10, the results name the winner, Play again starts at 0-0.
// Needs `npm run build` and a preview on :4173.
const { chromium } = require("playwright");
const URL = process.argv[2] || "http://localhost:4173/";
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${URL}?quality=low&models=0&bots=normal&map=blacksite&target=10`);
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  await page.mouse.click(1100, 400);
  await page.waitForFunction(() => !!window.__echo.state() && window.__echo.match(), null, { timeout: 25000 });
  const m0 = await page.evaluate(() => window.__echo.match());
  const c0 = await page.evaluate(() => window.__echo.combat());
  const myTeam = c0.me.squad;
  const roster = c0.players; // teammates by name; enemies come as anonymous bodies (B7b)
  const enemies = c0.bodies;

  // your kill scores for your team
  const before = m0.scores[myTeam];
  await page.evaluate(() => window.__echo.devFrag(false));
  const fragged = await page.waitForFunction((t) => window.__echo.match().scores[t] > 0, myTeam, { timeout: 5000 }).then(() => true, () => false);
  const m1 = await page.evaluate(() => window.__echo.match());

  // a death respawns you after RESPAWN_TIME
  await page.evaluate(() => window.__echo.devDie());
  await page.waitForFunction(() => window.__echo.combat().me && !window.__echo.combat().me.alive, null, { timeout: 5000 }).catch(() => {});
  const diedAt = Date.now();
  const respawned = await page.waitForFunction(() => window.__echo.combat().me.alive, null, { timeout: 8000 }).then(() => true, () => false);
  const respawnS = (Date.now() - diedAt) / 1000;

  // the bots play the rest: the match ends the moment a team reaches 10
  const t0 = Date.now();
  await page.waitForFunction(() => window.__echo.match() && window.__echo.match().over, null, { timeout: 300000 }).catch(() => {});
  const playS = (Date.now() - t0) / 1000;
  await page.waitForTimeout(800);
  const end = await page.evaluate(() => window.__echo.match());

  // Play again: a fresh match at 0-0
  await page.evaluate(() => window.__echo.playAgain());
  await page.waitForFunction(() => { const m = window.__echo.match(); return m && !m.over && m.scores[0] + m.scores[1] === 0; }, null, { timeout: 20000 }).catch(() => {});
  const again = await page.evaluate(() => window.__echo.match());

  const checks = {
    // the roster names all six (enemies without a position); 5 of them [BOT]s; the 3 enemies drawn as anonymous bodies
    threeVsThree: roster.length === 6 && roster.filter((p) => p.squad === myTeam).length === 3 && roster.filter((p) => p.isBot).length === 5 && enemies.length === 3 && enemies.every((e) => e.squad !== myTeam),
    botsLabelled: roster.filter((p) => p.isBot).every((p) => p.name.startsWith("[BOT]")),
    blueTeam: myTeam === 0,
    barShowsTarget: m0.target === 10 && /FIRST TO 10/.test(m0.bar) && /\d+:\d\d/.test(m0.bar),
    killScores: fragged && m1.scores[myTeam] === before + 1,
    respawns: respawned && respawnS >= 2 && respawnS <= 5,
    endsAtTarget: end.over && Math.max(...end.scores) === 10 && end.winner === end.scores.indexOf(10),
    resultsShown: end.results && /WINS/.test(end.resultsTitle),
    awards: end.awards.length === 3,
    playAgain: !!again && !again.over && again.scores[0] === 0 && again.scores[1] === 0,
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ bar: m0.bar, scoresAfterFrag: m1.scores, respawnS, playS, end: { scores: end.scores, winner: end.winner, title: end.resultsTitle, awards: end.awards }, again: again && again.scores, errors: errors.slice(0, 3) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
