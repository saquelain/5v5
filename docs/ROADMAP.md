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
  - **Phase 1 gate:** the user playtests 3+ matches. If it isn't fun, fix that before Phase 2. *(Not done yet: the user chose to start Phase 2 first, 2026-12-21. Still owed.)*

## Phase 2: Real online multiplayer
- [x] **B7a: Server + codec**: Node WS room running the same World (bots fill empty slots, humans take a bot's place, a leaver becomes a bot again, Play again restarts for everyone), msgpackr codec with tests, SocketTransport (`?server=ws://…`), one per-viewer snapshot builder for worker and server (private part, owner-only scan events), input sanitizing, health check.
- [x] **B7b: Wire privacy + size budget**: enemies and their phantoms as one anonymous body list (per-viewer keys, re-keyed when a phantom appears), event ids that would tie an enemy to a body removed, enemy-carried core positions hidden, snapshots under the TECH.md 600-byte budget (stream codec, quantized bodies, slow lane for names and stats).
- [x] **B7c: Netcode feel**: a 100 ms entity interpolation buffer online (50 ms offline: no lag compensation until B8), a lag/jitter/loss simulator (`?lag=&jitter=&loss=`, applied by the worker or a dev server, order kept) to tune prediction and reconciliation against, ping/pong and a ping display.
- [x] **B8a: Lag-compensated hits**: a human's shot is judged against where the targets were on that player's screen (the render tick sent with each input, at most 250 ms back), players and phantoms alike; same code offline and online.
- [ ] **B8b: Resilience**: reconnect within 30 s (keep the slot, the operative and the score), join/leave mid-match polish, bot backfill and hand-off (a bot takes over a leaver's state, a joiner takes over a bot's), room lifecycle (several rooms, idle close), and the server drops sounds beyond hearing radius per client (TECH "B8 anti-cheat note").
- [ ] **B8c: Matchmaking & deploy**: quick play plus private room code, deploy (Fly or Render: the user's account and an explicit yes), the health check behind it.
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
- [ ] **B16: Visual polish**: operative models, animations, lighting pass, FX.
- [ ] **B17: Audio polish**: mix, voice lines, music.
- [ ] **B18: Performance & balance**: profiling, low-end preset, telemetry-driven tuning.

## Phase 5: CrazyGames
- [ ] **B19: SDK integration**, check the current CrazyGames requirements, then run the full submission checklist.

---

## Progress Log
(newest first; 2–5 lines per batch)

**B8a, 2026-12-22:** Lag compensation. Each input carries `view`, the render tick the others were drawn at on that screen (never past the newest snapshot). The World keeps one `InterpBuffer` per player and phantom (sampled after every tick, the tick a snapshot carries) and resolves that input's shots against `peek(view)`, the same interpolation the client drew, clamped to `LAGCOMP.maxRewindMs` (250 ms) and never ahead of now. A target dead on the shooter's screen can't be hit; one dead since can't be hit and doesn't stop the bullet; a phantom not yet on the screen isn't rippled. Bots and tests (no `view`) are judged now. 145 tests (+5), 13 mutation checks all caught (two only after fixing the test: see LESSONS 34). Online smoke (both modes) adds a strafing Bob: under 150 ms ±30 ms 1 % loss Alice's screen drew him 1.0–1.4 m behind where he was and she hit him 2 of 2 taps; with the rewind switched off, the same run hit 1 of 10. No measurable tick cost (0.13–0.16 ms/tick with 8 bots either way).
Not done or known: walls and doors are not rewound (a lockdown door closing within 250 ms of a shot uses the door as it is now). A player with more than ~150 ms round trip still has to lead a little. A cheating client could claim any view inside the window (standard for this design). Test hooks added: `devHoldBots`, `onFrame`/`drawnAt`. The Phase 1 playtest is still owed.

**B7c, 2026-12-22:** Other players are drawn from a per-body snapshot buffer at a render tick 100 ms behind the server online (50 ms offline): shared `net/interp.ts` has `SnapClock` (server tick from arrivals: keeps the least-delayed offset, leaks 2 %, catches up at most 5 % faster than real time, snaps past 150 ms), `InterpBuffer` (lerp, short-way yaw, no slide across a respawn teleport, alive/crouch switch at their tick, holds instead of extrapolating) and `DelayLine`/`LagQueue` (the lag simulator: seeded, ordered like one TCP stream, a "lost" message is resent 200 ms later and holds up the rest). A body whose key vanishes stays until the render time gets there, so a phantom's re-key swaps in one frame. `?lag=&jitter=&loss=` reaches the authority in the join message: the worker always applies it, the server only with ECHO_DEV=1. Ping/pong once a second, HUD "PING n ms" (online or simulated), F3 line with interp, behind and held %. 140 tests (+15), 18 mutation checks all caught. Online smoke (480×270 now) OK with no lag and with 150 ms ±30 ms 1 % loss: prediction correction 0 m, Bob draws Alice at her own speed (0–2 jerky samples of 8–10), 3.6–6.8 % frames held; offline smoke OK.
Not done or known: shots at moving enemies must lead by the interpolation delay plus latency until B8 lag compensation (offline 50 ms keeps that small). Headless numbers are pessimistic: two SwiftShader pages stall each other's main thread (an offline page pings its own worker at 60–230 ms here), so real-browser ping and hold rates aren't measured yet. A first client-side lag simulator doubled the jitter (it waited on the busy main thread twice) and was replaced by the authority-side one. Fixed a fixed-sleep flake in the offline smoke (reload). The Phase 1 playtest is still owed.

*(Older entries: docs/archive/ROADMAP-log-B0-B2.md, docs/archive/ROADMAP-log-B3-B4a.md, docs/archive/ROADMAP-log-B4b-B5a.md, docs/archive/ROADMAP-log-B5b-B6a.md, docs/archive/ROADMAP-log-B6b-B6c.md, docs/archive/ROADMAP-log-B7a.md (also B7b))*

## Decision Changes
(log any change to a LOCKED item here: date, what, why)
- 2026-12-19: echo delay is random per 2 s burst/run window instead of per single sound (GDD §4.1), so bursts and runs echo coherently.
- 2026-12-19: B4 split into B4a (sound + residual echoes) and B4b (Phantom + Scan Pulse): it was about twice the size of B3 (CLAUDE.md: keep batches small).
- 2026-12-19: B5 split into B5a (nav, perception, states, difficulty) and B5b (personalities, cover, Phantom/Scan use); the bots' objective state moves to B6, where the objectives first exist.
- 2026-12-19: B6 split into B6a (the core loop, playable end to end with bots) and B6b (map event, awards, scoreboard): same reason as B4/B5.
- 2026-12-21: the user started Phase 2 (B7) before the Phase 1 playtest gate ("Start Phase 2 B7"). The gate stays on the roadmap as owed.
- 2026-12-21: B7 split into B7a (server room, codec, socket transport, per-viewer snapshots: playable online) and B7b (anonymous bodies, interpolation buffer, lag simulator, size budget): it was about twice a normal batch.
- 2026-12-21: B7b split into B7b (anonymous bodies + the snapshot size budget: the wire) and B7c (interpolation buffer, lag simulator, ping: the feel). Same reason. B7a's "every message carries its own structures" codec is replaced by a per-connection stream codec to meet the 600-byte budget.
- 2026-12-22: B8 split into B8a (lag-compensated hits), B8b (reconnect, mid-match join/leave, bot hand-off, room lifecycle, per-client sound radius) and B8c (matchmaker, deploy). It held six separate systems (CLAUDE.md: keep batches small). The rewind cap is 250 ms, not TECH's 200: ours spends 100 ms on interpolation (not LOCKED; TECH updated).
- 2026-12-19: B6b split again: B6b = the 3 map events (gameplay first, CLAUDE.md), B6c = awards cards + Tab scoreboard (UI). The Phase 1 gate moves after B6c.
