// Online smoke test (B7a): the real Node server (dev hooks on) and two real browser pages, Alice and Bob.
// Both join one room over WebSocket, see each other (named, not [BOT]), walk with near-zero correction, Alice shoots
// Bob and the server confirms the hit; nobody gets anyone else's private data; Bob leaves and a [BOT] takes his place.
// B8b: Bob's connection drops and his client gets the same seat back; a page reload does too; when he leaves for
// good his seat is held (8 s here), then a [BOT] drives his operative.
// B8c: the same server also serves the built client: a page from it opens a private room (?room=new, the code goes
// into the address bar), a second joins it by code (lower case), a third quick-plays into Alice's public match, and
// a wrong code is refused for good.
// B8a: Alice hits a strafing Bob by aiming where her screen draws him (lag compensation), with or without --lag.
// B7c: Bob's screen draws Alice from a snapshot buffer at a steady speed; ping is shown. With --lag the (dev) server's
// lag simulator delays both pages (150 ms round trip, ±30 ms jitter, 1 % loss; or --lag=<ms>,<jitter>,<loss %>) and the
// limits are the lagged ones. `npm run smoke:lag` = --lag.
// Usage: npm run build, then `npx vite preview --port 4173` in packages/client, then: node scripts/smoke-online.cjs [url] [screenshot] [--lag]
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const path = require("node:path");

