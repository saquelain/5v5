// B16e/B16f gun smoke: the user's five gun packs on the range (was smoke-rifle.cjs). For each gun in turn (the
// carbine, then T through the Wasp, Breacher and Longline, then 2 for the Sidewinder): its files load when it is
// in hand (model, sounds, flash images); every shot plays a fire clip and the pack's recorded shot; a magazine
// gun's reload with rounds left plays "Reload" in its partial time; the last round plays "FireLast" with its lock
// sound; a dry trigger plays "DryFire" and "ReloadEmpty" in its full time with its sounds; two magazines fall out.
// The Breacher loads shell by shell ("LoadShell", 0.5 s each); from empty its first shell is chambered
// ("LoadShellOpen" + "PumpClose", 0.8 s). The Longline's scope shows the pack's image. With ?models=0 the carbine
// is the box gun and its reload still works. B16h: your arms (blue: the operative) hold each gun once its animation
// file is in, and play its moves: a draw, each shot (full auto: FireLoop), the reloads, the shotgun's shells (hand to
// the port first, ReloadEnd at the end; from empty the pump closes). With ?models=0 there are no arms. Needs `npm run build` and a preview on :4173. Runs on Low.
// Usage: node scripts/smoke-guns.cjs [only-gun]
const { chromium } = require("playwright");

const GUNS = {
  carbine: { dir: "rifle", mag: 25, auto: true, partial: 1.6, full: 2.1, lock: "bolt-locks-open", empty: ["handle-pull", "bolt-release"], gap: 220 },
  wasp: { dir: "smg", mag: 32, auto: true, partial: 1.4, full: 1.8, lock: "bolt-locks-open", empty: ["handle-pull", "bolt-release"], gap: 220 },
  breacher: { dir: "shotgun", mag: 6, shell: true, gap: 950 },
  longline: { dir: "sniper", mag: 5, partial: 2.4, full: 3.0, lock: "bolt-back", empty: ["bolt-forward", "bolt-down"], gap: 1450 },
  sidewinder: { dir: "pistol", mag: 12, partial: 1.1, full: 1.4, lock: "slide-locks-open", empty: ["slide-pull", "slide-release"], gap: 250 },
};
const ORDER = ["carbine", "wasp", "breacher", "longline", "sidewinder"];
const SOUNDS = { rifle: 8, smg: 8, shotgun: 6, sniper: 9, pistol: 8 };

