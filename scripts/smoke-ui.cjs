// B16c UI smoke: the menu backdrop camera, the HUD's motion hooks and the results screen. Needs `npm run build` and a
// preview on :4173 (cd packages/client && npx vite preview --port 4173). Runs on Low (headless draws High at ~2 fps).
// Checks: B9a: on the menu you hold no seat (all [BOT]s, drawn) and the click seats you alive; before the first click the menu camera runs and the HUD hides; after it, the player's camera is back; a shot
// kicks the ammo count; damage drops the bar at once while the pale chip waits and then drains to it; the death title
// is built once (not rebuilt every countdown tick); the results screen shows. Usage: node scripts/smoke-ui.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("http://localhost:4173/?quality=low&bots=hard");
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const menu = await page.evaluate(() => ({ ...window.__echo.menu(), hudHidden: document.querySelector(".hud").classList.contains("menu"), cam: window.__echo.camera() }));
  await page.evaluate(() => window.__echo.devMenuTime(9 + 4.5)); // the second shot
  await page.waitForTimeout(600);
  const menu2 = await page.evaluate(() => ({ ...window.__echo.menu(), cam: window.__echo.camera() }));
  if (shot) await page.screenshot({ path: `${shot}-menu.png` });
  // B9a: on the menu you only watch: the bots fight freely for a while and you hold no seat, so nothing can hit you
  await page.waitForTimeout(4000);
  const watch = await page.evaluate(() => window.__echo.seat());
  await page.evaluate(() => window.__echo.devHoldBots(true)); // keep the first seconds calm for the camera check (no shield: it would outlast the damage check)
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {}); // B9a: the click takes the seat
  await page.waitForFunction(() => window.__echo.combat().me?.alive, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(800);
  const seated = await page.evaluate(() => ({ ...window.__echo.seat(), me: window.__echo.combat().me }));
  const played = await page.evaluate(() => ({ ...window.__echo.menu(), hudHidden: document.querySelector(".hud").classList.contains("menu"), cam: window.__echo.camera(), st: window.__echo.state() }));
  const camGap = Math.hypot(played.cam.x - played.st.x, played.cam.z - played.st.z);
  // a shot kicks the count
  await page.waitForTimeout(700); // weapon draw
  await page.mouse.down();
  await page.waitForFunction(() => window.__echo.gun().mag[0] < 25, null, { timeout: 8000 }).catch(() => {});
  await page.mouse.up();
  const tick = await page.evaluate(() => ({ mag: window.__echo.gun().mag[0], kicked: document.querySelector(".ammo .mag").classList.contains("tick"), fill: document.querySelector(".ammo .magbar i").style.width }));
  // damage: a MutationObserver sees the bar's width the moment the HUD writes it (before any frame is drawn, so slow
  // headless frames can't make it late): the bar is at the new health, the chip still shows the old one
  await page.evaluate(() => {
    const bar = document.querySelector(".health .bar");
    const u = bar.querySelector("u");
    const i = bar.querySelector("i");
    let last = parseFloat(i.style.width);
    new MutationObserver(() => {
      const now = parseFloat(i.style.width);
      if (now < last && !window.__chipSeen) {
        const w = parseFloat(getComputedStyle(bar).width);
        window.__echo.devHoldBots(true); // one hit is enough: more would keep the chip draining
        window.__chipSeen = { fill: now, chipTarget: parseFloat(u.style.width), chipShown: Math.round((parseFloat(getComputedStyle(u).width) / w) * 100), was: last };
      }
      last = now;
    }).observe(i, { attributes: true, attributeFilter: ["style"] });
    window.__echo.devHoldBots(false);
  });
  const hit = await page
    .waitForFunction(() => window.__chipSeen || null, null, { timeout: 150000, polling: 100 }) // hard bots find you in 10–90 s of headless sim time
    .then((h) => h.jsonValue())
    .catch(() => null);
  // the chip catches up within ~0.75 s of the last hit (320 ms wait + 420 ms drain); headless frames are slow, so poll
  await page
    .waitForFunction(() => {
      const bar = parseFloat(getComputedStyle(document.querySelector(".health .bar")).width);
      const w = (q) => parseFloat(getComputedStyle(document.querySelector(q)).width) / bar;
      return Math.abs(w(".health .bar u") - w(".health .bar i")) < 0.01;
    }, null, { timeout: 8000 })
    .catch(() => {});
  const drained = await page.evaluate(() => {
    const bar = parseFloat(getComputedStyle(document.querySelector(".health .bar")).width);
    return { chip: Math.round((parseFloat(getComputedStyle(document.querySelector(".health .bar u")).width) / bar) * 100), fill: Math.round((parseFloat(getComputedStyle(document.querySelector(".health .bar i")).width) / bar) * 100) };
  });
  if (shot) await page.screenshot({ path: `${shot}-hud.png` });
  // death: the title node survives the countdown ticks
  await page.evaluate(() => window.__echo.devDie());
  await page.waitForFunction(() => window.__echo.combat().deathScreen, null, { timeout: 15000 }).catch(() => {});
  const death = await page.evaluate(async () => {
    const t0 = document.querySelector(".death .t");
    await new Promise((r) => setTimeout(r, 600));
    return { shown: !!t0, same: t0 === document.querySelector(".death .t"), rs: document.querySelector(".death .rs b")?.textContent ?? "" };
  });
  if (shot) await page.screenshot({ path: `${shot}-death.png` });
  await page.evaluate(() => window.__echo.devEndMatch());
  await page.waitForFunction(() => !document.querySelector(".results").hidden, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1800);
  const results = await page.evaluate(() => ({ shown: !document.querySelector(".results").hidden, cards: document.querySelectorAll(".results .card").length, rows: document.querySelectorAll(".results tbody tr").length }));
  if (shot) await page.screenshot({ path: `${shot}-results.png` });

  const moved = (a, c) => Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z);
  const checks = {
    // B9a: watching = no seat, an all-[BOT] match drawn behind the menu; the click takes a seat in team 0 (blue), alive
    menuWatch: watch.myId === 0 && watch.watching && watch.humans === 0 && watch.players === 6 && watch.drawn >= 5,
    enterSeat: seated.myId > 0 && !seated.watching && seated.humans === 1 && seated.players === 6 && !!seated.me?.alive,
    menuCamera: menu.on && menu.hudHidden && moved(menu.cam, menu2.cam) > 5 && menu2.shot === 1,
    playerCamera: !played.on && !played.hudHidden && camGap < 0.3,
    ammoKick: tick.mag < 25 && tick.kicked && parseFloat(tick.fill) < 100,
    healthChip: !!hit && hit.chipTarget === hit.fill && hit.chipShown > hit.fill + 1 && Math.abs(drained.chip - drained.fill) <= 1,
    deathOnce: death.shown && death.same && death.rs !== "",
    results: results.shown && results.cards >= 1 && results.rows === 6,
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ watch, seated: { myId: seated.myId, humans: seated.humans, players: seated.players, alive: seated.me?.alive }, menu, menu2: { shot: menu2.shot }, played: { on: played.on, hudHidden: played.hudHidden, camGap: +camGap.toFixed(2) }, tick, hit, drained, death, results, errors }, null, 2));
  const failed = Object.keys(checks).filter((k) => !checks[k]);
  if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
  console.log(failed.length ? "UI SMOKE FAIL" : "UI SMOKE OK");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
