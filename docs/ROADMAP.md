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
- [ ] **B9: Front-end**: main menu with operative showcase, settings (sens, FOV, volume, crosshair, quality, keybinds), 90-second interactive tutorial.
- [ ] **B10: Characters**: GHOST, SPECTRE, WRAITH plus character select.
- [ ] **B11: Weapons**: Longline sniper, Tracer, loadout screen.
- [ ] **B12: Mission conditions** plus 2 more map events.
- [ ] **B13: Progression**: XP, levels, unlocks, weapon mastery, daily challenges, local and SDK save.
- [ ] **B14: Map 2**: DEAD CITY.
- [ ] **B15: Gadgets**: Flash, Door Sensor, EMP. Characters VEX, BRICK, ZERO (split if big).

## Phase 4: Polish
- [x] **B16a: Look (moved ahead of B8d/B9, see Decision Changes)**: baked AO on a subdivided map mesh, PBR materials with generated normal and roughness maps, a dim reflection environment, post chain (bloom, grade, ACES, vignette, grain, SMAA), night sky, HDR lamp fixtures with light shafts and dust, warm yard lamps; High/Low with an automatic drop to Low.
- [ ] **B16b: Combat FX**: muzzle light and smoke, impact sparks and decals, tracers that glow, hit and kill feedback, the Echo ripple and Phantom in the new look.
- [ ] **B16c: Menu and HUD look**: a 3D menu backdrop, HUD type and motion. (Operative models and animations wait for the user's models: docs/ASSETS.md.)
- [ ] **B17: Audio polish**: mix, voice lines, music.
- [ ] **B18: Performance & balance**: profiling, low-end preset, telemetry-driven tuning.

## Phase 5: CrazyGames
- [ ] **B19: SDK integration**, check the current CrazyGames requirements, then run the full submission checklist.

---

## Progress Log
(newest first; 2–5 lines per batch)

**Smoke flakes, 2026-12-22 (asked by the user, not a batch):** four causes, all in `scripts/smoke-online.cjs`. (1) It started the server with `npx tsx` and `kill()` stopped only npx: 28 old servers were still running, and a run that drew a busy port (100 to choose from) waited 10 s, then quietly played on an old server: its leftover private room made `rooms` count 3, its old code (a lag-comp mutant) gave 0 hits, its live rooms ate CPU. Now `node --import tsx` (one process) and the run stops unless *its* port says "listening" (checked against a busy port). (2) `movesAfter`: the bots were released 0.4 s before Bob's shield, and one sometimes killed him (the shield landed on a corpse: `protected` and dead); they now stay held until he has walked. (3) `smooth` judged each drawn interval against Alice's median speed, so a real 0.5 s slow-down of a starved page counted as jerky (5 of 10); it now judges against her speed in the two samples before, which is as strict on 132 injected buffer freezes (120 caught vs 119). (4) `strafeHit` under lag fires only at a 0.6 m lead (a tap at a turn proves nothing); with lag compensation broken it still fails (0 hits in 10 taps). Clean runs: lag 4/4, plain 4/4, 0 servers left; rooms 2 every time; 167 tests.
Not done or known: some of the previous entry's runs may have hit old servers (its unit test doesn't depend on them). `strafeHit` now prints `firstTap` (Bob, the aim, whether anything is drawn near him) for the one 10 m-off run, probably an old server. `pkill -f 'server/src/index.ts'` clears servers left by older runs on your machine.

**Fix: `movesAfter` under `--lag`, 2026-12-22 (asked by the user, not a batch):** after `devDrop()` Bob sometimes moved 0 m (1 of 4 runs here, with `alive: false`). Not the input numbering: `Room.disconnect` threw away the server lag simulator's inbound queue, so the `devShield()` sent just before the drop never arrived, bots killed the 16–44 hp Bob, and a dead player sends no inputs. A WebSocket delivers what was sent before the close, so the room now handles the queue first (`LagQueue.drain`). A resumed seat also had no lag at all (it was set only for new seats); it's now set before the seat is chosen. +1 room test (each half mutation-checked). After merging B16a: 167 tests, `--lag` smoke `movesAfter` 4/4 (2.1 m, `protected: true`), offline OK. The smoke now prints `reconnect.bobAfterWalk` (alive, protected, pending, pointer lock).
Not done or known: the plain `movesAfter` failure (1 in 13) and the `rooms` failures were explained later: see "Smoke flakes" above. The brief's "client-side `LaggyTransport`" doesn't exist (the simulator is server-side, B7c).

