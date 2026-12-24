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
- [x] **B10b: The user's operator in play and on the menu**: other players, bots and phantoms wear the user's operator pack (your squad blue, every other squad tan: the user's pick), animated from how they move, carbine in hand, a shot on the upper body, Death; your operator turns beside the menu.
- [x] **B10c: Character silhouettes**: the user's GHOST (long coat, deep hood), SPECTRE (visor band, tall antenna) and WRAITH (slim, long scarf) packs on the operator skeleton, worn in play on both sides (the user's pick; a phantom wears its owner's look) and on the menu by your pick.
- [x] **B11a: Longline and loadout**: the Longline bolt sniper (scope, one-shot head, two-shot body, loud), a loadout row on the menu and pause screen (one of four primaries, the Sidewinder fixed), from your next life mid-match; T swaps only on the practice range.
- [x] **B11b: Echo replays removed** (the user's call, in place of the Tracer, which only marked echoes): sounds play once, live; the core hum plays live; Scan marks phantoms and footsteps; SPECTRE's Wide Scan marks stay 5 s; training's ECHOES step is now MOVE QUIETLY.
- [x] **B12: 2 more map events**: Core Surge (a bonus core in the Reactor for 30 s) and Vent Purge (gas in the Maintenance Tunnels for 20 s, 15 damage a second); mission conditions removed by the user, 2026-12-23.
- [x] **B13a: XP, levels, character unlocks, save**: XP on the results (objectives weigh most), account levels, GHOST/SPECTRE/WRAITH open at 2/4/6, a level chip on the menu, the save through the CrazyGames SDK data module when present (else localStorage).
- [x] **B13b: Weapon mastery and daily challenges**: mastery ranks I–V per gun (badge on the loadout card, XP per rank), 3 daily challenges with XP, shown on the menu and the results; mastery skins wait for the weapon models (split from B13, 2026-12-23).
- [x] **B14a: DEAD CITY, offline**: an original desert town (the user's pick) on 3 levels (Cisterns, streets, roofs), pinwheel-symmetric, 6 sites and 3 terminals placed by measured bot matches, 4 of the 5 map events (no Power Failure in daylight); a map row on the menu (offline skirmish), remembered; a desert daylight look (sun, sky, sandstone, matte stone); its own menu shots (split from B14, 2026-12-23).
- [x] **B14b: DEAD CITY dressed** (split from "online and dressed", 2026-12-24: the props came first): the user's 13 props (stalls, bazaar counters, kiosk, wagon, hand cart, crate stacks, crates, barrels, well, palm, rooftop water tank, sandbag walls) drawn in place of 72 of the town's boxes (80 copies: some crates stand two high); the sim keeps the boxes, so collision, cover and bots are unchanged. Boxes stay until a model loads, or if it fails.
- [ ] **B14c: DEAD CITY online**: map choice for online rooms (quick play picks or rotates; the room's map in its code and on the menu). Then playtest both maps with people.
- [ ] **B15: Gadgets**: Flash, Door Sensor, EMP. Characters VEX, BRICK, ZERO (split if big).

## Phase 4: Polish
- [x] **B16a: Look (moved ahead of B8d/B9, see Decision Changes)**: baked AO on a subdivided map mesh, PBR materials with generated normal and roughness maps, a dim reflection environment, post chain (bloom, grade, ACES, vignette, grain, SMAA), night sky, HDR lamp fixtures with light shafts and dust, warm yard lamps; High/Low with an automatic drop to Low.
- [x] **B16b: Combat FX**: muzzle flash, smoke and casings, glowing travelling tracers, sparks, embers, dust and scorch marks, hit and kill bursts, a stronger kill marker, render-only screen shake (`?shake=0`), the Echo ripple and Scan pulse in the new look (the Phantom body stays unchanged: it must pass for a real player).
- [x] **B16c: Menu and HUD look**: the live match as the menu backdrop through a slow camera (4 set shots), a new menu panel, one typeface (Saira, bundled), HUD motion (ammo kick, health chip, kill feed, banners, death and results entrances), reduced-motion respected. (Operative models and animations wait for the user's models: docs/ASSETS.md.)
- [x] **B16d: Guns and objective models (the user's)**: the five guns in first person, the Data Core (on the floor and on a carrier's back), the terminal consoles and the Lockdown blast doors from the user's CC-BY models (boxes stay until each loads, or if one fails); each terminal is now a solid console (the user's call). Characters and the operative wait for B10b, DEAD CITY props for B14b.
- [x] **B16e: The user's rifle pack (the Carbine)**: the animated rifle in first person (fire, last round with the bolt locked back, reload, empty reload, dry fire), its eight recorded sounds, its muzzle-flash images, its brass cases and a magazine that falls to the floor; the Carbine reloads in 1.6 s with rounds left and 2.1 s from empty (the user's pick). The other four guns wait for the user's packs.
- [x] **B16f: The other four guns from the user's packs** (Wasp, Breacher, Sidewinder, Longline; the user sent all four at once): the B16e pipeline made general (`render/gunpacks.ts`, one table per pack), each gun's clips, sounds, flash images, brass and magazine; the Breacher loads shell by shell with the pump closing on an empty gun; the Longline's scope is the pack's image; a gun's files load when it reaches your loadout. Reloads: every magazine gun has two times (the user's pick).
- [x] **B16g: Download back under 5 MB** (the user asked after B10c): the body clips ship once, in `operator-blue.glb`; the other four body files keep only their own tracks. Measured on the live site with gzip.
- [x] **B16h: First-person arms (the user's pack)**: your character's arms hold every gun (the operative wears blue: your own squad), the gun on the hand bone; the arm clips lead: hip and aimed loops faded by aim, walk, run and sprint by speed, a draw, each shot (full auto kicks with the held-trigger loop), the reloads stretched to the game's times with the gun's clip starting inside them, the shotgun shell by shell (hand to the port, pump closing on an empty gun), a jump and a landing. Without the files the gun shows alone as before.
- [x] **B16i: Sprint slide** (the user asked, 2026-12-24, done before B14c): C while sprinting slides for 1.2 s, low, with the gun down (no firing, aiming or new reload: the user's pick); jump cuts it short, then a 1.5 s cooldown (the user's pick). Bodies, phantoms and your arms play the user's new slide clips; the view tilts; a slide is heard 15 m off. Bots don't slide yet.
- [ ] **B17: Audio polish**: mix, voice lines, music.
- [ ] **B18: Performance & balance**: profiling, low-end preset, telemetry-driven tuning.

## Phase 5: CrazyGames
- [ ] **B19: SDK integration**, check the current CrazyGames requirements, then run the full submission checklist.

---

## Progress Log
(newest first; 2–5 lines per batch)

**Fixes after the B16i playtest, 2026-12-24:** The user: the slide is "very slow", the sniper scopes slowly, its bolt is worked mid-screen, and a sniper shot should kill unless it hits a leg. (1) Slide 9.0 → 8.0 (0.5 s) → 5.5 (0.9 s) → 3.0 m/s, ~8.1 m (was 5.5). (2) Longline scope 0.35 → 0.2 s. (3) A quick-scope (shoot, let go of aim) kept the arms' aimed bolt clip at the eye after the scope picture went; now it hands over to the hip clip from the same point (`hipTwin`, `Arms.swap`). Aimed and hip bolts were already fine. (4) A leg zone (below 0.85 m, crouched 0.45): Longline 115 damage (105 at range), head ×1.5, legs ×0.5; every other gun unchanged (legs = body).
Measured: 289 unit tests (3 new or rewritten: one-shot body, legs ×0.5 only on the Longline, the hip-twin handover), mutations caught (leg multiplier ignored: 2 tests fail; leg zone never set: 1; no handover: smoke-sniper fails). New smoke-sniper 5/5 alone: held aim keeps the scope through the bolt, a quick-scope hands over (screenshot: bolt low right, centre clear); in the full run its check missed the short hip clip between frames (handover did happen, swaps 1), so it now reads the handover from the arms. smoke-slide distance check now 6–10 m. Full smoke run on this build in progress at commit time.

**B16i, 2026-12-24:** Sprint slide (the user asked; B14c waits). Shared: `MoveState` gains `slide`, `slideX/Z`, `slideCd`; C while sprinting on the ground starts a 1.2 s slide on a fixed line, its speed by `SLIDE.curve` (7.7 → 3.3 at 0.8 s → 2.3 m/s), crouched throughout; jump ends it; any end starts a 1.5 s cooldown; `sliding()` blocks fire, aim and new reloads. Bodies and phantoms carry `sliding`; a `slide` sound (15 m). Client: `RifleSlide` on bodies, `Slide` on your arms, a 0.05 rad view roll, a scrape sound, no dry click mid-slide; the menu's key row says "crouch · sprinting: slide". Assets: the user's updated packs; +208 KB raw (arm clip files +31–49 KB each, body files +2–17 KB).
Measured: 286 unit tests (6 new in `slide.test.ts`), 5/5 sim mutations caught (no fire block, no cooldown, jump not cancelling, phantom history without the slide, not low after a tap), new smoke-slide 11/11 (36 predicted ticks; a jump cut one at 16; the phantom's body plays RifleSlide) and its mutation (no arm Slide) caught, smoke-start 5/5. The full smoke run was still going at the first commit; results follow in the next one.
Not done or known: bots don't slide (they hold C into cover only below slide speed, so they never slide by accident); no slide on stairs or slopes beyond what crouch movement does; the slide clip's feet aren't matched to the speed curve (played at 1×).

**Fixes after the B14b playtest, 2026-12-24:** (1) Aiming shook the arms and gun on every gun: the shared aim step "stepped down" also when already at its target, so a held aim flipped 1 → 0.85 → 1 every tick (since B2; the B16h arms swing a whole pose by it, so it finally showed; aimed spread and recoil flickered too). Now it moves toward the target and stops; the hand moves 0.00004 m a frame aimed, was 0.0075. Unit test (fails on the old step) and smoke-guns `carbineAimSteady`/`sidewinderAimSteady`. (2) A click with the game engine not running (the user saw an empty town drifting forever, probably a page cached across the deploy) now keeps the menu and says to reload; a worker that fails to load says so at once. New smoke-start 5/5 (mutation: without the guard it fails).

*(Older entries: docs/archive/ROADMAP-log-B16h.md (B16h, B14b), docs/archive/ROADMAP-log-B16g.md, docs/archive/ROADMAP-log-B10c.md, docs/archive/ROADMAP-log-B10b.md, docs/archive/ROADMAP-log-B16f.md, docs/archive/ROADMAP-log-B16e.md, docs/archive/ROADMAP-log-B16d.md, docs/archive/ROADMAP-log-B14a.md, docs/archive/ROADMAP-log-B0-B2.md, docs/archive/ROADMAP-log-B3-B4a.md, docs/archive/ROADMAP-log-B4b-B5a.md, docs/archive/ROADMAP-log-B5b-B6a.md, docs/archive/ROADMAP-log-B6b-B6c.md, docs/archive/ROADMAP-log-B7a.md (B7a to B16c, B9a, B9b, B10a, B11a, B11b, B12, B13a, B13b) (also B7b, B7c, B8a, B8b, B8c, Pages preview, B16a, the movesAfter fix))*

## Decision Changes
(log any change to a LOCKED item here: date, what, why)
- 2026-12-24: every magazine gun reloads faster with rounds left (Wasp 1.4 s, Sidewinder 1.1 s, Longline 2.4 s; empty unchanged at 1.8, 1.4, 3.0), and an empty Breacher's first shell takes 0.8 s (it is chambered and the pump closes). The user's pick ("Two times, like rifle") over keeping one time or using the packs' faster clip times.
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
