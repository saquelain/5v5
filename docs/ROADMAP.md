# ECHO PROTOCOL: Roadmap & Progress

One **batch** = one Claude session, sized to finish cleanly. Do the first unticked batch, and only that one.
Every batch ends with: build passes, type-check passes, the user can playtest it, and the Progress Log is updated.

## Phase 0: Planning
- [x] **B0: Design docs.** CLAUDE.md, GDD, TECH, ROADMAP, LESSONS.

## Phase 1: Core playable (offline, vs bots). Goal: genuinely fun solo
- [x] **B1: Scaffold + greybox + movement**
  - npm workspaces (shared/client/server), Vite, TS strict, Vitest, scripts from TECH.md.
  - BLACKSITE greybox as box data, with zones, spawns, sites and terminals marked. Merged-mesh renderer with basic lighting.
  - FPS controller in `shared/sim/movement.ts`: walk, sprint, crouch, jump, gravity, AABB collision, stairs and ramps. Pointer lock.
  - Sim runs in a Web Worker through LocalTransport (the architecture from day 1).
  - *Done when:* you can walk the whole map at 60 fps, with no falling through floors or snagging on walls.
- [x] **B2: Gunplay**
  - Hitscan weapons from the constants table: Carbine, Wasp, Breacher, Sidewinder. Recoil patterns, spread, ADS, reload, switching.
  - Viewmodel with recoil kick and reload motion. Muzzle flash, tracers, impact decals.
  - Synth gun sounds, hit marker, headshot sound, damage numbers off by default.
  - Static target dummies with health.
  - *Done when:* each gun feels distinct and shooting feels instant.
- [x] **B3: Combat loop**: health, damage, death, killfeed, respawn timer, spectate teammate, squads (4×2), damage direction indicator.
- [x] **B4a: Echo v1, sound**: SoundEvents (shots, running steps, landings, reloads), residual echoes 5–8 s later with the audio tell, HRTF positional audio with occlusion, sound ring HUD (hollow marker = echo). Tests for residual timing.
- [x] **B4b: Echo v1, Phantom & Scan**: Phantom (Q) with a 6 s ring buffer, phantom ripple-on-hit, Scan Pulse gadget (F). Tests for the phantom buffer.
- [x] **B5a: Bots v1, brain**: auto-built nav graph checked with the real movement code, A* paths, perception (sight plus SoundEvents only, fooled by echoes by difficulty), states (roam, investigate, fight, retreat below 35 HP), difficulty (easy/normal/hard), `[BOT]` tag. Replaces the B3 sparring bots.
- [x] **B5b: Bots v1, character**: personalities (Aggressive, Defensive, Patient, Opportunist, Chaotic), cover points, Phantom and Scan Pulse usage.
- [x] **B6a: BLACKSITE loop**: cores (2 of 6 sites, new one 20 s after an extraction), hold-E pickup, carrying rules, core hum, rotating terminals with warning, contested extraction, scoring to 5, 7-min timer, match end + results + "Play again" in one click, bot objective roles (fetch, carry, escort, hunt/ambush).
- [x] **B6b: map events**: one per match at 3:00 with a 5 s warning (Power Failure / Lockdown / Alarm Sweep), bots react to each, `?event=` forces one for playtests.
- [x] **B6c: match-end awards cards, Tab scoreboard.**
  - **Phase 1 gate:** the user playtests 3+ matches. If it isn't fun, fix that before Phase 2. *(Passed 2026-12-22 on the Pages preview: "felt good. make it more premium.")*

