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
- [ ] **B13b: Weapon mastery and daily challenges**: per-weapon XP and mastery ranks, 3 daily challenges with XP; mastery skins wait for the weapon models (split from B13, 2026-12-23).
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

**B13a, 2026-12-23:** B13 split (B13b: weapon mastery, daily challenges). Characters lock behind levels, the user's pick: GHOST 2, SPECTRE 4, WRAITH 6. `client/src/game/progress.ts` (pure): `matchXp` (match 100, win 150, draw 50, extraction 150, pickup 40, stopped 60, award 50, kill 25), `levelOf` (500 to level 2, +250 a level), `addXp` returns what opened, `loadProgress` survives junk, `saveStore` prefers `window.CrazyGames.SDK.data` (same API as localStorage). main.ts awards a match once, on the frame it's seen ending (a reload onto the results gives nothing); the first training finish gives 250 once. UI: level chip and bar on the menu, locked cards (LOCKED · LEVEL n, a click shakes the card and doesn't pick), an XP strip on the results (total, lines, the bar filling, LEVEL UP, UNLOCKED). Typecheck 0, 221 tests (24 files); mutations 7/7 (ghost open at 1, level off by one, kills weigh most, negative saves, SDK ignored, wins not counted, a match awarded every frame). Smokes: new `smoke-progress` OK; tutorial (+250 XP once), characters (now seeds a level 6 save), offline, events, loadout, UI, settings, look, online OK.
Not done or known: the lock is client-side only (no accounts: an online server takes any character). The SDK save is untested against the real SDK (it loads in B19). A second training finish giving nothing is unchecked by a smoke. A reload during the results gives no XP for that match.

**B12, 2026-12-23:** Two map events, chosen by the user (mission conditions dropped: "keep it simple"). `MapEventKind` adds `surge` and `vent` (the draw now picks from five, skipping any the map can't host); `GameMap.surgeSite` (Reactor floor, -6.5 0 0) and `ventZone` ("Maintenance Tunnels"). Core Surge: `Core.bonus`, spawned on start, `expire` event if still at its spot when the surge ends, no replacement after its extraction. Vent Purge: `World.stepVent` cuts every nav edge into the zone from the warning on (bots stop going in, one inside can still walk out) and deals 7.5 damage every 0.5 s from nobody while it runs; a bot in the zone leaves first, shooting on the way, and fetching bots skip cores in it. Client: banners in teal and orange, feed lines, a BONUS CORE marker, a chime and a hiss, an orange haze in the tunnels, hurt sound and shake in the gas, "VENT GAS" in the killfeed. Found: the event banner's "alert" class picked up the menu's `.alert` rule (16 px lower, over the feed) on the Alarm Sweep's pinged banner too; renamed `hot`. Typecheck 0 errors, 212 tests (23 files); mutations 7/7 (a carried bonus core removed, the bonus core replaced, never expiring, gas everywhere, gas in the warning, bots not leaving, no nav cut). Smokes: new `smoke-events` OK in the 2 runs of its final version (4 of 5 overall: one missed a feed line that had already scrolled away, a test fix; marker, feed, fade; 15 a second in the tunnel, none outside, haze on and off); offline, tutorial, loadout, characters, UI, settings, look, online OK.
Not done or known: bots don't go out of their way for the bonus core (they fetch it when it's the nearest). The East Tunnel terminal can be the active one during a Vent Purge: carriers must wait or risk the gas. Balance untested by people.

*(Older entries: docs/archive/ROADMAP-log-B0-B2.md, docs/archive/ROADMAP-log-B3-B4a.md, docs/archive/ROADMAP-log-B4b-B5a.md, docs/archive/ROADMAP-log-B5b-B6a.md, docs/archive/ROADMAP-log-B6b-B6c.md, docs/archive/ROADMAP-log-B7a.md (B7a to B16c, B9a, B9b, B10a, B11a, B11b) (also B7b, B7c, B8a, B8b, B8c, Pages preview, B16a, the movesAfter fix))*

## Decision Changes
(log any change to a LOCKED item here: date, what, why)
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
