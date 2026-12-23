// B9b training smoke: a first visit offers TRAINING; the run plays all six steps by doing them (move and sprint,
// shoot a dummy, move quietly, Phantom, Scan Pulse, a core taken to the terminal); the finish card shows and
// the browser remembers it; PLAY A MATCH goes back to a match; a second run checks SKIP STEP and LEAVE TRAINING.
// Needs `npm run build` and a preview on :4173 (cd packages/client && npx vite preview --port 4173). Runs on Low.
// Usage: node scripts/smoke-tutorial.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const base = "http://localhost:4173/";
  const ready = () => page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  const tut = () => page.evaluate(() => window.__echo.tutorial());
  const waitStep = (id, ms) => page.waitForFunction((id) => window.__echo.tutorial().step === id && !window.__echo.tutorial().ok, id, { timeout: ms }).then(() => true).catch(() => false);
  const waitOk = (ms) => page.waitForFunction(() => window.__echo.tutorial().ok || window.__echo.tutorial().finished, null, { timeout: ms }).then(() => true).catch(() => false);

  // first visit: a match menu offers training
  await page.goto(base + "?quality=low&bots=easy");
  await ready();
  const offer = await page.evaluate(() => ({ text: document.querySelector(".trainbtn").textContent, newShown: !document.querySelector(".trainbtn .new").hidden }));
  await page.click(".trainbtn");
  await page.waitForURL(/mode=tutorial/, { timeout: 10000 });
  await ready();
  const menu = await page.evaluate(() => ({ url: location.search, kicker: document.querySelector(".kicker").textContent, pl: document.querySelector(".pl").textContent, train: document.querySelector(".trainbtn").textContent, tut: window.__echo.tutorial() }));
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);
  const inTraining = await page.evaluate(() => window.__echo.combat().players.map((p) => p.name));
  const passed = {};

  // 1 move: walk and sprint
  const first = await tut();
  await page.keyboard.down("KeyW");
  await page.keyboard.down("ShiftLeft");
  passed.move = await waitOk(15000);
  await page.keyboard.up("ShiftLeft");
  await page.keyboard.up("KeyW");
  if (shot) await page.screenshot({ path: `${shot}-step.png` });

  // 2 shoot: face the nearest Yard Alpha dummy and fire (as smoke.cjs)
  await waitStep("shoot", 5000);
  await page.evaluate(() => {
    const st = window.__echo.state();
    const d = [[-18, -18], [-14, -27], [-21.5, -23.6]].sort((a, b) => Math.hypot(a[0] - st.x, a[1] - st.z) - Math.hypot(b[0] - st.x, b[1] - st.z))[0];
    const dx = d[0] - st.x, dz = d[1] - st.z;
    window.__echo.setLook(Math.atan2(-dx, -dz), Math.atan2(1.1 - 1.62, Math.hypot(dx, dz)));
  });
  await page.waitForTimeout(700);
  await page.mouse.down();
  passed.shoot = await waitOk(8000);
  await page.mouse.up();

  // 3 quiet: walk (Z held) 4 m
  await waitStep("quiet", 5000);
  await page.keyboard.down("KeyZ");
  await page.keyboard.down("KeyS");
  passed.quiet = await waitOk(20000);
  await page.keyboard.up("KeyS");
  await page.keyboard.up("KeyZ");

  // 4 Phantom, 5 Scan Pulse
  await waitStep("phantom", 5000);
  await page.keyboard.press("KeyQ");
  passed.phantom = await waitOk(6000);
  await waitStep("scan", 5000);
  await page.keyboard.press("KeyF");
  passed.scan = await waitOk(6000);

  // 6 a core to the terminal (teleports, as smoke.cjs: walking there headless takes minutes)
  await waitStep("core", 5000);
  const core = (await page.evaluate(() => window.__echo.match())).cores.find((c) => c.state !== "carried");
  await page.evaluate((c) => window.__echo.devTeleport(c.x + 0.4, c.y + 0.05, c.z), core);
  await page.waitForTimeout(250);
  await page.keyboard.down("KeyE");
  await page.waitForFunction(() => window.__echo.match().carrying, null, { timeout: 8000 }).catch(() => {});
  await page.keyboard.up("KeyE");
  const carrying = await tut();
  const term = await page.evaluate(() => window.__echo.terminalPos());
  await page.evaluate((t) => window.__echo.devTeleport(t.x + 0.6, t.y + 0.05, t.z), term);
  passed.core = await waitOk(20000);
  await page.waitForFunction(() => window.__echo.tutorial().finish, null, { timeout: 5000 }).catch(() => {});
  const done = await tut();
  const card = await page.evaluate(() => ({ text: document.querySelector(".tutend").textContent, seen: localStorage.getItem("echo.tutorial"), overlay: !document.querySelector(".overlay").hidden }));
  if (shot) await page.screenshot({ path: `${shot}-done.png` });
  const prog = await page.evaluate(() => window.__echo.progress()); // B13a: the first finish gives 250 XP, once
  // an unfinished run has no card to click: go back by hand, so every later check still reports by name
  if (done.finish) await page.click(".tutend .tplay");
  else await page.goto(base + "?quality=low");
  await page.waitForURL((u) => !u.search.includes("mode=tutorial"), { timeout: 10000 }).catch(() => {});
  await ready();
  const back = await page.evaluate(() => ({ url: location.search, newShown: !document.querySelector(".trainbtn .new").hidden, tut: window.__echo.tutorial() }));

  // a second run: SKIP STEP from the pause screen, then LEAVE TRAINING
  await page.goto(base + "?quality=low&mode=tutorial");
  await ready();
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForFunction(() => !document.querySelector(".overlay").hidden, null, { timeout: 5000 }).catch(() => {});
  const pausedSkip = await page.evaluate(() => !document.querySelector(".skipbtn").hidden);
  await page.click(".skipbtn");
  const skipped = await tut();
  await page.click(".trainbtn");
  await page.waitForURL((u) => !u.search.includes("mode=tutorial"), { timeout: 10000 }).catch(() => {});
  const left = await page.evaluate(() => location.search);

  const checks = {
    offered: offer.text.includes("TRAINING") && offer.newShown,
    trainingMenu: menu.url.includes("mode=tutorial") && !menu.url.includes("bots") && menu.kicker.includes("TRAINING") && menu.pl === "START TRAINING" && menu.train.includes("LEAVE") && menu.tut.index === 0,
    noBots: inTraining.length === 1 && !inTraining[0].startsWith("[BOT]"), // just you: nobody shoots back
    stepsInOrder: first.step === "move" && Object.values(passed).every(Boolean) && Object.keys(passed).length === 6,
    carryHint: carrying.step === "core" && carrying.banner.includes("You have the core"),
    finished: done.finished && done.skipped === 0 && done.finish && !card.overlay && card.text.includes("6 of 6") && card.seen === "done",
    trainingXp: card.text.includes("+250 XP") && prog.xp === 250 && prog.trained && prog.matches === 0,
    backToMatch: !back.url.includes("mode=tutorial") && back.url.includes("quality=low") && !back.newShown && back.tut === null,
    skipStep: pausedSkip && skipped.index === 1 && skipped.skipped === 1,
    leave: !left.includes("mode=tutorial"),
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ offer, menu, passed, carrying: { step: carrying.step, banner: carrying.banner.slice(0, 120) }, done, card, prog: { xp: prog.xp, trained: prog.trained }, back, pausedSkip, skipped: { index: skipped.index, skipped: skipped.skipped }, left, inTraining, errors }, null, 1));
  const failed = Object.keys(checks).filter((k) => !checks[k]);
  if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
  console.log(failed.length ? "TUTORIAL SMOKE FAIL" : "TUTORIAL SMOKE OK");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