## Phase 2: Real online multiplayer
- [x] **B7a: Server + codec**: Node WS room running the same World (bots fill empty slots, humans take a bot's place, a leaver becomes a bot again, Play again restarts for everyone), msgpackr codec with tests, SocketTransport (`?server=ws://…`), one per-viewer snapshot builder for worker and server (private part, owner-only scan events), input sanitizing, health check.
- [x] **B7b: Wire privacy + size budget**: enemies and their phantoms as one anonymous body list (per-viewer keys, re-keyed when a phantom appears), event ids that would tie an enemy to a body removed, enemy-carried core positions hidden, snapshots under the TECH.md 600-byte budget (stream codec, quantized bodies, slow lane for names and stats).
- [x] **B7c: Netcode feel**: a 100 ms entity interpolation buffer online (50 ms offline: no lag compensation until B8), a lag/jitter/loss simulator (`?lag=&jitter=&loss=`, applied by the worker or a dev server, order kept) to tune prediction and reconciliation against, ping/pong and a ping display.
- [x] **B8a: Lag-compensated hits**: a human's shot is judged against where the targets were on that player's screen (the render tick sent with each input, at most 250 ms back), players and phantoms alike; same code offline and online.
- [x] **B8b: Resilience**: reconnect within 30 s (same seat and operative, by token; the client retries by itself), a [BOT] takes a leaver's operative over where it is, a joiner replaces a dead bot first and never a carrier if it can help it, and each client is sent only the sounds it can hear.
- [x] **B8c: Rooms & matchmaking**: up to 20 rooms per server (`MAX_ROOMS`), quick play into the fullest public match with a free seat, private rooms by 4-letter code (`?room=new`, invite link in the menu), idle rooms close, the server can serve the built client (`?online`), a Render blueprint and `npm start`.
- [ ] **B8d: Deploy**: the user connects the repo in Render (or picks Fly), checks `/health` and two browsers on the live URL. Needs the user's account and an explicit yes; nothing to build unless the host differs.
  - **Phase 2 gate:** 2+ real people on different networks play a full match.

## Phase 3: Content & depth (one batch each, playtest between)
- [ ] **B9: Front-end**: main menu with operative showcase, settings (sens, FOV, volume, crosshair, quality, keybinds, screen shake), 90-second interactive tutorial.
  - Found in B16c: the player is in the match from page load, so bots can kill them on the menu before their first click. Keep them out of it (or protected) until they enter.
- [ ] **B10: Characters**: GHOST, SPECTRE, WRAITH plus character select.
- [ ] **B11: Weapons**: Longline sniper, Tracer, loadout screen.
- [ ] **B12: Mission conditions** plus 2 more map events.
- [ ] **B13: Progression**: XP, levels, unlocks, weapon mastery, daily challenges, local and SDK save.
- [ ] **B14: Map 2**: DEAD CITY.
- [ ] **B15: Gadgets**: Flash, Door Sensor, EMP. Characters VEX, BRICK, ZERO (split if big).

## Phase 4: Polish
- [x] **B16a: Look (moved ahead of B8d/B9, see Decision Changes)**: baked AO on a subdivided map mesh, PBR materials with generated normal and roughness maps, a dim reflection environment, post chain (bloom, grade, ACES, vignette, grain, SMAA), night sky, HDR lamp fixtures with light shafts and dust, warm yard lamps; High/Low with an automatic drop to Low.
- [x] **B16b: Combat FX**: muzzle flash, smoke and casings, glowing travelling tracers, sparks, embers, dust and scorch marks, hit and kill bursts, a stronger kill marker, render-only screen shake (`?shake=0`), the Echo ripple and Scan pulse in the new look (the Phantom body stays unchanged: it must pass for a real player).
- [x] **B16c: Menu and HUD look**: the live match as the menu backdrop through a slow camera (4 set shots), a new menu panel, one typeface (Saira, bundled), HUD motion (ammo kick, health chip, kill feed, banners, death and results entrances), reduced-motion respected. (Operative models and animations wait for the user's models: docs/ASSETS.md.)
- [ ] **B17: Audio polish**: mix, voice lines, music.
- [ ] **B18: Performance & balance**: profiling, low-end preset, telemetry-driven tuning.

## Phase 5: CrazyGames
- [ ] **B19: SDK integration**, check the current CrazyGames requirements, then run the full submission checklist.

---

## Progress Log
(newest first; 2–5 lines per batch)

**B16c, 2026-12-22:** Menu and HUD look. Type: Saira (OFL, Fontsource, one variable file, bundled: no font CDN), wide and heavy for numbers, condensed for labels and the feed. Menu: until the first click the camera drifts through 4 set shots of the live match (`render/menuCam.ts`, pure and tested: two reactor views, two yards, fades through black, framed to the right of the panel); a left panel (logo, play button, keys as a grid, the rules behind "How to play", a lost connection as an alert). HUD motion (CSS, one-shot classes on elements now built once): ammo count kicks per shot and a thin mag bar, weapon name slides in, health bar drops at once while a pale chip drains after it, low health pulses, kill feed folds away, event banner drops in, death and results titles enter, results rows follow the cards. `prefers-reduced-motion`: the camera holds each shot still and the CSS motion is cut. Follow-up: equal-width (tabular) digits everywhere, name tags drawn in Saira (redrawn once the font has loaded), the match feed moves below the death title. New `scripts/smoke-ui.cjs` (menu camera, player camera after the click, ammo kick, health chip, death built once, results). 178 tests (+4), 4 mutation checks all caught; offline, look and UI smokes OK (UI 4 of 4 after making it frame-proof), online 3 of 5 plain plus lag OK.
Not done or known: the online fails were `staticHit`/`strafeHit` (once with Bob killed by a bot before the bots are held): the pre-B16c build fails the same way (1 of 3), so it's the smoke, not B16c. On the menu the player is already in the match and can be killed before clicking (old; now visible: noted on B9). Yards look plain on Low behind the menu. Menu feel and font sizes need the user's eye on a real screen.

**Smoke flakes, 2026-12-22 (asked by the user, not a batch):** five causes, four in `scripts/smoke-online.cjs`, one in `scripts/smoke.cjs`. (1) It started the server with `npx tsx` and `kill()` stopped only npx: 28 old servers were still running, and a run that drew a busy port (100 to choose from) waited 10 s, then quietly played on an old server: its leftover private room made `rooms` count 3, its old code (a lag-comp mutant) gave 0 hits, its live rooms ate CPU. Now `node --import tsx` (one process) and the run stops unless *its* port says "listening" (checked against a busy port). (2) `movesAfter`: the bots were released 0.4 s before Bob's shield, and one sometimes killed him (the shield landed on a corpse: `protected` and dead); they now stay held until he has walked. (3) `smooth` judged each drawn interval against Alice's median speed, so a real 0.5 s slow-down of a starved page counted as jerky (5 of 10); it now judges against her speed in the two samples before, which is as strict on 132 injected buffer freezes (120 caught vs 119). (4) `strafeHit` under lag fires only at a 0.6 m lead (a tap at a turn proves nothing); with lag compensation broken it still fails (0 hits in 10 taps). (5) Offline: on hard the [BOT] teammate was sometimes killed in the second after the test's own death, leaving nobody to spectate (`spectating: ""`); the worker gets the server's `holdBots` dev hook (one line on the shared `World.holdBots`) and the smoke holds the bots from the death to the respawn, then lets them walk as long again. Clean runs: online lag 4/4 and plain 4/4 (0 servers left, rooms 2 every time), after merging B16b lag 2/2 and plain 2/2; offline 8/8 (teammate alive at every spectate check, `botsMoved` 4–7 of the ≥ 4 needed, 5–7 before the hold); 174 tests.
Not done or known: some of the previous entry's runs may have hit old servers (its unit test doesn't depend on them). `strafeHit` now prints `firstTap` (Bob, the aim, whether anything is drawn near him) for the one 10 m-off run, probably an old server. `pkill -f 'server/src/index.ts'` clears servers left by older runs on your machine. `botsMoved` sat at its bound (4) in 2 of 8 offline runs: a margin to watch.

**B16b, 2026-12-22:** Combat effects. `render/particles.ts`: a pooled particle sim (fixed ring, no allocation, unit-tested) drawn as one glowing (additive) and one smoky (alpha) `Points` each. `fx.ts`: tracers are camera-facing ribbons in one mesh whose glowing head travels at 400 m/s (hits stay hitscan: only the picture travels); wall hits throw sparks with gravity, leave a cooling ember, dust and a ragged scorch; the authority's hit event bursts at the real hit point for everyone (bigger on heads, a flash and smoke on kills); other players' guns flash. Viewmodel: a spiked HDR star plus a side flame, a flicker of light, brass (red shells for the Breacher). `shake.ts`: trauma² shake from firing and damage, drawn camera only, `?shake=0`. Kill marker punches in with a ring; ripple has a second ring; Scan is a rim-lit shell. Fixed: below ~22 fps the muzzle flash was never drawn. 174 tests (+7, after merging the lag-reconnect fix), 3 mutation checks all caught, smoke OK, `smoke-look.cjs` now also fires (tracers, particles, casings, every shot frame draws the flash, pools empty after).
Not done or known: no surface types (metal and concrete spark alike: the trace doesn't return a material). Shake has no menu toggle until B9. Effects can't be judged for feel headless (~10 fps): the user's playtest decides sizes and timings (all in `FX`, `SHAKE`).

*(Older entries: docs/archive/ROADMAP-log-B0-B2.md, docs/archive/ROADMAP-log-B3-B4a.md, docs/archive/ROADMAP-log-B4b-B5a.md, docs/archive/ROADMAP-log-B5b-B6a.md, docs/archive/ROADMAP-log-B6b-B6c.md, docs/archive/ROADMAP-log-B7a.md (also B7b, B7c, B8a, B8b, B8c, Pages preview, B16a, the movesAfter fix))*

## Decision Changes
(log any change to a LOCKED item here: date, what, why)
- 2026-12-19: echo delay is random per 2 s burst/run window instead of per single sound (GDD §4.1), so bursts and runs echo coherently.
- 2026-12-19: B4 split into B4a (sound + residual echoes) and B4b (Phantom + Scan Pulse): it was about twice the size of B3 (CLAUDE.md: keep batches small).
- 2026-12-19: B5 split into B5a (nav, perception, states, difficulty) and B5b (personalities, cover, Phantom/Scan use); the bots' objective state moves to B6, where the objectives first exist.
- 2026-12-19: B6 split into B6a (the core loop, playable end to end with bots) and B6b (map event, awards, scoreboard): same reason as B4/B5.
- 2026-12-21: the user started Phase 2 (B7) before the Phase 1 playtest gate ("Start Phase 2 B7"). The gate stays on the roadmap as owed.
- 2026-12-21: B7 split into B7a (server room, codec, socket transport, per-viewer snapshots: playable online) and B7b (anonymous bodies, interpolation buffer, lag simulator, size budget): it was about twice a normal batch.
- 2026-12-21: B7b split into B7b (anonymous bodies + the snapshot size budget: the wire) and B7c (interpolation buffer, lag simulator, ping: the feel). Same reason. B7a's "every message carries its own structures" codec is replaced by a per-connection stream codec to meet the 600-byte budget.
- 2026-12-22: B8c split: B8c = rooms, matchmaking and deploy config; B8d = the deploy itself (the user's Render account and yes). Room buttons on the menu wait for B9 (gameplay first: rooms are URL-only until then).
- 2026-12-22: "several rooms, idle close" moved from B8b to B8c, next to the matchmaker that picks a room.
- 2026-12-22: B8 split into B8a (lag-compensated hits), B8b (reconnect, mid-match join/leave, bot hand-off, room lifecycle, per-client sound radius) and B8c (matchmaker, deploy). It held six separate systems (CLAUDE.md: keep batches small). The rewind cap is 250 ms, not TECH's 200: ours spends 100 ms on interpolation (not LOCKED; TECH updated).
- 2026-12-22: visual polish (B16a) moved ahead of B8d (deploy, waiting for the user's yes) and B9, at the user's request after the Phase 1 playtest ("make it more premium … more jaw dropping"). B16 split into B16a (look), B16b (combat FX), B16c (menu/HUD look); models wait for the user.
- 2026-12-19: B6b split again: B6b = the 3 map events (gameplay first, CLAUDE.md), B6c = awards cards + Tab scoreboard (UI). The Phase 1 gate moves after B6c.
