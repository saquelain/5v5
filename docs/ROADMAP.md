# ECHO PROTOCOL: Roadmap & Progress

One **batch** = one Claude session, sized to finish cleanly. Do the first unticked batch, and only that one.
Every batch ends with: build passes, type-check passes, the user can playtest it, and the Progress Log is updated.

## Phase 0: Planning
- [x] **B0: Design docs.** CLAUDE.md, GDD, TECH, ROADMAP, LESSONS.

## Phase 1: Core playable (offline, vs bots). Goal: genuinely fun solo
- [ ] **B1: Scaffold + greybox + movement**
  - npm workspaces (shared/client/server), Vite, TS strict, Vitest, scripts from TECH.md.
  - BLACKSITE greybox as box data, with zones, spawns, sites and terminals marked. Merged-mesh renderer with basic lighting.
  - FPS controller in `shared/sim/movement.ts`: walk, sprint, crouch, jump, gravity, AABB collision, stairs and ramps. Pointer lock.
  - Sim runs in a Web Worker through LocalTransport (the architecture from day 1).
  - *Done when:* you can walk the whole map at 60 fps, with no falling through floors or snagging on walls.
- [ ] **B2: Gunplay**
  - Hitscan weapons from the constants table: Carbine, Wasp, Breacher, Sidewinder. Recoil patterns, spread, ADS, reload, switching.
  - Viewmodel with recoil kick and reload motion. Muzzle flash, tracers, impact decals.
  - Synth gun sounds, hit marker, headshot sound, damage numbers off by default.
  - Static target dummies with health.
  - *Done when:* each gun feels distinct and shooting feels instant.
- [ ] **B3: Combat loop**: health, damage, death, killfeed, respawn timer, spectate teammate, squads (4×2), damage direction indicator.
- [ ] **B4: Echo System v1**: SoundEvents, residual echoes with audio tells, HRTF audio, sound ring HUD, Phantom (Q) with ring buffer, phantom ripple-on-hit, Scan Pulse gadget. Tests for residual timing and the phantom buffer.
- [ ] **B5: Bots v1**: nav graph, perception (sight plus SoundEvents only), states (roam, investigate, fight, retreat, objective), personalities, difficulty, Phantom usage, `[BOT]` tag.
- [ ] **B6: BLACKSITE mode**: cores, carrying rules, core hum, rotating terminals, contested extraction, scoring, 7-min timer, 1 map event, match-end awards screen, "Play again" in one click.
  - **Phase 1 gate:** the user playtests 3+ matches. If it isn't fun, fix that before Phase 2.

## Phase 2: Real online multiplayer
- [ ] **B7: Server + netcode**: Node WS room running the same World, SocketTransport, client prediction and reconciliation, entity interpolation, protocol codec with tests.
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

**B0b, 2026-12-19:** Read the MJ CRM docs and wrote 24 transferable rules into LESSONS.md §A. Web-checked the stack and CrazyGames limits (TECH.md Sources). Added: no text chat in MVP, plan for Full Launch multiplayer. Open: the git rule (LESSONS §C) is waiting on the user.

**B0, 2026-12-19:** Wrote the design and tech docs. Locked: TypeScript + Three.js + Node/ws, one shared sim (Worker offline, Node online), 4×2 Duos, BLACKSITE extraction mode, Echo v1 = residuals + Phantom + Scan Pulse. 

## Decision Changes
(log any change to a LOCKED item here: date, what, why)
