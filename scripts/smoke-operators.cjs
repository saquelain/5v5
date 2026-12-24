// B10b/B10c operator smoke: the user's operator and character packs on every other body, and turning on the menu.
// B10c: GHOST, SPECTRE and WRAITH wear their own pack (loaded once worn), the operative blue or tan by side.
// Friends wear blue, enemies (and their phantoms) tan; each body plays the clip its motion asks for, holds the
// carbine, plays its shot and its death; without the files the boxes stay and the game runs.
// Usage: npm run build, then `npx vite preview --port 4173` in packages/client, then: node scripts/smoke-operators.cjs [url] [shot-prefix]
const { chromium } = require("playwright");

(async () => {
  const url = process.argv[2] || "http://localhost:4173/";
  const shot = process.argv[3];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const watch = (page, net) => {
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && (/Failed to load resource/.test(m.text()) ? net.push(m.text()) : errors.push(m.text())));
  };
  const netErrors = [];
  let page = await ctx.newPage();
  watch(page, netErrors);
  const ready = () => page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  const enter = async () => {
    await page.click(".overlay", { position: { x: 1100, y: 400 } });
    await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
  };
  const ops = () => page.evaluate(() => window.__echo.operators());

  // ---- the menu: your operator turning beside the panel
  await page.goto(url + "?quality=low&bots=easy");
  await ready();
  await page.waitForFunction(() => window.__echo.operators().showcase, null, { timeout: 30000 }).catch(() => {});
  const menu = await ops();
  if (shot) await page.screenshot({ path: `${shot}-menu.png` });

  // ---- a match: every body dressed, by side
  await enter();
  await page.evaluate(() => window.__echo.devShield());
  await page.waitForFunction(() => window.__echo.operators().rigs.length >= 6, null, { timeout: 30000 }).catch(() => {});
  const inPlay = await ops();
  const mySquad = (await page.evaluate(() => window.__echo.combat().me)).squad;
  // B10c: the character files load once a body wears them; then every body wears its own look
  await page.waitForFunction(() => window.__echo.operators().rigs.every((r) => r.outfit === r.want), null, { timeout: 40000 }).catch(() => {});
  const worn = await ops();
  const drawn = await page.evaluate(() => window.__echo.drawnAt(performance.now()).length);
  // what they do over 10 s of play: clips, rates, shots, deaths
  const seen = new Set();
  const moving = [];
  let firing = 0;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(250);
    for (const r of (await ops()).rigs) {
      seen.add(r.clip);
      if (/Walk|Run|Sprint/.test(r.clip)) moving.push(r);
      if (r.firing) firing++;
    }
  }
  // death can take a while with easy bots: up to 30 s more
  if (!seen.has("Death")) await page.waitForFunction(() => window.__echo.operators().rigs.some((r) => r.clip === "Death"), null, { timeout: 30000, polling: 100 }).then(() => seen.add("Death")).catch(() => {});
  // bots held: the bodies that stand still play a standing clip within 2 s (phantoms keep walking their path: they
  // are bodies too, and look the same by design)
  await page.evaluate(() => window.__echo.devHoldBots(true));
  await page.waitForTimeout(2500);
  const held = (await ops()).rigs.filter((r) => r.clip !== "Death" && r.speed < 0.2);
  if (shot) await page.screenshot({ path: `${shot}-match.png` });

  // ---- B10c: the menu shows the character you pick (all open: a high-level save)
  await page.close();
  const ctx2 = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx2.addInitScript(() => localStorage.setItem("echo.progress", JSON.stringify({ v: 1, xp: 99999, matches: 0, wins: 0, trained: true })));
  page = await ctx2.newPage();
  watch(page, netErrors);
  await page.goto(url + "?quality=low&bots=easy");
  await ready();
  const picks = {};
  for (const c of ["ghost", "spectre", "wraith", "operative"]) {
    await page.click(`.ch[data-c="${c}"]`);
    const want = c === "operative" ? "operator-blue" : c;
    await page.waitForFunction((w) => window.__echo.operators().showcaseLook === w, want, { timeout: 30000 }).catch(() => {});
    picks[c] = (await ops()).showcaseLook;
  }
  await ctx2.close();

  // ---- the operator files blocked: boxes stay, the game runs
  page = await ctx.newPage();
  const blockedNet = [];
  watch(page, blockedNet);
  await page.route(/models\/(operator-|rifle-3p|ghost|spectre|wraith)/, (r) => r.abort());
  await page.goto(url + "?quality=low&bots=easy");
  await ready();
  await enter();
  await page.waitForTimeout(4000);
  const blocked = await ops();
  const blockedDrawn = await page.evaluate(() => window.__echo.drawnAt(performance.now()).length);
  const blockedPlaying = await page.evaluate(() => window.__echo.playing);

  const chars = worn.rigs.filter((r) => ["ghost", "spectre", "wraith"].includes(r.ch));
  const opsOnly = worn.rigs.filter((r) => r.ch === "operative");
  const checks = {
    menuShowcase: menu.showcase === true,
    filesLoad: menu.files.every(([, ok]) => ok),
    showcaseOffInPlay: inPlay.showcase === false,
    everyBodyDressed: inPlay.rigs.length >= 6 && inPlay.rigs.length >= drawn - 1 && inPlay.rigs.every((r) => r.gun),
    friendsBlueEnemiesTan: opsOnly.some((r) => r.squad === mySquad) && opsOnly.some((r) => r.squad !== mySquad) && opsOnly.every((r) => r.outfit === (r.squad === mySquad ? "operator-blue" : "operator-tan")),
    charactersWearOwnPack: chars.length >= 2 && new Set(chars.map((r) => r.ch)).size >= 2 && chars.every((r) => r.outfit === r.ch) && worn.rigs.every((r) => r.outfit === r.want),
    menuShowsPick: picks.ghost === "ghost" && picks.spectre === "spectre" && picks.wraith === "wraith" && picks.operative === "operator-blue",
    clipsFollowMotion: seen.size >= 4 && moving.length > 0 && moving.every((r) => Math.abs(r.rate) >= 0.6 && Math.abs(r.rate) <= 2.2 && r.speed < 8.5),
    shotsShow: firing > 0,
    deathShows: seen.has("Death"),
    heldBotsStand: held.length >= 4 && held.every((r) => r.clip === "RifleIdle" || r.clip === "RifleCrouch"),
    blockedKeepsBoxes: blocked.rigs.length === 0 && blockedDrawn >= 6 && blockedPlaying && blocked.files.every(([, ok]) => !ok),
    noErrors: errors.length === 0 && netErrors.length === 0,
  };
  console.log(JSON.stringify({ menu: menu.showcase, files: menu.files, worn: worn.rigs.map((r) => `${r.squad}:${r.ch}=${r.outfit}`), picks, characters: worn.characters, rigs: inPlay.rigs.length, drawn, mySquad, seen: [...seen], moving: moving.length, firing, held: held.map((r) => r.clip), blocked: { rigs: blocked.rigs.length, drawn: blockedDrawn, net: blockedNet.length }, errors: errors.slice(0, 5) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
