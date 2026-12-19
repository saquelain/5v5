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
- [ ] **B5b: Bots v1, character**: personalities (Aggressive, Defensive, Patient, Opportunist, Chaotic), cover points, Phantom and Scan Pulse usage.
- [ ] **B6: BLACKSITE mode**: cores, bot objective state (wants cores, escorts the carrier, ambushes terminals), carrying rules, core hum, rotating terminals, contested extraction, scoring, 7-min timer, 1 map event, match-end awards screen, "Play again" in one click.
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

**B5a, 2026-12-19:** Real bot brain replaces the B3 sparring bots (and `map.patrols`). Nav graph built from the map's boxes on first use (4,504 nodes on both floors in ~100 ms), every edge checked with the real movement code, kept to the strongly connected part; A* (~0.4 ms a path) plus string pulling. States: roam (core sites, terminals, random nodes), investigate (enemy sounds heard by tier radius, hits from unseen shooters, last-seen spot; walks the last 12 m quietly), fight (sight + reaction + aim error + bursts), retreat below 35 HP once per life to the nearest node the enemy can't see, reload, go back in. Difficulty easy/normal/hard (`?bots=`): reaction 200–450 ms, aim error, echo discernment 10/45/80 %. 60 tests (+12 net), 11 mutation checks, smoke on hard: 7/7 bots moved, kills in the feed. 8 bots cost 0.11–0.17 ms per tick. Build is 156 KB gzipped.
Not done or known: found and fixed "every bot thinks it was hurt at tick 0" (−1 sentinel). Bots don't use cover points, Phantom or Scan yet and have no personalities (B5b). They walk straight at far targets in a fight and only jump when stuck. Not playtested by a human yet.

**B4b, 2026-12-19:** Phantom (Q, 2 charges, 25 s each): a 180-sample ring buffer per player records pose + the sounds made each tick; the phantom replays the last 6 s from where you were, re-making your steps, shots (fake tracers) and their echoes, then vanishes. Bullets pass through any phantom with a teal ripple, never damage or a hit marker. Scan Pulse (F, 1 charge, 40 s): pulse, red X on pending echoes and phantoms within 20 m (the X follows the phantom), white rings on other players' running steps for 2 s. Ability HUD with charges/timers; own-only sounds for phantom start, scan ping and ripple. Placeholder bots shoot phantoms until they see a ripple. 49 tests (+9), 5 mutation checks, smoke: phantom appears exactly where you stood (0.00 m), shots ripple, scan marks it. Build is 156 KB gzipped.
Not done or known: found and fixed "Q held while dead fires a phantom on respawn". Bots never use Q/F themselves (B5). Phantom/scan visuals are placeholders. B7 must hide phantoms from enemy clients' data (TECH.md notes).

**B4a, 2026-12-19:** The sim emits SoundEvents: gunshots, running steps (shared stride detector; walk/crouch steps are 4 m and leave no residual), landings, reload starts. Every loud sound queues a residual that replays once 5–8 s later at the original spot, even if the owner moved or died; one delay per 2 s burst/run window keeps rhythm. Client: HRTF 3D audio (12 HRTF voices, then equal-power; 32-voice cap with steps yielding to shots), wall occlusion by ray, the echo tell (comb + detune + pre-swell at 70 %), and the sound ring (solid = real shot, hollow teal = echo). 40 tests (+7), 4 mutation checks, smoke checks your own echo replays on the correct side (−90° measured) and bots are heard. 0.06 ms per tick with 8 bots. Build is 154 KB gzipped.
Not done or known: bots still ignore sound (B5). Ring shows gunshots only (no footsteps, by design). Echo-tell audibility is untested by ear: please listen. Online servers must cull sounds by distance (B8 note in TECH.md).

**B3, 2026-12-19:** Players take damage, die and respawn in the shared sim: 5 s timer, at the squad spawn or on a teammate who's been calm for 3 s, 2 s spawn protection that firing ends, friendly fire off, kill/spawn events, shooter position on hits. Client: killfeed, health bar, damage direction arcs plus a hurt vignette, death screen with a third-person spectate camera on the living teammate (death cam otherwise), placeholder box operatives (squad colours, teammate name tags), other players' tracers and distance-scaled shots. Offline default is now a **skirmish**: you + a `[BOT]` teammate vs 3 `[BOT]` duos, run by a placeholder sparring brain (fixed patrol per squad, sight-only, reaction delay, aim error, bursts); `?mode=range` keeps the B2 range. 33 tests (+8), 4 mutation checks, smoke covers die → spectate → respawn and a bot kill. Build is 152 KB gzipped.
Not done or known: no scoreboard (Tab) yet; bots ignore sound and walk fixed routes (B5); spectate is third person only; shots aren't positioned in 3D (B4). Default operative model requested in ASSETS.md.

**B2, 2026-12-19:** Weapons in the shared sim: K-7 Carbine (10/s), Wasp (15/s), Breacher (9-pellet fixed pattern, shell reload), Sidewinder (semi). Fixed recoil patterns that the camera follows and that recover; first-shot accuracy; ADS (zoom, slower movement, lower sensitivity); reload; slot switching with draw time; damage falloff and headshots. The authority resolves hits; the client predicts shots for instant sound/flash/tracers/impacts, and hit markers come only from the authority. 9 practice dummies (2 strafing, 1 crouched behind cover) respawn in 2 s. Synth sounds for shots, reloads, hit, headshot and kill. 25 tests (fire rates, triggers, reloads, TTK, falloff, head/body/wall tracing, first-shot accuracy, recoil, prediction = authority), a mutation check on the headshot multiplier, and a smoke test that kills a dummy and reloads. Build is 148 KB gzipped.
Not done or known: in 1 of 8 headless smoke runs a quick R tap didn't start a reload. It wasn't reproduced in 5 more runs and the cause is unknown (suspected headless timing), so the user should watch for it. No player-vs-player damage yet (B3); user-supplied models replace the box weapons and dummies (docs/ASSETS.md); weapon models are simple boxes; tracers are 1 px lines; no hit sounds positioned in 3D yet (B4).

*(B0–B1 entries: docs/archive/ROADMAP-log-B0-B1.md)*

## Decision Changes
(log any change to a LOCKED item here: date, what, why)
- 2026-12-19: echo delay is random per 2 s burst/run window instead of per single sound (GDD §4.1), so bursts and runs echo coherently.
- 2026-12-19: B4 split into B4a (sound + residual echoes) and B4b (Phantom + Scan Pulse): it was about twice the size of B3 (CLAUDE.md: keep batches small).
- 2026-12-19: B5 split into B5a (nav, perception, states, difficulty) and B5b (personalities, cover, Phantom/Scan use); the bots' objective state moves to B6, where the objectives first exist.