(async () => {
  const only = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const open = async (q) => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(`http://localhost:4173/?quality=low&mode=range&shake=0${q}`);
    await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
    await page.click(".overlay", { position: { x: 1100, y: 400 } });
    await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
    // the longest reload timer seen since the last reset, sampled every frame
    await page.evaluate(() => {
      window.__maxReload = 0;
      window.__echo.onFrame(() => {
        const g = window.__echo.gun();
        if (g) window.__maxReload = Math.max(window.__maxReload, g.reload);
      });
    });
    return page;
  };
  const page = await open("");
  const gun = () => page.evaluate(() => window.__echo.gun());
  const guns = () => page.evaluate(() => window.__echo.guns());
  const played = () => page.evaluate(() => window.__echo.audio().samples.played);
  const shotsFired = async () => (await page.evaluate(() => window.__echo.combat())).shotsFired;
  const resetMax = () => page.evaluate(() => (window.__maxReload = 0));
  const maxReload = () => page.evaluate(() => window.__maxReload);
  const reloadDone = (mag) => page.waitForFunction((m) => { const g = window.__echo.gun(); return g.reload === 0 && g.mag[g.slot] === m; }, mag, { timeout: 25000, polling: 50 }).catch(() => {});
  // held 150 ms: a shorter press can fall between two frames of this ~10 fps page and never reach the sim
  const tap = async (gap) => {
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(gap);
  };
  /**
   * One shot: press until the sim fires (a press can be lost on this slow page: between two frames, or a frame stall
   * that puts it inside the cooldown), at most 4 tries; then wait `gap`. An auto gun can fire twice in one press.
   */
  const fireOne = async (gap) => {
    for (let k = 0; k < 4; k++) {
      const before = await shotsFired();
      await page.mouse.down();
      const ok = await page.waitForFunction((b0) => window.__echo.combat().shotsFired > b0, before, { timeout: 700, polling: 20 }).then(() => true).catch(() => false);
      await page.mouse.up();
      if (ok) break;
      await page.waitForTimeout(300);
      // a shot can land after the wait on a ~4 fps page: pressing again would fire a second one
      if ((await shotsFired()) > before) break;
    }
    await page.waitForTimeout(gap);
  };
  const n = (o, k) => (o && o[k]) ?? 0;
  /** what changed in a gun's clip counts and its pack's sound counts since `before` */
  const snap = async (id) => { const g = await guns(); return { clips: g.clips[id] ?? {}, arms: g.arms.played, played: await played(), mags: g.magsDropped }; };
  const diff = (a, b2, dir) => {
    const clips = {};
    for (const k of new Set([...Object.keys(a.clips), ...Object.keys(b2.clips)])) if (n(b2.clips, k) - n(a.clips, k)) clips[k] = n(b2.clips, k) - n(a.clips, k);
    const sounds = {};
    for (const k of Object.keys(b2.played)) if (k.startsWith(dir + "/") && n(b2.played, k) - n(a.played, k)) sounds[k.slice(dir.length + 1)] = n(b2.played, k) - n(a.played, k);
    const arms = {};
    for (const k of Object.keys(b2.arms)) if (n(b2.arms, k) - n(a.arms, k)) arms[k] = n(b2.arms, k) - n(a.arms, k);
    return { clips, sounds, arms, mags: b2.mags - a.mags };
  };

  const results = {};
  const checks = {};
  for (let gi = 0; gi < ORDER.length; gi++) {
    const id = ORDER[gi];
    if (gi > 0) {
      if (id === "sidewinder") await page.keyboard.press("Digit2");
      else await page.keyboard.press("KeyT");
      await page.waitForFunction((g) => window.__echo.weapon().held === g, id, { timeout: 10000 }).catch(() => {});
    }
    if (only && id !== only) continue;
    const G = GUNS[id];
    // loaded: animated, both flash images, every sound of its pack
    await page.waitForFunction(
      ([g, dir, count]) => window.__echo.guns().animated.includes(g) && window.__echo.guns().arms.armed === g && window.__echo.audio().samples.ready.filter((k) => k.startsWith(dir + "/")).length === count,
      [id, G.dir, SOUNDS[G.dir]], { timeout: 30000, polling: 100 },
    ).catch(() => {});
    await page.waitForTimeout(G.gap > 900 ? 1200 : 500); // the draw
    const sampleState = await page.evaluate(() => window.__echo.audio().samples);
    const loaded = (await guns()).animated.includes(id) && sampleState.ready.filter((k) => k.startsWith(G.dir + "/")).length === SOUNDS[G.dir] && !sampleState.failed.some((k) => k.startsWith(G.dir + "/"));
    const armsNow = (await guns()).arms;
    const r = (results[id] = { loaded, arms: armsNow });
    checks[`${id}InArms`] = armsNow.file === "arms-operator-blue" && armsNow.armed === id && armsNow.loop === "Idle";

    // three shots
    let s0 = await snap(id);
    const f0 = await shotsFired();
    for (let i = 0; i < (G.shell ? 2 : 3); i++) await fireOne(G.gap);
    const fired = (await shotsFired()) - f0;
    await page.waitForTimeout(700); // a pump or bolt throws its case late; the case lands later still
    r.shots = { fired, ...diff(s0, await snap(id), G.dir) };
    const shotsOk = fired >= (G.shell ? 2 : 3) && n(r.shots.clips, "Fire") === fired && n(r.shots.sounds, "shot") === fired
      && n(r.shots.arms, G.auto ? "FireLoop" : "Fire") === fired;

    // reload with rounds left
    s0 = await snap(id);
    await resetMax();
    const left0 = (await gun()).mag[(await gun()).slot];
    await page.keyboard.press("KeyR");
    await reloadDone(G.mag);
    await page.waitForTimeout(300);
    r.partial = { left: left0, max: +(await maxReload()).toFixed(3), ...diff(s0, await snap(id), G.dir) };

    // empty it: hold (auto) or tap until the magazine runs dry; then a dry trigger
    s0 = await snap(id);
    if (G.auto) {
      await page.mouse.down();
      await page.waitForFunction(() => window.__echo.gun().mag[window.__echo.gun().slot] === 0, null, { timeout: 20000, polling: 30 }).catch(() => {});
      await page.mouse.up();
    } else {
      for (let k = 0; k < G.mag + 3; k++) {
        const g = await gun();
        if (g.mag[g.slot] === 0) break;
        await fireOne(G.gap);
      }
    }
    await page.waitForTimeout(G.gap > 900 ? 1500 : 400);
    r.emptied = diff(s0, await snap(id), G.dir);
    s0 = await snap(id);
    await resetMax();
    await tap(80);
    await reloadDone(G.mag);
    await page.waitForTimeout(1500); // the last cues land just before the ammo; the magazine settles
    r.empty = { max: +(await maxReload()).toFixed(3), mag: (await gun()).mag[(await gun()).slot], ...diff(s0, await snap(id), G.dir) };

    if (G.shell) {
      const missing = G.mag - left0;
      checks[`${id}Loads`] = loaded;
      checks[`${id}Shots`] = shotsOk && n(r.shots.sounds, "pump-back") === fired;
      checks[`${id}ArmsShells`] = n(r.partial.arms, "ReloadStart") === 1 && n(r.partial.arms, "LoadShell") === missing && n(r.partial.arms, "ReloadEnd") === 1
        && n(r.empty.arms, "ReloadStartOpen") === 1 && n(r.empty.arms, "LoadShellOpen") === 1 && n(r.empty.arms, "PumpClose") === 1 && n(r.empty.arms, "LoadShell") === G.mag - 1 && n(r.empty.arms, "DryFire") === 1;
      checks[`${id}ShellByShell`] = r.partial.max <= 0.5 + 1e-6 && r.partial.max > 0.3 && n(r.partial.clips, "LoadShell") === missing && n(r.partial.sounds, "shell-in") === missing && !r.partial.clips.ReloadEmpty;
      checks[`${id}PumpStaysBack`] = n(r.emptied.clips, "FireLast") === 1;
      checks[`${id}EmptyChambers`] = r.empty.max <= 0.8 + 1e-6 && r.empty.max > 0.6 && n(r.empty.clips, "DryFire") === 1 && n(r.empty.clips, "LoadShellOpen") === 1 && n(r.empty.clips, "PumpClose") === 1
        && n(r.empty.clips, "LoadShell") === G.mag - 1 && n(r.empty.sounds, "pump-forward") === 1 && n(r.empty.sounds, "shell-in") === G.mag && r.empty.mag === G.mag && r.empty.mags === 0;
      checks[`${id}ShellsLand`] = n(r.emptied.sounds, "shell-hits-ground") + n(r.shots.sounds, "shell-hits-ground") > 0;
    } else {
      checks[`${id}Loads`] = loaded;
      checks[`${id}Shots`] = shotsOk;
      // the timer is read once a frame (~10 fps here), so the first reading is up to a few ticks into the reload
      checks[`${id}PartialReload`] = r.partial.max <= G.partial + 1e-6 && r.partial.max > G.partial - 0.3 && n(r.partial.clips, "Reload") === 1 && n(r.partial.sounds, "magazine-in") === 1 && r.partial.mags === 1;
      checks[`${id}LastRoundLocks`] = n(r.emptied.clips, "FireLast") === 1 && n(r.emptied.sounds, G.lock) >= 1;
      checks[`${id}EmptyReload`] = r.empty.max <= G.full + 1e-6 && r.empty.max > G.full - 0.3 && n(r.empty.clips, "ReloadEmpty") === 1 && n(r.empty.clips, "DryFire") === 1 && r.empty.mag === G.mag
        && ["magazine-out", "magazine-in", "empty-click", ...G.empty].every((s) => n(r.empty.sounds, s) === 1) && r.empty.mags === 1;
      checks[`${id}CasesLand`] = n(r.emptied.sounds, "case-hits-ground") > 0;
      checks[`${id}ArmsReload`] = n(r.partial.arms, "Reload") === 1 && n(r.empty.arms, "ReloadEmpty") === 1 && n(r.empty.arms, "DryFire") === 1 && n(r.emptied.arms, "FireLast") === 1;
    }
    if (id === "carbine" || id === "sidewinder") {
      // a held aim stays aimed: the predicted and authoritative aim both read 1 frame after frame (it flipped to
      // 0.85 every other tick until 2026-12-24 and the arms shook with it)
      await page.mouse.down({ button: "right" });
      await page.waitForTimeout(1500);
      r.aim = await page.evaluate(() => new Promise((res) => { const out = []; const f = () => { out.push([window.__echo.gun().ads, window.__echo.weapon().ads]); if (out.length < 12) requestAnimationFrame(f); else res(out); }; f(); }));
      await page.mouse.up({ button: "right" });
      await page.waitForTimeout(600);
      checks[`${id}AimSteady`] = r.aim.every(([a, b]) => a === 1 && b === 1);
    }
    if (id === "longline") {
      await page.mouse.down({ button: "right" });
      await page.waitForTimeout(1200);
      r.scope = await page.evaluate(() => window.__echo.weapon());
      // the image the page really draws (a relative url() in a CSS variable once resolved to a missing file)
      r.scopeUrl = await page.evaluate(async () => {
        const m = /url\("?([^")]+)"?\)/.exec(getComputedStyle(document.querySelector(".scope")).backgroundImage);
        if (!m) return null;
        const res = await fetch(m[1]); // a missing file comes back as the page itself (200, text/html) from vite preview
        return { url: m[1], ok: res.ok && (res.headers.get("content-type") || "").startsWith("image/") };
      });
      await page.mouse.up({ button: "right" });
      checks.longlineScopeImage = r.scope.scopeShown && r.scope.scopeImage && !r.scope.gunDrawn && !!r.scopeUrl && r.scopeUrl.ok && r.scopeUrl.url.endsWith("fx/sniper/scope-overlay.webp");
    }
  }
  const final = await guns();
  await page.close();
  if (!only) {
    checks.flashImages = final.flashImages === 10;
    // 8 dropped (2 a magazine gun); each lies 20 s, so only the last few are still there at the end
    checks.magazinesDrop = final.magsDropped === 8 && final.magsLying >= 1 && final.magsLying <= 6;
  }

  // ---- no models: the box carbine, the drawn sounds, the reload still works
  const plain = await open("&models=0");
  await plain.waitForTimeout(500);
  await plain.mouse.down();
  await plain.waitForTimeout(60);
  await plain.mouse.up();
  await plain.waitForTimeout(300);
  await plain.keyboard.press("KeyR");
  await plain.waitForFunction(() => { const g = window.__echo.gun(); return g.reload === 0 && g.mag[g.slot] === 25; }, null, { timeout: 20000, polling: 50 }).catch(() => {});
  const boxes = { guns: await plain.evaluate(() => window.__echo.guns()), mag: (await plain.evaluate(() => window.__echo.gun())).mag[0] };
  checks.noModelsStillReloads = boxes.guns.arms.file === null && boxes.guns.animated.length === 0 && boxes.mag === 25 && Object.keys(boxes.guns.clips).length === 0;
  checks.noErrors = errors.length === 0;

  console.log(JSON.stringify({ results, final, boxes, errors: errors.slice(0, 5) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