**B16a, 2026-12-22:** The look. `render/bake.ts`: every map face is cut into 0.8 m cells and each vertex gets ambient occlusion from 16 rays (1.6 m, never darker than 0.22; buried cells dropped): 61k vertices, ~0.55 s the first time High is shown. `mapMesh.ts`: PBR materials (normal and roughness maps generated from the canvas textures, now 256 px), glowing accents. `post.ts` (pmndrs postprocessing): world → viewmodel → bloom, grade, ACES, vignette, grain → SMAA. `atmosphere.ts`: night sky, lamp fixtures with light shafts and dust under each ceiling lamp, 16 warm lamps on the yard walls; all dim in a Power Failure. `quality.ts`: High by default, `?quality=` forces one, a median frame over 22 ms (under 45 fps) drops to Low once and is remembered. Low = the old look (plain boxes, 128 px textures, loads as fast as before); everything High adds is built only when High is first shown. Fixed an old bug: a Power Failure flickered 1 → 0.9 every frame. Before/after stills caught a whole yard wall missing on High (fixed, test added). 166 tests (+11), smoke OK, new `smoke-look.cjs` OK, online smoke 3 of 4 plain on the final build (the fail is B8c's known `smooth` flake, jerky 2), 5 mutation checks all caught (2 only after new tests).
Not done or known: High's frame rate can't be measured here (headless SwiftShader draws it at ~2 fps, so smokes run on Low): the user's GPU decides, and the auto-drop catches slow ones. Combat FX are B16b. The online smoke's lag mode fails `movesAfter` every run, on the pre-B16a build too (a reconnect bug under lag, queued as its own task; fixed, see the entry above).

**Pages preview, 2026-12-22 (asked by the user, not a batch):** `.github/workflows/pages.yml` type-checks, tests, builds and publishes the client to https://saquelain.github.io/5v5/ on every push to the work branch (offline: you + [BOT]s). The offline smoke passed from a `/5v5/` subfolder. The owner turns Pages on once (Settings → Pages → Source: GitHub Actions).

**B8c, 2026-12-22:** Rooms. `server/src/lobby.ts` routes each first `join`: a held token → its room (a reconnect always finds its seat), `room:"new"` → a new private room, `room:CODE` → that room (4004 if none; case and spaces ignored), else quick play: the public room with a match on and a free seat (held seats aren't free) that has the most people, or a new one. Codes: 4 of 23 letters (no I/L/O). Empty public rooms close at once, private ones after 10 min; a socket with no `join` in 10 s is closed (4002); at the limit 4003. The client: `?online` uses the page's own server, `?room=`, the private code replaces `new` in the address bar, the menu shows the room and a clean invite link; refusals 4001–4004 are final (no retry). `CLIENT_DIR` makes the server serve the build (`/` → `/?online`, hashed assets cached for good, nothing outside the folder); `render.yaml` (free plan, `MAX_ROOMS=6`). 155 tests (+7), 19 mutation checks, all caught (2 only after fixing tests). A room costs ~0.2 ms a tick here (measured), so Render's 0.1 CPU gets 6 rooms. Online smoke (both modes) adds a rooms phase on pages the game server serves; offline smoke OK.
Not done or known: the deploy itself (B8d). The menu has no Quick play / Create / Join buttons yet: rooms are URL-only until B9's front-end (CrazyGames invite links in B19). The B7c `smooth` check failed once in 5 plain runs (jerky 2 vs ≤ 1; two SwiftShader pages show 130–155 ms ping on localhost), not B8c code. A server over its CPU budget has no tick-overrun warning yet.

*(Older entries: docs/archive/ROADMAP-log-B0-B2.md, docs/archive/ROADMAP-log-B3-B4a.md, docs/archive/ROADMAP-log-B4b-B5a.md, docs/archive/ROADMAP-log-B5b-B6a.md, docs/archive/ROADMAP-log-B6b-B6c.md, docs/archive/ROADMAP-log-B7a.md (also B7b, B7c, B8a, B8b))*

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
