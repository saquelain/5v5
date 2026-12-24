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
- [x] **B11b: Echo replays removed** (the user's call, in place of the Tracer, which only marked echoes): sounds play once, live; the core hum plays live; Scan marks phantoms and footsteps; SPECTRE's Wide Scan marks stay 5 s; training's ECHOES step is now MOVE QUIETLY.
- [x] **B12: 2 more map events**: Core Surge (a bonus core in the Reactor for 30 s) and Vent Purge (gas in the Maintenance Tunnels for 20 s, 15 damage a second); mission conditions removed by the user, 2026-12-23.
- [x] **B13a: XP, levels, character unlocks, save**: XP on the results (objectives weigh most), account levels, GHOST/SPECTRE/WRAITH open at 2/4/6, a level chip on the menu, the save through the CrazyGames SDK data module when present (else localStorage).
- [x] **B13b: Weapon mastery and daily challenges**: mastery ranks I–V per gun (badge on the loadout card, XP per rank), 3 daily challenges with XP, shown on the menu and the results; mastery skins wait for the weapon models (split from B13, 2026-12-23).
- [x] **B14a: DEAD CITY, offline**: an original desert town (the user's pick) on 3 levels (Cisterns, streets, roofs), pinwheel-symmetric, 6 sites and 3 terminals placed by measured bot matches, 4 of the 5 map events (no Power Failure in daylight); a map row on the menu (offline skirmish), remembered; a desert daylight look (sun, sky, sandstone, matte stone); its own menu shots (split from B14, 2026-12-23).
- [ ] **B14b: DEAD CITY online and dressed**: map choice for online rooms (quick play picks or rotates; the room's map in its code and on the menu), and the town's props from the user's models (market stalls, carts, barrels, sandbags: docs/models/MANIFEST.md). Then playtest both maps with people.
- [ ] **B15: Gadgets**: Flash, Door Sensor, EMP. Characters VEX, BRICK, ZERO (split if big).

## Phase 4: Polish
- [x] **B16a: Look (moved ahead of B8d/B9, see Decision Changes)**: baked AO on a subdivided map mesh, PBR materials with generated normal and roughness maps, a dim reflection environment, post chain (bloom, grade, ACES, vignette, grain, SMAA), night sky, HDR lamp fixtures with light shafts and dust, warm yard lamps; High/Low with an automatic drop to Low.
- [x] **B16b: Combat FX**: muzzle flash, smoke and casings, glowing travelling tracers, sparks, embers, dust and scorch marks, hit and kill bursts, a stronger kill marker, render-only screen shake (`?shake=0`), the Echo ripple and Scan pulse in the new look (the Phantom body stays unchanged: it must pass for a real player).
- [x] **B16c: Menu and HUD look**: the live match as the menu backdrop through a slow camera (4 set shots), a new menu panel, one typeface (Saira, bundled), HUD motion (ammo kick, health chip, kill feed, banners, death and results entrances), reduced-motion respected. (Operative models and animations wait for the user's models: docs/ASSETS.md.)
- [x] **B16d: Guns and objective models (the user's)**: the five guns in first person, the Data Core (on the floor and on a carrier's back), the terminal consoles and the Lockdown blast doors from the user's CC-BY models (boxes stay until each loads, or if one fails); each terminal is now a solid console (the user's call). Characters and the operative wait for B10b, DEAD CITY props for B14b.
- [x] **B16e: The user's rifle pack (the Carbine)**: the animated rifle in first person (fire, last round with the bolt locked back, reload, empty reload, dry fire), its eight recorded sounds, its muzzle-flash images, its brass cases and a magazine that falls to the floor; the Carbine reloads in 1.6 s with rounds left and 2.1 s from empty (the user's pick). The other four guns wait for the user's packs.
- [ ] **B16f: The other guns from the user's packs** (Wasp, Breacher, Sidewinder, Longline; one pack each, as they come): the same pipeline as B16e (markers, clips stretched to the game's times, the pack's sounds and flash). The user sends them one at a time.
- [ ] **B17: Audio polish**: mix, voice lines, music.
- [ ] **B18: Performance & balance**: profiling, low-end preset, telemetry-driven tuning.

## Phase 5: CrazyGames
- [ ] **B19: SDK integration**, check the current CrazyGames requirements, then run the full submission checklist.

---

## Progress Log
(newest first; 2–5 lines per batch)

**B16e, 2026-12-24:** The user's AR rifle pack replaces the Carbine ("i want to replace all the guns. first of all rifle"). `rifle.glb` (the pack's 39k-triangle light version, 1.85 → 1.03 MB, its markers kept) is placed by its own Muzzle and SightEye markers; `render/rifle.ts` (pure, tested) picks the clip for each gun event, stretches reloads to the game's times and times the sounds; the viewmodel plays the clips without the pack's Recoil and EmptyCase tracks (the game does both), throws the pack's brass, drops its magazine to the floor (`render/drops.ts`) and has a studio reflection map for real PBR metal. `Sfx.sample` plays the pack's 8 WAVs through the same routes (others hear the recorded shot in 3D); the drawn sounds play until they decode. Shared: `reloadPartial` (Carbine 1.6 s with rounds left, 2.1 s from empty; the user's pick).
Measured: 257 unit tests, 7/7 mutations caught, smoke-rifle 11/11, all offline smokes pass; online: 6 of 9 runs passed, and the old client side by side gave the same "smooth" spread (heldPct 1.6–6.3 % against 1.5–3.9 %); smoke-online's static shot now retries if a Phantom decoy walks into the lane, and smoke.cjs counts decoys as bodies. The game now fetches the rifle (1.03 MB), case and magazine (0.16 MB), sounds (0.2 MB) and flash images (47 kB); carbine.glb (0.68 MB) is gone. In all a match now fetches 4.10 MB of art plus 1.34 MB of code: 5.44 MB, over TECH's 5 MB target (4.67 MB before). The art streams in after the game starts (boxes until then), so play never waits on it; mesh compression (meshopt) is for B18.
Not done or known: no hands or arms (the pack has none); other players still hold a box gun (B10b); the pack's smoke sprite is unused (our particle smoke stays); the pack's full 109k-triangle rifle is not shipped; the pack's author and licence are only "free to use in your games" (its README). The other four guns keep their B16d models until the user's packs come.

**B16d, 2026-12-24:** The user's models in the game ("Start gun batch"). `client/src/render/models.ts` loads each GLB once on the main thread (GLTFLoader reads the WebP textures), caps metalness at 0.45 (three guns were fully metallic and rendered black without reflections), and fits models with two pure, tested functions: `gunFit` (a gun lying along +X turned to -Z, the gun's length, its muzzle on the box gun's muzzle, so flashes, tracers and casings still line up) and `propFit`. Viewmodel, ObjectiveView (core on the floor, terminal consoles with screens amber when active, cold when idle), OperativeView (the core on a carrier's back) and EventView (the blast door stretched into each doorway, amber band kept) swap their boxes out when a model arrives. Shared: `map/consoles.ts` puts a solid 1.8 × 0.93 × 1.23 m console at every terminal (the user's pick over visual-only), backed onto a wall within 2.6 m, else in the middle facing the map centre; the map mesh skips it.
Measured: 12 bot matches per map, extractions 65 → 60 on the Blacksite and 41 → 50 on DEAD CITY (the consoles give carriers cover), no match without one. Two server room tests and smoke-online relied on where bots stand (an idle player not shot, a yard lane with no held [BOT] in it); the map change moved their routes, so the tests now shield the player and pick a clear lane (LESSONS 58). smoke-online runs with `?models=0`.
Not done or known: characters and the operative still boxes (B10b); the guns have no hands, and no reload or bolt animation (the files' bones are unused); third-person bodies still hold a box gun; mastery skins (B13b) not started. On the headless software renderer the gun models make frames ~15% slower, not yet explained (B18: profile on real devices). Guns and objective sizes judged from screenshots only: needs a playtest.
Follow-up (the user: "it is very dark night, make it morning so i can test the guns"): the range and training now play on the Blacksite in morning light (sky, sun, fill; the gun's own lights brighter); matches stay at night. `?time=day|night` overrides it. The carbine model is black in its own texture.

*(Older entries: docs/archive/ROADMAP-log-B14a.md, docs/archive/ROADMAP-log-B0-B2.md, docs/archive/ROADMAP-log-B3-B4a.md, docs/archive/ROADMAP-log-B4b-B5a.md, docs/archive/ROADMAP-log-B5b-B6a.md, docs/archive/ROADMAP-log-B6b-B6c.md, docs/archive/ROADMAP-log-B7a.md (B7a to B16c, B9a, B9b, B10a, B11a, B11b, B12, B13a, B13b) (also B7b, B7c, B8a, B8b, B8c, Pages preview, B16a, the movesAfter fix))*

## Decision Changes
(log any change to a LOCKED item here: date, what, why)
- 2026-12-24: the Carbine reloads in 1.6 s with rounds left and 2.1 s from empty (was 2.1 s always): the user's rifle animates both, and the user picked "Two times" over stretching both clips to 2.1 s or using the clips' own 1.12 / 1.6 s (faster than the Wasp). Most shooters make empty reloads longer (they chamber a round).
- 2026-12-24: extraction terminals became solid consoles (B16d, the user's pick over a visual-only model): you extract standing in the ring around the console, which now gives cover. The gun-and-objective models went in as B16d, ahead of B10b (characters) and B14b (props), at the user's choice of order.
- 2026-12-23: B14 split into B14a (DEAD CITY offline: layout, map pick, desert look) and B14b (online map choice, props from the user's models). DEAD CITY is an original desert town, the user's pick; recreating an existing game's map was declined (CLAUDE.md: no copied maps; the repo and preview are public).
- 2026-12-23: GDD §11 (LOCKED): characters unlock by level 6 (GHOST 2, SPECTRE 4, WRAITH 6), not about level 10. The user's pick ("Characters by level 6"); new players start with OPERATIVE only.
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
- 2026-12-23: mission conditions (GDD §8) removed by the user: "remove the mission condition. keep it simple". B12 is only the two new map events.
- 2026-12-23: **LOCKED pillars 1 and 4 changed by the user:** "i don't like the echo thing": the residual echoes (every sound replaying 5–8 s later) were removed in B11b, and the Tracer rifle with them. Phantom and Scan stay; GDD §1, §4, §5, §8 rewritten. The game keeps its name.
- 2026-12-23: B11 split into B11a (Longline and loadout) and B11b (Tracer: it touches the Echo system and its rule needs the user's call). The user will send every model at the end; boxes stand in until then.
- 2026-12-23: B10 split into B10a (kits and select, no models needed) and B10b (showcase and silhouettes, waits for the models). By the user's choice a character's signature takes one of the two slots (GHOST: Q, SPECTRE and WRAITH: F); GHOST's "branch off once" is a peel: Q again sends the phantom straight on from where it is.
- 2026-12-23: B9 split into B9a (menu safety + settings) and B9b (tutorial); the operative showcase moved to B10, next to character select, because it needs the operative models (docs/ASSETS.md). At the user's choice, the menu fix keeps you out of the match (a [BOT] holds the seat) rather than protecting you in it.
- 2026-12-19: B6b split again: B6b = the 3 map events (gameplay first, CLAUDE.md), B6c = awards cards + Tab scoreboard (UI). The Phase 1 gate moves after B6c.
