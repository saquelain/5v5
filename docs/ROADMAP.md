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
- [x] **B9a: Menu safety and settings**: on the menu you only watch (no seat: a [BOT] plays it, so nothing can kill you before the first click; the click takes a bot's seat in your squad, fresh at the spawn), offline and online alike. A settings panel from the menu and the pause screen: sensitivity, invert look, FOV, screen shake, graphics, volume, crosshair (colour, size, opacity), key rebinding; applied live, saved per browser.
- [x] **B9b: Tutorial**: a 90-second guided training run on the range (`?mode=tutorial`): six steps, each finished by doing it (move and sprint, shoot a dummy, hear your own echo, Phantom, Scan Pulse, a core to the terminal), skippable step by step, replayable from the menu's TRAINING button (marked for a first visit).
- [x] **B10a: Character kits and select**: GHOST, SPECTRE, WRAITH in the shared sim (each keeps one shared tool and puts its signature in the other slot), bots playing them by personality, a character picker on the menu and the pause screen (from your next life mid-match), remembered per browser.
- [ ] **B10b: Operative showcase**: the operative on the menu, turning, and each character's silhouette in play (GDD §6). **Waits for the user's models** (docs/ASSETS.md).
- [x] **B11a: Longline and loadout**: the Longline bolt sniper (scope, one-shot head, two-shot body, loud), a loadout row on the menu and pause screen (one of four primaries, the Sidewinder fixed), from your next life mid-match; T swaps only on the practice range.
- [ ] **B11b: Tracer**: the experimental rifle that marks enemy residuals it hits (GDD §5), with the user's call on how it marks.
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

**B11a, 2026-12-23:** Longline and loadout. `WEAPONS.longline`: bolt (1.3 s), 5 + 20 rounds, 3.0 s reload, 55 damage never below 50 (two body shots on this map), head ×2.5 (one shot), 3.4× scope in 0.35 s, hip spread 0.1 rad closing only as the scope comes up, wider again when moving; `loud` radii 100 m (the whole map) and 75 m for its echo, used by `soundRadius` (ears, bots and the server's filter alike). Loadout: `SimPlayer.primary`, set by `primary` on join/enter or `{t:"loadout"}` (cleaned by `cleanPrimary`), `World.setPrimary` at once while spawn-protected, else at the respawn (which now builds the gun from the pick; before, every respawn was a carbine). Found while reading: T (swap primary with a fresh magazine) worked in matches, online too; the World now ignores it in a match and the client stops sending it. Client: a scope reticle (the gun model hidden), a box placeholder model, a deep shot with a 1.4 s tail, a PRIMARY row of cards (damage, magazine) under the characters, the menu compact under 780 px tall and scrolling when even that doesn't fit. Typecheck 0 errors, 211 tests (23 files); mutations 7/7. Smokes: new `smoke-loadout` 3/3 OK (scope at 23° FOV, one shot drops a dummy, T on the range only, next-life pick, reload, training's carbine); characters, tutorial, UI, settings, offline, look, online OK.
Not done or known: bots keep the carbine (they don't aim down sights, so a bot sniper would only hip-fire). No scope glint or sway: the counter-play is the loud shot, the long echo and the bolt. Balance untested by people. The Longline model is boxes (ASSETS.md).

**B10a, 2026-12-23:** Character kits. `CHARACTERS` (constants): OPERATIVE (Phantom + Scan, the default and training's kit), GHOST (Q: Long Phantom, 9 s; Q again while it plays peels it off your path: from there the movement code runs it straight on, steps and all, until its recording would have ended, free and once), SPECTRE (F: Wide Scan, 30 m, echo marks stay until each echo plays via a `ttl` on the mark), WRAITH (F: Silent Run, 5 s, 1 charge, 35 s: no steps or landings, so no residuals, and no scan). Bots by personality (chaotic GHOST, patient SPECTRE, opportunist WRAITH; a WRAITH bot silent-runs the last 12 m to a sound, a GHOST bot peels now and then). Protocol: `character` on `join` and `enter`, new `{t:"char"}`, all cleaned to a known id; `World.setCharacter` applies at once while spawn-protected, else at the respawn. Picker: four cards under ENTER (menu and pause), "X FROM YOUR NEXT LIFE" while pending, hidden in training, saved in `echo.character`; the HUD names the slots (PEEL AWAY, SILENT). The key card folds on screens under 860 px tall, and the menu now sits above the world markers. Found by the tests: WRAITH's F also fired a scan pulse (fixed). Typecheck 0 errors, 203 tests (22 files); mutations 6/6. Smokes: new `smoke-characters` 3/3 OK; offline, UI, settings, look, tutorial OK; online 2 of 3 (one run held 5.6 % of frames, limit 5 %).
Changed: the B6a test "every seeded match has extractions" asked 2+ on seeds 1–3; seed 3 now makes 1. Over 12 seeds the kits give 57 extractions against 49 without (seed 7 makes 1 without them), so the test now asks 1+ on each of seeds 1–6 and 12+ in all. Smokes that clicked the overlay's centre now click ENTER or the backdrop: the centre is a character card at 1280×720.
Not done or known: no character models or silhouettes (B10b); enemies can't tell characters apart (the same box). SPECTRE marks echoes in the world, not on a minimap (there is none, GDD §6 noted). A peeled phantom walks into a wall and stays there. Balance is a first guess; nobody has played the kits yet.

*(Older entries: docs/archive/ROADMAP-log-B0-B2.md, docs/archive/ROADMAP-log-B3-B4a.md, docs/archive/ROADMAP-log-B4b-B5a.md, docs/archive/ROADMAP-log-B5b-B6a.md, docs/archive/ROADMAP-log-B6b-B6c.md, docs/archive/ROADMAP-log-B7a.md (B7a to B16c, B9a, B9b) (also B7b, B7c, B8a, B8b, B8c, Pages preview, B16a, the movesAfter fix))*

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
- 2026-12-23: B11 split into B11a (Longline and loadout) and B11b (Tracer: it touches the Echo system and its rule needs the user's call). The user will send every model at the end; boxes stand in until then.
- 2026-12-23: B10 split into B10a (kits and select, no models needed) and B10b (showcase and silhouettes, waits for the models). By the user's choice a character's signature takes one of the two slots (GHOST: Q, SPECTRE and WRAITH: F); GHOST's "branch off once" is a peel: Q again sends the phantom straight on from where it is.
- 2026-12-23: B9 split into B9a (menu safety + settings) and B9b (tutorial); the operative showcase moved to B10, next to character select, because it needs the operative models (docs/ASSETS.md). At the user's choice, the menu fix keeps you out of the match (a [BOT] holds the seat) rather than protecting you in it.
- 2026-12-19: B6b split again: B6b = the 3 map events (gameplay first, CLAUDE.md), B6c = awards cards + Tab scoreboard (UI). The Phase 1 gate moves after B6c.
