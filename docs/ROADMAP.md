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
- [ ] **B16: Visual polish**: operative models, animations, lighting pass, FX.
- [ ] **B17: Audio polish**: mix, voice lines, music.
- [ ] **B18: Performance & balance**: profiling, low-end preset, telemetry-driven tuning.

## Phase 5: CrazyGames
- [ ] **B19: SDK integration**, check the current CrazyGames requirements, then run the full submission checklist.

---

## Progress Log
(newest first; 2–5 lines per batch)

**Fix: `movesAfter` under `--lag`, 2026-12-22 (asked by the user, not a batch):** after `devDrop()` Bob sometimes moved 0 m (1 of 4 runs here, 0 m with `alive: false`). The cause was not the input numbering: `Room.disconnect` threw away the server lag simulator's inbound queue, so the `devShield()` sent just before the drop never arrived and the bots killed the 16–44 hp Bob, and a dead player sends no inputs. A real WebSocket delivers what was sent before the close, so the room now handles the queue first (`LagQueue.drain`). Also, a resumed seat had no lag at all (lag was set only for new seats): it's now set before the seat is chosen. +1 room test (both halves mutation-checked: each fails alone). 156 tests; `--lag` smoke 3/3 OK (moved 1.9–2.4 m, `protected: true` after the drop), plain 2/2, offline OK.
Not done or known: the brief's "client-side `LaggyTransport`" doesn't exist (the simulator is server-side, B7c); this repo has no B16a yet. While debugging, 2 debug runs failed `rooms` (`/health` counted 3 rooms, not 2) and 1 failed `smooth` (jerky 6): not seen in the 5 smoke runs after the fix, not investigated.

**Pages preview, 2026-12-22 (asked by the user, not a batch):** `.github/workflows/pages.yml` type-checks, tests, builds and publishes the client to https://saquelain.github.io/5v5/ on every push to the work branch (offline: you + [BOT]s). The offline smoke passed from a `/5v5/` subfolder. The owner turns Pages on once (Settings → Pages → Source: GitHub Actions).

**B8c, 2026-12-22:** Rooms. `server/src/lobby.ts` routes each first `join`: a held token → its room (a reconnect always finds its seat), `room:"new"` → a new private room, `room:CODE` → that room (4004 if none; case and spaces ignored), else quick play: the public room with a match on and a free seat (held seats aren't free) that has the most people, or a new one. Codes: 4 of 23 letters (no I/L/O). Empty public rooms close at once, private ones after 10 min; a socket with no `join` in 10 s is closed (4002); at the limit 4003. The client: `?online` uses the page's own server, `?room=`, the private code replaces `new` in the address bar, the menu shows the room and a clean invite link; refusals 4001–4004 are final (no retry). `CLIENT_DIR` makes the server serve the build (`/` → `/?online`, hashed assets cached for good, nothing outside the folder); `render.yaml` (free plan, `MAX_ROOMS=6`). 155 tests (+7), 19 mutation checks, all caught (2 only after fixing tests). A room costs ~0.2 ms a tick here (measured), so Render's 0.1 CPU gets 6 rooms. Online smoke (both modes) adds a rooms phase on pages the game server serves; offline smoke OK.
Not done or known: the deploy itself (B8d). The menu has no Quick play / Create / Join buttons yet: rooms are URL-only until B9's front-end (CrazyGames invite links in B19). The B7c `smooth` check failed once in 5 plain runs (jerky 2 vs ≤ 1; two SwiftShader pages show 130–155 ms ping on localhost), not B8c code. A server over its CPU budget has no tick-overrun warning yet.

**B8b, 2026-12-22:** Reconnect and hand-off. Every online welcome carries a fresh seat token (sessionStorage per tab). A dropped connection's seat is held 30 s (`RECONNECT.holdMs`): the operative stands idle (an empty input a tick, so it still falls) and a carried core drops at once; `join{token}` gets the same operative back (`resumed`, inputs numbered from 1 again, a fresh view). `ReconnectingSocket` retries on its own (0.5 → 4 s backoff, "CONNECTION LOST · RECONNECTING…" banner). After the hold `World.handToBot` turns the same id into a `[BOT]` (body, hp, gun carry on; its own board line starts at 0). Held seats count toward the 8. A joiner replaces a dead bot first, a carrier last. Snapshots keep only sounds within `soundRadius + 4 m` of the viewer (and of living squadmates while dead): one shared `soundRadius` for players, bots and the server. 148 tests (+3, 1 rewritten), 17 mutation checks: 16 caught, 1 equivalent (token rotation); two only after fixing tests, two lines removed as dead code. Online smoke (both modes): a drop is back in ~1 s with the same id and Bob walks on, a reload resumes too, a leaver's seat is held then `[BOT] Moth` drives it; offline smoke OK.
Not done or known: several rooms moved to B8c (the matchmaker picks the room). One run showed Bob 45 m away right after resuming (a respawn or a stale position?): not reproduced in 3 more runs, now caught by a 1–8 m bound. Others' gunfire tracers and hit events still go map-wide (they carry no ids, but `hit.sx/sz` is the shooter's position): a candidate for B8c. Test hooks added: `devDrop`, server `HOLD_MS` (dev only).

*(Older entries: docs/archive/ROADMAP-log-B0-B2.md, docs/archive/ROADMAP-log-B3-B4a.md, docs/archive/ROADMAP-log-B4b-B5a.md, docs/archive/ROADMAP-log-B5b-B6a.md, docs/archive/ROADMAP-log-B6b-B6c.md, docs/archive/ROADMAP-log-B7a.md (also B7b, B7c, B8a))*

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
- 2026-12-19: B6b split again: B6b = the 3 map events (gameplay first, CLAUDE.md), B6c = awards cards + Tab scoreboard (UI). The Phase 1 gate moves after B6c.
