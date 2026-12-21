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
- [ ] **B7b: Netcode feel**: enemies get phantoms and players as one anonymous body list, a 100 ms entity interpolation buffer, a lag/jitter/loss simulator to tune prediction and reconciliation against, ping display, snapshot size budget.
- [ ] **B8: Authority & resilience**: lag-compensated hits, join/leave mid-match, reconnect within 30 s, bot backfill and hand-off, room lifecycle, matchmaker (quick play plus private room code), deploy (Fly/Render) and a health check.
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

**B7a, 2026-12-21:** `packages/server`: an HTTP + WebSocket server (`ws`) with one BLACKSITE room running the same World at 30 Hz; every empty slot is a [BOT] (shared `sim/roster.ts`, also used by the worker), a joining human replaces a bot in the squad with the fewest humans, a leaver is replaced by a bot, the last one leaving puts the room to sleep, Play again restarts for everyone in the same squads. 10 s ping heartbeat, 8-human limit, backpressure (a slow client skips snapshots), `/health`, test hooks only with `ECHO_DEV=1`. Shared: msgpackr codec (`encode`, `decodeServer`, `decodeClient` that never throws), `sanitizeInput`, a 30-input queue cap, `snapshotFor(world, viewer, events)` (only your own entry has `own`: health, gun, charges, input ack; Scan events to their owner only). Client: `SocketTransport`, `?server=` and `?name=`, disconnect overlay, F3 bytes in. 119 tests (+15), 20 mutation checks all caught, online smoke: two browsers in one room see each other by name, 0 m correction on localhost, Alice's hit takes Bob 100 → 16, no private data leaks, Bob's slot goes to a [BOT]. Snapshot ≈ 1.6 KB (≈ 47 KB/s per player). Build is 178 KB gzipped (+12 KB msgpackr).
Not done or known: phantoms are still a separate list on the wire (an enemy client could tell them apart: B7b), no interpolation buffer or lag testing yet (B7b), sounds aren't range-filtered per client (B8), no reconnect, one room only, not deployed (B8). msgpack turns -0 into 0 (harmless: no sim code depends on the sign of zero). The Phase 1 playtest is still owed.

**B6c, 2026-12-19:** A personal match score (shared `sim/awards.ts`: kill 100, pickup 100, extraction 300, stopped carrier +100, phantom victim 50; the squad score is still extractions only) sorts a hold-Tab scoreboard (squads in standing order, players by score, dead greyed) and picks the MVP. The match now counts trigger pulls, pulls that damaged an enemy player, and Ghost Story victims (each enemy that shot, or as a bot locked onto, one of your phantoms, once per phantom). The results panel deals 6 award cards (MVP, Sharpshooter 15+ shots, Ghost Story, Courier, Closer, Spoilsport; ties: score, then fewer deaths, then id; "nobody" on zero) above the table, which gains a SCORE column. 104 tests (+7), 14 mutation checks all caught, smoke holds Tab (8 rows, hidden on release, focus doesn't move) and checks 6 cards. 8 bots: 0.11–0.14 ms per tick. Build is 166 KB gzipped.
Not done or known: score weights are first guesses (constants `SCORE`); bots fool each other with phantoms a lot (about 35 per 100 s), so Ghost Story often goes to a bot. Not playtested by a human: **the Phase 1 gate is next.**

**B6b, 2026-12-19:** One map event per match, drawn from the seed on its own hash stream (sites and terminals unchanged), warned 5 s ahead, starting at 3:00 left. Power Failure (20 s): lights fade to a pulsing emergency red and fog closes in; your flashlight is a real SpotLight, everyone else's a cheap additive cone; bots see 20 m instead of 42. Lockdown (30 s): 2 of the 12 ground doors seal: solid for movement (client prediction too), bullets, sound occlusion and bot sight; the nav edges through them are cut and bots re-plan; anyone in the doorway is pushed out; a slab slams down. Alarm Sweep (10 s): once a second anyone faster than walking is pinged to everyone (red marker 1.5 s, "YOU WERE PINGED"); quiet bots walk, bots chase enemy pings within 30 m. Banner with countdown, feed lines, sounds (beeps, power-down, klaxon, siren). 97 tests (+15), 18 mutation checks all caught, smoke forces all 3 in the browser. 8 bots: 0.09–0.12 ms per tick, sealing doors ~5 ms once. Build is 164 KB gzipped.
Not done or known: fixed a B6a bug: hidden HUD markers stayed on screen (a CSS `display` beat `[hidden]`). The match end now closes the event too (doors open, lights back). The smoke test failed once in 6 runs in parts 1–3 (not the events); it now prints which part failed. Awards and the Tab scoreboard are B6c. Not playtested by a human.

*(Older entries: docs/archive/ROADMAP-log-B0-B2.md, docs/archive/ROADMAP-log-B3-B4a.md, docs/archive/ROADMAP-log-B4b-B5a.md, docs/archive/ROADMAP-log-B5b-B6a.md)*

## Decision Changes
(log any change to a LOCKED item here: date, what, why)
- 2026-12-19: echo delay is random per 2 s burst/run window instead of per single sound (GDD §4.1), so bursts and runs echo coherently.
- 2026-12-19: B4 split into B4a (sound + residual echoes) and B4b (Phantom + Scan Pulse): it was about twice the size of B3 (CLAUDE.md: keep batches small).
- 2026-12-19: B5 split into B5a (nav, perception, states, difficulty) and B5b (personalities, cover, Phantom/Scan use); the bots' objective state moves to B6, where the objectives first exist.
- 2026-12-19: B6 split into B6a (the core loop, playable end to end with bots) and B6b (map event, awards, scoreboard): same reason as B4/B5.
- 2026-12-21: the user started Phase 2 (B7) before the Phase 1 playtest gate ("Start Phase 2 B7"). The gate stays on the roadmap as owed.
- 2026-12-21: B7 split into B7a (server room, codec, socket transport, per-viewer snapshots: playable online) and B7b (anonymous bodies, interpolation buffer, lag simulator, size budget): it was about twice a normal batch.
- 2026-12-19: B6b split again: B6b = the 3 map events (gameplay first, CLAUDE.md), B6c = awards cards + Tab scoreboard (UI). The Phase 1 gate moves after B6c.
