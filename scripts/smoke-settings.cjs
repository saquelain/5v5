// B9a settings smoke: the panel from the menu, every control applied live, a rebound key used in play, and all of
// it still there after a reload. Needs `npm run build` and a preview on :4173 (cd packages/client && npx vite
// preview --port 4173). Runs on Low. Usage: node scripts/smoke-settings.cjs [shot]
const { chromium } = require("playwright");
(async () => {
  const shot = process.argv[2];
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const url = "http://localhost:4173/?quality=low&bots=easy";
  await page.goto(url);
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  const before = await page.evaluate(() => window.__echo.settings());

  // open the panel: the menu panel gives way; a click on the backdrop doesn't start the game
  await page.click(".setbtn");
  const opened = await page.evaluate(() => ({ shown: !document.querySelector(".settings").hidden, panelHidden: getComputedStyle(document.querySelector(".overlay .panel")).display === "none" }));
  await page.mouse.click(1100, 400);
  await page.waitForTimeout(300);
  const stillMenu = await page.evaluate(() => ({ seat: window.__echo.seat().myId, overlay: window.__echo.menu().on }));

  // sliders (as a drag does: the value, then an input event), toggles, a swatch
  const slide = (k, v) =>
    page.evaluate(([k, v]) => {
      const i = document.querySelector(`.settings input[data-k="${k}"]`);
      i.value = String(v);
      i.dispatchEvent(new Event("input", { bubbles: true }));
    }, [k, v]);
  await slide("sens", 2);
  await slide("fov", 100);
  await slide("volume", 0.4);
  await slide("crossSize", 1.5);
  await page.click('.settings .tog[data-t="shake"]');
  await page.click('.settings .tog[data-t="invertY"]');
  await page.click('.settings [data-c="yellow"]');
  // rebind Reload to G; then Swap primary to G swaps (Reload gets T)... and back, so Reload ends on G
  await page.click('.settings .kb[data-a="reload"]');
  const waitText = await page.textContent('.settings .kb[data-a="reload"]');
  await page.keyboard.press("KeyG");
  await page.click('.settings .kb[data-a="cyclePrimary"]');
  await page.keyboard.press("KeyG");
  const swapped = await page.evaluate(() => window.__echo.settings().keys);
  await page.click('.settings .kb[data-a="reload"]');
  await page.keyboard.press("KeyG");
  // Esc while waiting cancels; Ctrl can't be bound
  await page.click('.settings .kb[data-a="jump"]');
  await page.keyboard.press("Escape");
  await page.click('.settings .kb[data-a="jump"]');
  await page.keyboard.press("ControlLeft");
  const applied = await page.evaluate(() => window.__echo.settings());
  const cross = await page.evaluate(() => {
    const c = document.querySelector(".hud > .crosshair");
    return { color: c.style.getPropertyValue("--xc"), size: c.style.getPropertyValue("--xs") };
  });
  const card = await page.evaluate(() => [...document.querySelectorAll(".keys div:not(.kh)")].map((d) => d.textContent).filter((t) => /reload/.test(t)));
  if (shot) await page.screenshot({ path: `${shot}-settings.png` });
  await page.keyboard.press("Escape"); // closes the panel
  const closed = await page.evaluate(() => ({ shown: !document.querySelector(".settings").hidden, panel: getComputedStyle(document.querySelector(".overlay .panel")).display !== "none" }));

  // play: the FOV and the rebound key in the game
  await page.click(".overlay", { position: { x: 1100, y: 400 } });
  await page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => window.__echo.devHoldBots(true));
  await page.waitForTimeout(2500); // spawn protection fades, the camera settles at its FOV
  const cam = await page.evaluate(() => window.__echo.camera());
  // fire a few rounds, then G reloads
  await page.mouse.down();
  await page.waitForFunction(() => window.__echo.gun().mag[0] < 25, null, { timeout: 5000 }).catch(() => {});
  await page.mouse.up();
  await page.keyboard.press("KeyG");
  const reloadG = await page.waitForFunction(() => window.__echo.gun().reload > 0, null, { timeout: 5000 }).then(() => true, () => false);

  // reload: everything was saved
  await page.reload();
  await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 60000 });
  const reloaded = await page.evaluate(() => window.__echo.settings());

  const near = (a, b, e = 0.6) => Math.abs(a - b) < e;
  const checks = {
    defaults: before.sens === 1 && before.fov === 112 && near(before.applied.baseFov, 80) && before.applied.shake === true && Object.keys(before.keys).length === 0,
    opens: opened.shown && opened.panelHidden && stillMenu.seat === 0 && stillMenu.overlay,
    liveApply: applied.applied.sensitivity === 0.0044 && applied.applied.invertY && !applied.applied.shake && near(applied.applied.volume, 0.4, 0.01) && near(applied.applied.baseFov, 2 * Math.atan(Math.tan((50 * Math.PI) / 180) / (16 / 9)) * (180 / Math.PI), 0.01),
    crosshair: cross.color === "#ffd84a" && cross.size === "1.5",
    rebind: waitText === "PRESS A KEY" && swapped.cyclePrimary === "KeyG" && swapped.reload === "KeyT" && applied.keys.reload === "KeyG" && !applied.keys.cyclePrimary && !applied.keys.jump,
    keyCard: card.some((t) => t.startsWith("Greload")),
    escCloses: !closed.shown && closed.panel,
    fovInGame: near(cam.fov, applied.applied.baseFov, 0.5),
    reboundKeyPlays: reloadG,
    saved: reloaded.sens === 2 && reloaded.fov === 100 && reloaded.keys.reload === "KeyG" && reloaded.crossColor === "yellow" && !reloaded.shake && reloaded.invertY,
    noErrors: errors.length === 0,
  };
  console.log(JSON.stringify({ before, opened, stillMenu, applied, cross, swapped, card, closed, cam, reloadG, reloaded: { sens: reloaded.sens, fov: reloaded.fov, keys: reloaded.keys }, errors }, null, 1));
  const failed = Object.keys(checks).filter((k) => !checks[k]);
  if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
  console.log(failed.length ? "SETTINGS SMOKE FAIL" : "SETTINGS SMOKE OK");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();
