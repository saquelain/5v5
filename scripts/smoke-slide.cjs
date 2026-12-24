// B16i slide smoke: on the range, sprint and press C: you slide ~8 m in 1.2 s, low, the view tilts, your arms play
// "Slide", and the gun can't fire (the magazine doesn't move while you hold the trigger). Right after it ends, C
// again doesn't slide (cooldown). Later a slide cut short by a jump ends early. Your phantom (Q) then replays your
// path, and its body plays "RifleSlide" where you slid. Needs `npm run build` and a preview on :4173. Runs on Low.
const { chromium } = require("playwright");

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("http://localhost:4173/?quality=low&mode=range&shake=0");
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing && !!window.__echo.state(), null, { timeout: 25000 });
  // wait for the arms (they play the moves) and the body files (the phantom's clips)
  await page.waitForFunction(() => window.__echo.guns().arms.armed !== null, null, { timeout: 60000 }).catch(() => {});
  // every frame: the slide, the pose, the magazine, the view's roll, the arms' move, the bodies' clips
  await page.evaluate(() => {
    window.__frames = [];
    window.__echo.onFrame(() => {
      const s = window.__echo.state();
      const g = window.__echo.gun();
      if (!s || !g) return;
      const a = window.__echo.guns().arms;
      window.__frames.push({ t: performance.now(), slide: s.slide, cd: s.slideCd, crouched: s.crouched, x: s.x, z: s.z, vy: s.vy, mag: g.mag[g.slot], roll: window.__echo.camera().roll, move: a.move, slides: a.played.Slide ?? 0, bodies: window.__echo.operators().rigs.map((r) => r.clip) });
    });
  });
  const start = async () => {
    await page.evaluate(() => {
      window.__echo.devTeleport(-20, 0.05, -13);
      window.__echo.setLook(0, 0);
    });
    await page.waitForTimeout(800);
  };
  const mark = () => page.evaluate(() => window.__frames.length);
  const frames = (from, to) => page.evaluate(([f, t]) => window.__frames.slice(f, t), [from, to]);

  // ---- 1: sprint, C, trigger held through the slide; then C again at once (cooldown)
  await start();
  const f0 = await mark();
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1300);
  await page.keyboard.down("KeyC");
  await page.mouse.down();
  await page.waitForTimeout(450);
  await page.keyboard.up("KeyC");
  await page.waitForFunction(() => window.__echo.state().slide === 0, null, { timeout: 5000 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  await page.keyboard.down("KeyC"); // inside the 1.5 s cooldown, still sprinting
  await page.waitForTimeout(450);
  await page.keyboard.up("KeyC");
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ShiftLeft");
  await page.waitForTimeout(400);
  const one = await frames(f0, await mark());
  const log1 = await page.evaluate(() => window.__echo.slides());

  // ---- 2: after the cooldown, sprint, C, and jump at once: the slide ends early
  await page.waitForTimeout(1500);
  await start();
  const f1 = await mark();
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1300);
  await page.keyboard.down("KeyC");
  await page.waitForFunction(() => window.__echo.state().slide > 0, null, { timeout: 3000 }).catch(() => {});
  await page.keyboard.up("KeyC");
  await page.keyboard.press("Space");
  await page.waitForTimeout(500);
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ShiftLeft");
  const two = await frames(f1, await mark());
  const log2 = (await page.evaluate(() => window.__echo.slides())).slice(log1.length);

  // ---- 3: the phantom replays the last 6 s: the jump-cut slide among them
  const f2 = await mark();
  await page.keyboard.press("KeyQ");
  await page.waitForTimeout(6500);
  const three = await frames(f2, await mark());

  // what happened
  const runs = (fr) => {
    const out = [];
    let cur = null;
    for (const f of fr) {
      if (f.slide > 0 && !cur) cur = { first: f, last: f, frames: 0, low: true, mags: new Set() };
      if (f.slide > 0) {
        cur.last = f;
        cur.frames++;
        cur.low = cur.low && f.crouched;
        cur.mags.add(f.mag);
      } else if (cur) {
        out.push({ ...cur, end: f, mags: [...cur.mags] });
        cur = null;
      }
    }
    if (cur) out.push({ ...cur, end: cur.last, mags: [...cur.mags] });
    return out;
  };
  const r1 = runs(one);
  const r2 = runs(two);
  const s1 = r1[0];
  const s2 = r2[0];
  const time = (s) => (s ? (s.end.t - s.first.t) / 1000 : 0); // wall time: only for the log
  const dist = (s) => (s ? Math.hypot(s.end.x - s.first.x, s.end.z - s.first.z) : 0);
  const info = {
    slides1: r1.length,
    log1, // predicted slides, in sim ticks (30 a second): the frames are too far apart to time them
    wallTime1: +time(s1).toFixed(2),
    dist1: +dist(s1).toFixed(2),
    low1: s1?.low ?? false,
    mags1: s1?.mags ?? [],
    magAfter: one[one.length - 1]?.mag,
    rollMax: +Math.max(...one.map((f) => f.roll)).toFixed(3),
    rollAfter: +(one[one.length - 1]?.roll ?? 1).toFixed(3),
    armSlides: [one[0]?.slides, one[one.length - 1]?.slides],
    armMoves: [...new Set(one.filter((f) => f.slide > 0).map((f) => f.move))],
    slides2: r2.length,
    log2,
    jumped: two.some((f) => f.vy > 1),
    phantomSlid: three.some((f) => f.bodies.includes("RifleSlide")),
    phantomClips: [...new Set(three.flatMap((f) => f.bodies))],
    fps: +(one.length / ((one[one.length - 1].t - one[0].t) / 1000)).toFixed(1),
  };
  const checks = {
    slides: info.slides1 === 1, // and the C inside the cooldown didn't start a second one
    lasts: log1.length === 1 && log1[0].ticks === 36 && !log1[0].cut, // 1.2 s at 30 Hz
    distance: info.dist1 > 6 && info.dist1 < 10, // ~8.1 m (2026-12-24 playtest: faster)
    low: info.low1,
    noFire: info.mags1.length === 1, // trigger held the whole slide
    firesAfter: info.magAfter < info.mags1[0],
    tilts: info.rollMax > 0.03 && info.rollAfter < 0.01,
    armsSlide: info.armSlides[1] - info.armSlides[0] === 1 && info.armMoves.includes("Slide"),
    jumpCancels: info.slides2 === 1 && log2.length === 1 && log2[0].cut && log2[0].ticks < 30 && info.jumped,
    phantomSlides: info.phantomSlid,
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ info, errors: errors.slice(0, 3) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
