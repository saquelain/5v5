// Start-up smoke (2026-12-24, after a playtest where a click left the player watching an empty town): if the game
// engine (the sim worker) never loads, a click keeps the menu up and the menu says to reload; a click before the
// match runs never hides the menu; a normal start still enters on the first click.
// Needs `npm run build` and a preview on :4173.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const open = async (blockWorker) => {
    const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    if (blockWorker) await page.route(/sim\.worker/, (r) => r.fulfill({ status: 404, body: "" }));
    await page.goto("http://localhost:4173/?quality=low&bots=easy&map=deadcity");
    return { page, errors };
  };
  const look = (page) => page.evaluate(() => ({ overlayShown: !document.querySelector(".overlay").hidden, alert: document.querySelector(".alert").hidden ? "" : document.querySelector(".alert").textContent, playing: window.__echo.playing, me: !!window.__echo.state() }));

  // ---- the engine never loads
  const dead = await open(true);
  await dead.page.waitForSelector(".overlay");
  await dead.page.waitForTimeout(4000);
  await dead.page.mouse.click(1100, 400);
  await dead.page.waitForTimeout(1500);
  const deadAfter = await look(dead.page);

  // ---- a normal start: wait for the match, then one click enters
  const ok = await open(false);
  await ok.page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  await ok.page.mouse.click(1100, 400);
  const seated = await ok.page.waitForFunction(() => !!window.__echo.state(), null, { timeout: 25000 }).then(() => true, () => false);
  const okAfter = await look(ok.page);

  const checks = {
    deadKeepsMenu: deadAfter.overlayShown && !deadAfter.playing,
    deadSaysReload: /COULD NOT START|HAS NOT STARTED/.test(deadAfter.alert) && /reload/i.test(deadAfter.alert),
    normalEnters: seated && okAfter.playing && !okAfter.overlayShown,
    normalNoAlert: okAfter.alert === "",
    noErrors: ok.errors.length === 0,
  };
  console.log(JSON.stringify({ deadAfter, okAfter, errors: ok.errors.slice(0, 3) }, null, 1));
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAIL ${failed.join(", ")}` : `PASS ${Object.keys(checks).length}/${Object.keys(checks).length}`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