(async () => {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--lag"));
  const lagArg = process.argv.find((a) => a.startsWith("--lag"));
  const LAG = !!lagArg;
  const [simLag, simJitter, simLoss] = lagArg && lagArg.includes("=") ? lagArg.split("=")[1].split(",").map(Number) : [150, 30, 1];
  const url = args[0] || "http://localhost:4173/";
  const shot = args[1];
  const lagQuery = LAG ? `&lag=${simLag}&jitter=${simJitter}&loss=${simLoss}` : "";
  const port = 8790 + Math.floor(Math.random() * 100);
  // one process (`node --import tsx`), so kill() stops the server itself: `npx tsx` left it running after every run,
  // and a later run that drew the same port quietly played on that old server (its old rooms, its old code)
  const server = spawn(process.execPath, ["--import", "tsx", path.join(__dirname, "../packages/server/src/index.ts")], { env: { ...process.env, PORT: String(port), ECHO_DEV: "1", BOTS: "easy", HOLD_MS: "8000", CLIENT_DIR: path.join(__dirname, "../packages/client/dist") }, stdio: ["ignore", "pipe", "pipe"] });
  let serverLog = "";
  server.stdout.on("data", (d) => (serverLog += d));
  server.stderr.on("data", (d) => (serverLog += d));
  for (let i = 0; i < 100 && !serverLog.includes(`listening on :${port}`); i++) await new Promise((r) => setTimeout(r, 100));
  if (!serverLog.includes(`listening on :${port}`)) {
    // never test against a server this run didn't start (a port in use, a crash): say so and stop
    console.log(serverLog);
    console.log(`ONLINE SMOKE FAIL: the game server didn't start on :${port}`);
    server.kill();
    process.exit(1);
  }
  const errors = [];
  let ok = false;
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const open = async (name) => {
      // small: two SwiftShader pages share the CPU, and a stalled main thread delays every message (B7c)
      const ctx = await browser.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(`${name}: ${e}`));
      page.on("console", (m) => m.type() === "error" && errors.push(`${name}: ${m.text()}`));
      // B16a: Low (see smoke.cjs). B16d: models=0 (boxes): two software-rendered pages decoding the art starved the
      // frame loop enough to fail "smooth" in 2 runs of 4; this smoke tests netcode, smoke-models tests the models
      await page.goto(`${url}?server=ws://localhost:${port}&name=${name}&bots=easy&quality=low&models=0${lagQuery}`);
      await page.waitForFunction(() => window.__echo && window.__echo.ready, null, { timeout: 20000 });
      return { page, ctx };
    };
    const A = await open("Alice");
    const B = await open("Bob");
    await A.page.click(".play");
    await A.page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {}); // B9a: the click takes the seat
    await B.page.click(".play");
    await B.page.waitForFunction(() => window.__echo.playing, null, { timeout: 15000 }).catch(() => {}); // B9a: the click takes the seat
    await B.page.waitForTimeout(800);
    const netA = await A.page.evaluate(() => window.__echo.net());
    const netB = await B.page.evaluate(() => window.__echo.net());
    const rosterA = await A.page.evaluate(() => window.__echo.combat().players);
    const rosterB = await B.page.evaluate(() => window.__echo.combat().players);
    const humansSeenByA = rosterA.filter((p) => !p.isBot).map((p) => p.name).sort();
    const humansSeenByB = rosterB.filter((p) => !p.isBot).map((p) => p.name).sort();
    const botsTagged = rosterA.filter((p) => p.isBot).every((p) => p.name.startsWith("[BOT] "));
    const overlayOnline = await A.page.evaluate(() => document.querySelector(".overlay").textContent.includes("ONLINE on ws://"));

    // Alice walks forward 1.5 s: prediction vs the server's answer
    await A.page.evaluate(() => window.__echo.devShield());
    await A.page.evaluate(() => window.__echo.devTeleport(-22, 0.05, -17));
    await A.page.waitForTimeout(400);
    const a0 = await A.page.evaluate(() => window.__echo.state());
    await A.page.keyboard.down("KeyW");
    let maxCorr = 0;
    const seen = []; // where Bob's screen draws Alice, while she walks (B7c)
    for (let i = 0; i < 15; i++) {
      await A.page.waitForTimeout(100);
      maxCorr = Math.max(maxCorr, (await A.page.evaluate(() => window.__echo.net())).correction);
      const [aNow, bNet] = await Promise.all([A.page.evaluate(() => window.__echo.state()), B.page.evaluate(() => window.__echo.net())]);
      const near = bNet.drawn.filter((d) => d.alive).sort((p, q) => Math.hypot(p.x - aNow.x, p.z - aNow.z) - Math.hypot(q.x - aNow.x, q.z - aNow.z))[0];
      if (near) seen.push({ t: bNet.t, x: near.x, z: near.z, ax: aNow.x, az: aNow.z, node: Date.now(), behind: Math.hypot(near.x - aNow.x, near.z - aNow.z) });
    }
    await A.page.keyboard.up("KeyW");
    await A.page.waitForTimeout(500);
    const a1 = await A.page.evaluate(() => window.__echo.state());
    const cB = await B.page.evaluate(() => window.__echo.combat());
    const aliceOnB = cB.players.find((p) => p.name === "Alice");
    const walked = Math.hypot(a1.x - a0.x, a1.z - a0.z);
    // B7b: if Alice is Bob's enemy she has no position in his roster, only an anonymous body near where she is
    const sameSquad = aliceOnB.squad === cB.me.squad;
    const aliceAnon = sameSquad || aliceOnB.x === null;
    const seenAt = sameSquad ? aliceOnB : cB.bodies.reduce((best, b) => (Math.hypot(b.x - a1.x, b.z - a1.z) < Math.hypot(best.x - a1.x, best.z - a1.z) ? b : best));
    const seenGap = Math.hypot(seenAt.x - a1.x, seenAt.z - a1.z);
    const bodyFieldsSame = new Set(cB.bodies.map((b) => b.keys)).size === 1;
    // B7c smoothness: Alice's drawn speed on Bob's screen between samples, against her real average speed
    // Alice's own speed between samples (Node clock). At ~10 fps her client makes < 1 s of input per real second
    // (frame dt is capped), so she runs slower than 5 m/s here: compare with what she really did, while moving.
    const aSpeeds = [];
    for (let i = 1; i < seen.length; i++) aSpeeds.push(Math.hypot(seen[i].ax - seen[i - 1].ax, seen[i].az - seen[i - 1].az) / ((seen[i].node - seen[i - 1].node) / 1000));
    const moving = aSpeeds.filter((v) => v > 1).sort((p, q) => p - q);
    const avgSpeed = moving.length ? moving[Math.floor(moving.length / 2)] : 0;
    const speeds = [];
    for (let i = 1; i < seen.length; i++) speeds.push(Math.hypot(seen[i].x - seen[i - 1].x, seen[i].z - seen[i - 1].z) / ((seen[i].t - seen[i - 1].t) / 1000));
    // skip the start (on Bob's screen she starts 100 ms + latency later); only while she still ran on her own screen
    // (Bob draws her ~0.2 s ≈ 1–2 samples later: judge a drawn interval only if she ran in the two before it)
    const mid = speeds.filter((v, i) => i >= 4 && aSpeeds[i - 2] > 1 && aSpeeds[i - 1] > 1);
    // judged against her real speed in the two samples before (Bob draws her that late), not the walk's median: a
    // starved headless page really slows her down for half a second, and drawing that faithfully isn't jerky
    let jerky = 0;
    for (let i = 4; i < speeds.length; i++) {
      if (!(aSpeeds[i - 2] > 1 && aSpeeds[i - 1] > 1)) continue; // the same intervals as `mid`
      const lo = Math.min(aSpeeds[i - 2], aSpeeds[i - 1]);
      const hi = Math.max(aSpeeds[i - 2], aSpeeds[i - 1]);
      if (speeds[i] < lo * 0.5 || speeds[i] > hi * 1.6) jerky++;
    }
    const netB2 = await B.page.evaluate(() => window.__echo.net());
    const netA2 = await A.page.evaluate(() => window.__echo.net());
    const heldPct = (100 * netB2.framesHeld) / Math.max(1, netB2.framesDrawn);

    await A.page.evaluate(() => window.__echo.devHoldBots(true)); // no bot shoots Bob (or Alice) during the shots
    // B16d: bots may have killed Bob before the hold (map changes move their routes: LESSONS 58): shoot a live,
    // unprotected Bob, as the strafe step below does
    await B.page.waitForFunction(() => { const m = window.__echo.combat().me; return m.alive && !m.protected; }, null, { timeout: 20000, polling: 100 }).catch(() => {});
    // B16d: a lane in the yard with no held body on it (Bob's strafe box and the 5 m to Alice): bots stand wherever the
    // hold caught them, and a map change moves that (LESSONS 58): one between them took Alice's shot
    // B16e: up to 3 tries: enemy Phantom decoys keep replaying while the bots are held, and one can walk into the
    // lane after it was picked (a hit marker, no damage to Bob). Bob must still take a hit for the check to pass.
    let bobNow, LX, LZ, bHp0, bobAtShot, aliceAtShot, bAfter, hit, lastA;
    let staticTries = 0;
    for (; staticTries < 3; ) {
      staticTries++;
      if (staticTries > 1) {
        await B.page.waitForFunction(() => { const m = window.__echo.combat().me; return m.alive && !m.protected; }, null, { timeout: 20000, polling: 100 }).catch(() => {});
        await B.page.waitForTimeout(1500); // let a decoy's 6 s replay run on
      }
      bobNow = await B.page.evaluate(() => window.__echo.state());
      ([LX, LZ] = await A.page.evaluate(
        ({ lanes, bob }) => {
          const others = window.__echo.drawnAt(performance.now()).filter((d) => d.alive && Math.hypot(d.x - bob.x, d.z - bob.z) > 0.6);
          return lanes.find(([x, z]) => others.every((d) => !(Math.abs(d.x - x) < 4.2 && d.z > z - 1.2 && d.z < z + 6.2))) ?? lanes[0];
        },
        { lanes: [[-18, -18], [-24, -18], [-18, -25]], bob: { x: bobNow.x, z: bobNow.z } },
      ));
      // Alice shoots Bob: both teleported into the open yard, Bob 5 m in front (Bob has no protection), Alice shielded
      await B.page.evaluate(([x, z]) => window.__echo.devTeleport(x, 0.05, z), [LX, LZ]);
      await A.page.evaluate(([x, z]) => window.__echo.devTeleport(x, 0.05, z + 5), [LX, LZ]);
      await A.page.waitForTimeout(600);
      await A.page.evaluate(() => window.__echo.setLook(0, Math.atan2(1.0 - 1.62, 5)));
      await A.page.waitForTimeout(900);
      bHp0 = (await B.page.evaluate(() => window.__echo.combat())).me.hp;
      bobAtShot = await B.page.evaluate(() => ({ s: window.__echo.state(), me: window.__echo.combat().me }));
      aliceAtShot = await A.page.evaluate(() => ({ s: window.__echo.state(), cam: window.__echo.camera() }));
      await A.page.mouse.down();
      // under pointer lock the driver reports one bogus jump back to (0,0) on mousedown; at this small viewport it is
      // under the 400 px filter and would turn Alice away from Bob: look again (LESSONS 32)
      await A.page.evaluate(() => window.__echo.setLook(0, Math.atan2(1.0 - 1.62, 5)));
      hit = null;
      lastA = null;
      for (let t = 0; t < 30; t++) {
        await A.page.waitForTimeout(100);
        const c = await A.page.evaluate(() => window.__echo.combat());
        lastA = c;
        if (c.hitsShown >= 1) {
          hit = c;
          break;
        }
      }
      await A.page.mouse.up();
      await B.page.waitForTimeout(400);
      bAfter = await B.page.evaluate(() => window.__echo.combat());
      if (hit && bAfter.damageTaken > 0 && bAfter.me.hp < bHp0) break;
    }
    // B8a lag compensation: Bob strafes left and right 5 m in front of Alice; Alice's page aims every frame at where
    // Bob is DRAWN on her screen (100 ms + latency behind where he is) and taps the trigger. The server must judge
    // each shot against that moment: without lag compensation these shots trail him by a body width or more.
    const aliceSquad = rosterA.find((p) => p.name === "Alice").squad;
    // Bob starts this at full health: the static shots left him at 16–72 hp (or dead), and a kill in the middle
    // respawns him across the map. So: die if hurt, then wait for the respawn and the end of spawn protection.
    if ((await B.page.evaluate(() => window.__echo.combat().me)).hp < 100) await B.page.evaluate(() => window.__echo.devDie());
    await B.page.waitForFunction(() => { const m = window.__echo.combat().me; return m.alive && !m.protected && m.hp === 100; }, null, { timeout: 20000, polling: 100 }).catch(() => {});
    await B.page.evaluate(([x, z]) => window.__echo.devTeleport(x, 0.05, z), [LX, LZ]);
    await A.page.evaluate(([x, z]) => window.__echo.devTeleport(x, 0.05, z + 5), [LX, LZ]);
    await B.page.evaluate(() => window.__echo.setLook(0, 0)); // facing -z: D runs +x, A runs -x
    await A.page.waitForTimeout(800);
    await A.page.evaluate(([mySquad, LX, LZ]) => {
      // aim inside the game's own frame, before its inputs are made, at what that frame draws
      window.__echo.onFrame((now) => {
        const e = window.__echo;
        const me = e.state();
        if (!me) return;
        // B16d: Bob is the enemy body on his strafe line (z = LZ, x = LX ± 3), not the one nearest Alice: a held [BOT]
        // can stand near her (map changes move bot routes: LESSONS 58), and she aimed at it
        const foes = e.drawnAt(now).filter((d) => d.alive && d.squad !== mySquad && Math.hypot(d.x - me.x, d.z - me.z) < 9 && Math.abs(d.z - LZ) < 1.5 && Math.abs(d.x - LX) < 4.5);
        foes.sort((u, v) => Math.abs(u.z - LZ) - Math.abs(v.z - LZ));
        const f = foes[0];
        if (f) {
          const dist = Math.hypot(f.x - me.x, f.z - me.z);
          e.setLook(Math.atan2(-(f.x - me.x), -(f.z - me.z)), Math.atan2(1.0 - 1.62, dist));
        }
        window.__aimAt = f ? { x: f.x, z: f.z } : null;
      });
    }, [aliceSquad, LX, LZ]);
    let strafing = true;
    const strafe = (async () => {
      for (let leg = 0; strafing; leg++) {
        const key = leg % 2 ? "KeyA" : "KeyD";
        await B.page.keyboard.down(key);
        await B.page.waitForTimeout(leg === 0 ? 350 : 700); // start in the middle: legs of about 3 m each way
        await B.page.keyboard.up(key);
      }
    })();
    await B.page.waitForTimeout(500);
    const mv0 = { a: await A.page.evaluate(() => window.__echo.combat()), b: await B.page.evaluate(() => window.__echo.combat()) };
    const leads = [];
    let firstTap = null; // if Alice never aims at Bob: where he is, and whether her screen draws anything near him
    let taps = 0;
    let mvHits = 0;
    for (; taps < 10 && mvHits < 2; taps++) {
      // how far Bob really is from where Alice sees him, at the moment she fires
      // under lag, fire mid-leg: within ~0.1 s of a turn he is drawn about where he really is, and a hit there proves
      // nothing about lag compensation (2 of ~16 lag runs fired both taps there: median lead 0.14 and 0.46 m)
      let drawnAt = null;
      let lead = 0;
      for (let w = 0; w < 30; w++) {
        drawnAt = await A.page.evaluate(() => window.__aimAt);
        const real = await B.page.evaluate(() => window.__echo.state());
        lead = drawnAt ? Math.hypot(real.x - drawnAt.x, real.z - drawnAt.z) : 0;
        if (!LAG || lead > 0.6) break;
        await A.page.waitForTimeout(30);
      }
      if (drawnAt) leads.push(lead);
      if (!firstTap) {
        const bob = await B.page.evaluate(() => ({ s: window.__echo.state(), alive: window.__echo.combat().me.alive }));
        const drawn = await A.page.evaluate(() => window.__echo.drawnAt(performance.now()).filter((d) => d.alive));
        const near = drawn.length && bob.s ? Math.min(...drawn.map((d) => Math.hypot(d.x - bob.s.x, d.z - bob.s.z))) : null;
        firstTap = { bob: bob.s ? [+bob.s.x.toFixed(1), +bob.s.z.toFixed(1)] : null, bobAlive: bob.alive, aim: drawnAt ? [+drawnAt.x.toFixed(1), +drawnAt.z.toFixed(1)] : null, drawnNearBobM: near === null ? null : +near.toFixed(2) };
      }
      await A.page.mouse.down();
      await A.page.waitForTimeout(60);
      await A.page.mouse.up();
      await A.page.waitForTimeout(500); // recoil settles; the hit comes back
      mvHits = (await A.page.evaluate(() => window.__echo.combat())).hitsShown - mv0.a.hitsShown;
    }
    strafing = false;
    await strafe;
    await A.page.evaluate(() => window.__echo.onFrame(null));
    await A.page.waitForTimeout(400);
    const mv1 = { a: await A.page.evaluate(() => window.__echo.combat()), b: await B.page.evaluate(() => window.__echo.combat()) };
    leads.sort((u, v) => u - v);
    const strafeShot = {
      taps,
      shotsFired: mv1.a.shotsFired - mv0.a.shotsFired,
      hitsShown: mv1.a.hitsShown - mv0.a.hitsShown,
      bobDamage: mv1.b.damageTaken - mv0.b.damageTaken,
      bobHp: mv1.b.me.hp,
      leadMedianM: leads.length ? +leads[leads.length >> 1].toFixed(2) : null,
      leadsM: leads.map((v) => +v.toFixed(2)),
      firstTap,
    };

    if (shot) await B.page.screenshot({ path: shot });
    const leaksA = (await A.page.evaluate(() => window.__echo.net())).othersPrivate;
    const leaksB = (await B.page.evaluate(() => window.__echo.net())).othersPrivate;

    // B8b reconnect 1: Bob's connection drops (as a network failure would). His client reconnects by itself, asks
    // for the seat with its token and gets the same operative back; Alice never sees him turn into a bot.
    const bobId = (await B.page.evaluate(() => window.__echo.net())).myId;
    // the shots above may have killed him: wait until he is back. The bots stay held until he has walked: released
    // before the shield (as they were), one could kill the 16-44 hp Bob in that gap, and a dead Bob can't walk
    await B.page.waitForFunction(() => window.__echo.combat().me.alive, null, { timeout: 20000, polling: 100 }).catch(() => {});
    await B.page.evaluate(() => window.__echo.devShield());
    const tDrop = Date.now();
    await B.page.evaluate(() => window.__echo.devDrop());
    await B.page.waitForFunction(() => window.__echo.net().resumes >= 1 && window.__echo.net().status === "open", null, { timeout: 15000, polling: 100 }).catch(() => {});
    const drop = await B.page.evaluate(() => window.__echo.net());
    const backInMs = Date.now() - tDrop;
    const bobOnA = (await A.page.evaluate(() => window.__echo.combat().players)).find((p) => p.id === bobId);
    // and he can move again (the new client numbers its inputs from 1; the server forgot the old ones)
    await B.page.waitForFunction(() => !!window.__echo.state(), null, { timeout: 5000 }).catch(() => {});
    const bx0 = await B.page.evaluate(() => window.__echo.state());
    await B.page.keyboard.down("KeyW");
    // walk until he has moved (headless frame rates vary a lot: wait for the state, LESSONS 27), at most 3 s
    await B.page.waitForFunction((p0) => { const s = window.__echo.state(); return !!s && !!p0 && Math.hypot(s.x - p0.x, s.z - p0.z) > 1.5; }, bx0, { timeout: 3000, polling: 50 }).catch(() => {});
    await B.page.keyboard.up("KeyW");
    await B.page.waitForTimeout(500);
    const bx1 = await B.page.evaluate(() => window.__echo.state());
    const movedAfter = bx0 && bx1 ? Math.hypot(bx1.x - bx0.x, bx1.z - bx0.z) : 0;
    await A.page.evaluate(() => window.__echo.devHoldBots(false));
    // why he didn't move, if he didn't: dead, unshielded (a lost devShield), inputs stuck, or no pointer lock
    const bobAfterWalk = await B.page.evaluate(() => { const c = window.__echo.combat().me; const n = window.__echo.net(); return { alive: c && c.alive, protected: c && c.protected, hp: c && c.hp, pending: n.pending, status: n.status, locked: document.pointerLockElement !== null }; });
    // B8b reconnect 2: Bob reloads the page: the tab kept the token, so the new page gets the same seat
    const tReload = Date.now();
    await B.page.reload();
    await B.page.waitForFunction(() => window.__echo && window.__echo.net, null, { timeout: 20000, polling: 50 }).catch(() => {});
    const scriptMs = Date.now() - tReload; // the new page's code is running (it joins as soon as its socket opens)
    await B.page.waitForFunction(() => window.__echo && window.__echo.ready && window.__echo.net().myId > 0, null, { timeout: 20000, polling: 100 }).catch(() => {});
    const seatedMs = Date.now() - tReload;
    const reload = await B.page.evaluate(() => window.__echo.net());
    const reloadReady = await B.page.evaluate(() => !!(window.__echo && window.__echo.ready));
    const reloadPlaying = await B.page.evaluate(() => !!(window.__echo && window.__echo.playing));
    const reconnect = {
      bobId,
      afterDrop: { id: drop.myId, resumes: drop.resumes, reconnects: drop.reconnects, status: drop.status, backInMs },
      bobOnA: bobOnA ? { name: bobOnA.name, isBot: bobOnA.isBot } : null,
      movedAfter: +movedAfter.toFixed(2),
      walkFrom: bx0 ? [+bx0.x.toFixed(1), +bx0.z.toFixed(1)] : null,
      walkTo: bx1 ? [+bx1.x.toFixed(1), +bx1.z.toFixed(1)] : null,
      bobAfterWalk,
      afterReload: { id: reload.myId, resumes: reload.resumes, status: reload.status, disconnected: reload.disconnected, room: reload.room, messagesIn: reload.messagesIn, reconnects: reload.reconnects, ready: reloadReady, playing: reloadPlaying, scriptMs, seatedMs },
    };

    // Bob leaves for good: his seat is held (HOLD_MS = 8 s here, 30 s normally), then a [BOT] drives his operative.
    // (3 s was shorter than a page reload on a slow machine, 2.6-4.0 s measured: the seat went to a bot mid-reload.)
    const bobSquad = rosterA.find((p) => p.name === "Bob").squad;
    await B.ctx.close();
    await A.page.waitForTimeout(1500);
    const heldOnA = (await A.page.evaluate(() => window.__echo.combat().players)).find((p) => p.id === bobId);
    const healthHeld = await (await fetch(`http://localhost:${port}/health`)).json();
    await A.page.waitForTimeout(8500);
    const afterLeave = await A.page.evaluate(() => window.__echo.combat().players);
    const health = await (await fetch(`http://localhost:${port}/health`)).json();
    const netEnd = await A.page.evaluate(() => window.__echo.net());

    // B8c rooms, on pages the game server serves itself (same address, no ?server)
    const base = `http://localhost:${port}`;
    const redirect = await fetch(base + "/", { redirect: "manual" });
    const openHere = async (name, query, waitReady = true) => {
      const ctx = await browser.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(`${name}: ${e}`));
      page.on("console", (m) => m.type() === "error" && !/no such room/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
      await page.goto(`${base}/?${query}&name=${name}&bots=easy&quality=low`);
      // a refused join never gets a world: wait for the page's hook only
      await page.waitForFunction((r) => window.__echo && (!r || window.__echo.ready), waitReady, { timeout: 20000 });
      return { page, ctx };
    };
    // B9a: a page watches its room from the menu; the click takes the seat
    const roomOn = (pg) =>
      pg
        .waitForFunction(() => window.__echo.net().room !== "", null, { timeout: 15000 })
        .then(() => pg.click(".play"))
        .then(() => pg.waitForFunction(() => window.__echo.net().myId > 0, null, { timeout: 15000 }))
        .then(() => pg.evaluate(() => window.__echo.net()))
        .catch(() => null);
    const C = await openHere("Cara", "room=new");
    const netC = await roomOn(C.page);
    const code = netC ? netC.room : "";
    const urlC = C.page.url();
    const roomText = await C.page.evaluate(() => document.querySelector(".room").textContent);
    const D = await openHere("Dan", `room=${code.toLowerCase()}`);
    const netD = await roomOn(D.page);
    await C.page.waitForTimeout(600);
    const caraSees = (await C.page.evaluate(() => window.__echo.combat().players)).filter((p) => !p.isBot).map((p) => p.name).sort();
    const E = await openHere("Eve", "online");
    const netE = await roomOn(E.page);
    const aliceRoom = (await A.page.evaluate(() => window.__echo.net())).room;
    const X = await openHere("Xan", "room=ZZZQ", false);
    await X.page.waitForFunction(() => /DISCONNECTED/.test(document.querySelector(".alert").textContent), null, { timeout: 10000 }).catch(() => {});
    const xNote = await X.page.evaluate(() => document.querySelector(".alert").textContent);
    const xNet = await X.page.evaluate(() => window.__echo.net());
    const healthRooms = await (await fetch(base + "/health")).json();
    const rooms = {
      redirect: `${redirect.status} ${redirect.headers.get("location")}`,
      privateCode: code,
      privateFlag: netC ? netC.roomPrivate : null,
      urlHasCode: urlC.includes(`room=${code}`) && !urlC.includes("room=new"),
      roomText,
      danRoom: netD ? netD.room : null,
      caraSees,
      eveRoom: netE ? netE.room : null,
      aliceRoom,
      eveNotPrivate: netE ? !netE.roomPrivate : null,
      wrongCode: { note: xNote.slice(0, 60), status: xNet.status, reconnects: xNet.reconnects },
      health: healthRooms,
    };
    for (const x of [C, D, E, X]) await x.ctx.close().catch(() => {});

    const result = {
      net: { a: netA.status, b: netB.status, kind: netA.kind, kbIn: Math.round(netEnd.bytesIn / 1024), msgs: netEnd.messagesIn, kbPerMsg: +(netEnd.bytesIn / 1024 / netEnd.messagesIn).toFixed(2) },
      roster: { a: rosterA.length, b: rosterB.length, humansSeenByA, humansSeenByB, botsTagged, overlayOnline },
      move: { walked: +walked.toFixed(2), maxCorrection: +maxCorr.toFixed(4), aliceOnBGap: +seenGap.toFixed(2) },
      feel: { lag: LAG, pingA: netA2.ping && +netA2.ping.toFixed(1), pingShownA: netA2.pingShown, interpMs: netB2.interpMs, drawnSpeeds: speeds.map((v) => +v.toFixed(2)), aliceSpeeds: aSpeeds.map((v) => +v.toFixed(2)), judged: mid.length, avgSpeed: +avgSpeed.toFixed(2), jerky, behindM: seen.map((x) => +x.behind.toFixed(2)), heldPct: +heldPct.toFixed(1) },
      strafeShot,
      shoot: { tries: staticTries, lane: [LX, LZ], bobAtShot: { x: bobAtShot.s && +bobAtShot.s.x.toFixed(2), z: bobAtShot.s && +bobAtShot.s.z.toFixed(2), alive: bobAtShot.me.alive, prot: bobAtShot.me.protected }, aliceAtShot: { x: +aliceAtShot.s.x.toFixed(2), z: +aliceAtShot.s.z.toFixed(2), yaw: +aliceAtShot.cam.yaw.toFixed(2), pitch: +aliceAtShot.cam.pitch.toFixed(2) }, shotsFiredA: lastA ? lastA.shotsFired : 0, aliveA: lastA ? lastA.me.alive : null, killfeedA: lastA ? lastA.killsSeen : 0, hitsShownA: hit ? hit.hitsShown : 0, bobHpBefore: bHp0, bobHpAfter: bAfter.me.hp, bobDamageTaken: bAfter.damageTaken },
      privacy: { othersPrivateA: leaksA, othersPrivateB: leaksB, sameSquad, aliceAnon, bodiesOnB: cB.bodies.length, bodyFieldsSame },
      reconnect,
      rooms,
      leave: { heldName: heldOnA ? heldOnA.name : null, awayWhileHeld: healthHeld.away, sameIdNowBot: (afterLeave.find((p) => p.id === bobId) || {}).name || null, players: afterLeave.length, bobGone: !afterLeave.some((p) => p.name === "Bob"), bobSquad: afterLeave.filter((p) => p.squad === bobSquad).map((p) => p.name) },
      health,
      errors,
    };
    console.log(JSON.stringify(result, null, 1));
    // named checks: a failing run says which (B8b)
    const checks = {
      connected: netA.status === "open" && netB.status === "open" && netA.kind === "socket" && rosterA.length === 6 && rosterB.length === 6,
      named: humansSeenByA.join() === "Alice,Bob" && humansSeenByB.join() === "Alice,Bob" && botsTagged && overlayOnline,
      walk: walked > 3 && maxCorr < (LAG ? 0.25 : 0.05) && seenGap < 1.0,
      ping: netA2.pongs >= 2 && netA2.pingShown !== "" && (LAG ? netA2.ping > simLag && netA2.ping < simLag + 450 : netA2.ping < 400),
      smooth: netB2.interpMs === 100 && seen.length >= 12 && mid.length >= 5 && jerky <= (LAG ? 2 : 1) && heldPct < (LAG ? 15 : 5),
      staticHit: !!hit && bAfter.damageTaken > 0 && bAfter.me.hp < bHp0,
      strafeHit: strafeShot.hitsShown >= 2 && strafeShot.bobDamage > 0 && strafeShot.taps <= 6 && (!LAG || strafeShot.leadMedianM > 0.5),
      privacy: leaksA === 0 && leaksB === 0 && aliceAnon && bodyFieldsSame && cB.bodies.length === 3, // R1: 3v3, Alice on the other team
      size: netEnd.bytesIn / netEnd.messagesIn < 750,
      leave: afterLeave.length === 6 && afterLeave.filter((p) => p.squad === bobSquad).every((p) => p.name.startsWith("[BOT]")) && health.humans === 1 && health.away === 0,
      noErrors: errors.length === 0,
      dropResume: reconnect.afterDrop.id === bobId && reconnect.afterDrop.resumes >= 1 && reconnect.afterDrop.status === "open" && reconnect.afterDrop.backInMs < 8000,
      seenAsBob: !!reconnect.bobOnA && reconnect.bobOnA.name === "Bob" && !reconnect.bobOnA.isBot,
      movesAfter: reconnect.movedAfter > 1 && reconnect.movedAfter < 8, // walked, not teleported (a respawn would also "move")
      reloadResume: reconnect.afterReload.id === bobId && reconnect.afterReload.resumes === 1,
      rooms: rooms.redirect === "302 /?online" && /^[A-HJKMNP-Z]{4}$/.test(code) && rooms.privateFlag === true && rooms.urlHasCode &&
        roomText === `PRIVATE ROOM ${code} · THE BLACKSITE · invite: ${base}/?room=${code}&map=blacksite` && rooms.danRoom === code && caraSees.join() === "Cara,Dan" &&
        rooms.eveRoom === aliceRoom && rooms.eveNotPrivate === true && /no such room/.test(xNote) && xNet.status === "closed" && xNet.reconnects === 0 &&
        healthRooms.rooms === 2,
      heldThenBot: !!heldOnA && heldOnA.name === "Bob" && healthHeld.away === 1 && String((afterLeave.find((p) => p.id === bobId) || {}).name).startsWith("[BOT] "),
    };
    const failed = Object.keys(checks).filter((k) => !checks[k]);
    if (failed.length) console.log("FAILED CHECKS: " + failed.join(", "));
    ok = failed.length === 0;
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(ok ? "ONLINE SMOKE OK" : "ONLINE SMOKE FAIL");
  process.exit(ok ? 0 : 1);
})();
