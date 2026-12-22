# ECHO PROTOCOL: Technical Architecture

## Stack (LOCKED)
| Part | Choice | Why |
|---|---|---|
| Language | **TypeScript** everywhere, `strict` | one language for client, server and shared sim |
| Rendering | **Three.js** | small, mature, no engine lock-in, fast to load (a game engine would be heavy for CrazyGames) |
| Bundler | **Vite** | fast dev server, small production bundle |
| Server | **Node 20+ with `ws`** | simple, authoritative, the same sim code as the client. Transport is behind an interface; a UDP-like transport (WebRTC via geckos.io, or WebTransport) is a Phase 4 option if head-of-line blocking hurts |
| Wire format | **msgpackr** behind one `protocol.ts` codec | compact and fast; can be swapped later in one place |
| Physics | **custom AABB + capsule** collision against static map boxes | an FPS needs only this; a physics engine is overkill |
| Audio | **WebAudio**, HRTF `PannerNode`, synthesized sounds | positional audio is a core mechanic |
| Tests | **Vitest** for sim and protocol | the sim must stay deterministic and correct |
| Hosting | client: static (CrazyGames upload; GitHub Pages for dev previews). Server: Fly.io or Render (WebSocket) | cheap, simple |

## Monorepo layout
```
/package.json            npm workspaces
/packages/shared/        PURE game logic, no DOM, no Node APIs
  src/constants.ts       tuning numbers (weapons, speeds, timers): balance lives here
  src/math/              vec3, aabb, ray, rng (seeded)
  src/map/               map data (boxes, zones, spawns, sites, nav graph) + loader
  src/sim/               World, entities, movement, weapons, damage, echoes, objectives, events
  src/sim/bots/          nav graph (nav.ts) + bot brain (brain.ts) -> produces PlayerInput like a human
  src/net/protocol.ts    message types + encode/decode
/packages/client/        Vite + Three.js
  src/render/            scene, map mesh builder, player models, viewmodel, fx
  src/audio/             synth sounds, echo variants, spatial mixer
  src/input/             pointer lock, keybinds
  src/net/               transport: LocalTransport (Worker) | SocketTransport (WS)
  src/ui/                HUD, menus (plain DOM + CSS, no framework)
  src/sim.worker.ts      runs shared World for offline/practice mode
/packages/server/        Node authoritative server
  src/room.ts            one World per room, tick loop, bot backfill
  src/matchmaker.ts      quick play, private rooms
```

## The one important idea
**There is exactly one authoritative simulation (`shared/src/sim/World`).**
- **Practice / offline:** World runs in a **Web Worker** in the browser. The client talks to it through `LocalTransport`.
- **Online:** World runs in a **Node room**. The client talks to it through `SocketTransport`.
- The client code above the transport layer is identical in both modes. Phase 1 is therefore the real foundation for Phase 2, not a throwaway prototype.

## Simulation
- Fixed tick **30 Hz** (server and worker). The client renders at display rate and interpolates other entities **100 ms in the past**.
- **Client-side prediction** of the local player's movement uses the same `movement.ts` step function, with server reconciliation by input sequence number.
- **Shooting:** the client plays shot effects instantly. The server validates and resolves the hit with **lag compensation**: it rewinds hitboxes (head sphere + body capsule) to the client's view time, capped at 200 ms. Damage is always decided by the server.
- **Inputs, not positions:** the client sends `{seq, dt, moveX, moveZ, yaw, pitch, buttons}`. The server never trusts positions from the client.
- RNG: one seeded RNG per World, so matches can be replayed for debugging.

## Echo system implementation
- `SoundEvent {id, kind, pos, t, ownerId, loudness, isEcho}` is emitted by the sim.
- Each noisy event is added to `World.residuals` with `replayAt = t + rand(5..8)s` (the condition can modify this). When the time is reached, the sim emits the same event with `isEcho=true`.
- **Phantom:** each player keeps a ring buffer of the last 6 s of `{pos, yaw, pitch, crouch, firedThisTick}` (180 samples at 30 Hz). Activating spawns a `Phantom` entity that plays the buffer back. Bullets ray-test it separately and return `phantomHit` (ripple FX), never damage.
- **B4b as built:** `sim/abilities.ts` (RingBuffer of `PoseSample {pose, sounds made that tick}`, charges). A phantom re-emits the recorded sounds with the owner's id (so they're indistinguishable on the wire) and fake map-only tracers. `resolveShot` ray-tests phantom hitboxes up to the real hit distance and emits `ripple`. Scan emits `scan` + `scanMark {owner, kind, id}`.
- **B7 notes:** (1) DONE B7a: `scan`/`scanMark` only to their `owner`; (2) DONE B7b: enemy clients get phantoms and players as ONE anonymous `bodies` list; (3) DONE B7a: ability charges, health, gun and input ack only in the owner's `PlayerSnap.own`.
- **Bots perceive only SoundEvents and line of sight,** never the true positions of unseen players. Echo deception therefore works on bots too.
- **Bots as built (B5a):** `World.step` hands each brain a `BotView`: bodies (players + phantoms, indistinguishable), the sounds since last tick (`World.audible`: real, echoes, phantom replays) and squad lookup. Sight is checked every 3rd tick (120° cone, 42 m, ray to the chest). Hearing uses the tier radii above; an echo is seen through with probability `BOT_LEVELS[level].discern`. A hit sets `alert*` on the victim's brain (like a player's damage arc). Retreat picks the nearest node by BFS that the threat can't see (≤80 rays). 8 bots: 0.11–0.17 ms per tick.
- **Nav graph (B5a):** one node per walkable surface per 1 m column (stair heights settle the way movement would), an edge to each of the 8 neighbouring columns when the walk works: flat = sampled body sweep + ground check, height change = `stepMovement` itself; then only the strongly connected part with the first spawn is kept (crate tops you can't climb drop out). Built on first use per map and cached (~100 ms on BLACKSITE, 4,504 nodes, ~30k edges). A grid, not a navmesh: more nodes, but it is checked by the real movement code and needs no offline tool; string pulling hides the zig-zag. Revisit (navmesh or precomputed JSON) if a bigger map takes > 300 ms.
- **Bots B5b:** nodes carry `coverLow`/`coverHigh` bitmasks (8 directions, rays at 0.9 m and 1.7 m within 1.2 m; 306 half-cover nodes on BLACKSITE). `findCover` looks ≤ 8 steps away for a node whose low cover faces the enemy and high side is open, then confirms with 2 rays (crouched hidden, standing can shoot). The retreat search checks every node in path order (≤ 400 rays, once per retreat, ~2 ms) because the nearest hidden spots are often inside doorways with no cover bits. `nearestNode(…, grid)` returns a node the bot can walk straight to (a map-wide 0.3 m sample test proves it). Bots press Q/F through normal inputs; scan marks reach them via `BotView.marks` (owner only). Personality lives in `SimPlayer.style` and `PlayerSnap.style`. 8 bots: 0.12–0.19 ms per tick on average, 3–5 ms worst tick (first run ~17 ms: JIT warm-up).
- **Audio tells:** every synth voice plays through a route: direct (own sounds), or a `PannerNode` (others), muffled by a lowpass when a ray from the ears to the source hits the map, and for echoes through a 9 ms comb (feedback 0.55) + 1.5 % detune + a 0.18 s bandpassed pre-swell, at 70 % volume. Built live per sound (cheap at our counts), not cached buffers.
- **HRTF budget:** HRTF for up to 12 voices at once, equal-power beyond; 32 world voices max, and footsteps may only use 60 % of them so gunshots are never dropped for steps. F3/`__echo.audio()` counts heard, culled (out of range), capped, occluded.
- Footsteps and landings use one shared detector (`sim/sound.ts`): the client plays its own instantly, the authority emits the same ones for everyone else. Measured with 8 bots fighting: 0.06 ms per tick, at most 158 queued residuals.
- **B8 anti-cheat note:** the offline worker sends every sound to the client. Online, the server must drop sounds beyond hearing radius per client (otherwise a hacked client hears the whole map).

- **Match B6a:** `Match` (sim/match.ts) is pure sim, seeded: `hash01(seed, roll, 91)` picks core sites and terminals, so a seed replays a match. The World implements `MatchHost` (emit events, make the hum) and calls `match.step` after the player loop; pickup reads `abil.prevButtons & BTN_INTERACT` (E is held, not latched, on the client). `MoveState.carrying` is part of the predicted state (85 % speed, no sprint). The hum is a residual-only SoundEvent (kind `hum`, radius 22: see the tiers below). Snapshots carry `MatchSnap` and `PlayerSnap.pickupT`; B7 must send an enemy carrier's core position only when the carrier is visible. Dev hooks in the offline worker only: `teleport`, `shield`, `endMatch`. 8 bots in a match: 0.08–0.10 ms per tick on average, 2–5 ms worst.

- **Map events B6b:** `Match.event` (kind, phase pending/warn/active/done, doors) steps right after the clock; kind from `hash01(seed, 0, 93)`, doors from `hash01(seed, i, 94)`, never the `rolls` stream. Doors are `map.doors` (12 boxes) appended to the World's BoxGrid and switched with `BoxGrid.setActive`; `World.solids` (map boxes + sealed doors) is what bullets and bot sight trace; `World.setDoors` also cuts nav edges (`navBlocked`, key `from*n+to`, grown by the player radius), bumps `navEpoch` so brains re-plan, and pushes players out of doorways. The client mirrors it from `MatchSnap.event` (same grid order, so prediction agrees). Power: one camera SpotLight created at intensity 0 at load (turning it on later would recompile every shader); others get cone meshes. Alarm pings are `alarmPing` SimEvents and `BotView.pings`. Dev cmd `event` (worker only).

- **Score and awards B6c:** `MatchStats` adds `shots`/`hits` (World.resolveShot: one per trigger pull, hit = damaged an enemy player) and `ghosts` (`Match.ghost(owner, phantom, enemy)`, a Set of pairs: from a ripple by an enemy, or a bot whose `target` is an enemy phantom after it thinks). `sim/awards.ts` (`playerScore`, `matchAwards`) is pure and shared, so the server (B7) and every client agree; the client builds `ScoreRow`s from `PlayerSnap` kills/deaths + `MatchSnap.stats`. Tab is an `Input` binding (bound keys call preventDefault, so focus never moves).

- **Online B7a:** `packages/server/src/server.ts` (`startServer`: HTTP `/health` + `ws` on the same port, 64 KB max frame, 10 s ping heartbeat), `room.ts` (one `Room`: World, members, a 4 ms accumulator clock stepping 30 Hz, one `snapshotFor` per human per tick, skip a client with > 512 KB buffered). Both hosts build snapshots with `shared/net/view.ts` and fill bots with `shared/sim/roster.ts`, so offline and online can't drift. Everything from a client goes through `decodeClient` (null on garbage) and `sanitizeInput`; `World.queueInput` keeps ≤ 30 queued (plus the old 4-per-tick cap). Names go through `cleanName` (no "[BOT]" in a human name). Run it locally: `ECHO_DEV=1 npm run dev:server` (port 8787), then open the client with `?server=ws://localhost:8787&name=You`; `npm run smoke:online` runs two browsers against it.

- **Online B7b (what a client may know):** `snapshotFor(world, viewer, events, view)` takes a `ViewState` per viewer (server: per member, new each match; worker: per match). Your squad (you, your teammate, your squad's phantoms) comes with ids and positions. Enemies come as `bodies`: `{k, squad, alive, x, y, z, yaw, pitch, crouched, carrying}` for real enemies AND enemy phantoms alike, `k` random (≥ `BODY_KEY_BASE` = 2^20), sorted by `k`, the owner re-keyed when their phantom appears. `eventFor` rewrites events per viewer: enemy ids in sound/shot/hit/ripple/alarmPing become -1 (kill, spawn and core events keep them: the killfeed shows them anyway), a scan mark on an enemy phantom carries its body key. A core carried by an enemy has x/y/z = 0 (GDD: never mark an enemy carrier). **Rule for new events: no enemy id that a phantom could also produce.** The client flashes the body nearest a hit and points the death cam at the body nearest the killing shot's origin. Known limit: positions of everyone are still sent, so a hacked client can track bodies by motion; server-side visibility culling (Riot's "fog of war") would fix that and is an idea for after B8.
- **Wire budget B7b:** server → client uses a `ServerEncoder`/`ServerDecoder` pair per connection (msgpackr `sequential`: a record structure goes over once). The decoder must see every message in order: Room skips a slow client BEFORE encoding, and the B7c lag simulator must keep order. Bodies are quantized (cm, 1/10000 rad integers; read with `bodyPose`). Names (`roster`) and `match.stats` go out only when they change (the client keeps the last ones). Your own `move` stays exact floats (prediction replays from it). Measured: 537 bytes average, 1,002 max, first message 1,542 (`net.test.ts` enforces < 600 average).
- **Netcode feel B7c:** others are drawn at `SnapClock.renderTick(now, delay)`: 100 ms online or with the lag simulator, 50 ms offline (`INTERP`). The clock keeps the largest `tick·33.3 − arrival` offset (the least-delayed packet), leaks 0.02 ms/ms, slews up at most 0.05 ms/ms and snaps past 150 ms; reset it on `welcome` (ticks restart). `OperativeView` keeps an `InterpBuffer` per body (ids for your squad, keys for enemies), draws nothing before a body's first tick, removes it only when the render time reaches the tick it left (a phantom re-key swaps in one frame), switches alive/crouch at their tick, and holds when the buffer runs dry (`framesHeld`; F3 shows held %). No extrapolation. Hit flashes and sounds are not delayed (they come with the newest snapshot). **Lag simulator:** `?lag=<round trip ms>&jitter=<± ms each way>&loss=<%>` goes to the authority in `join.lag` (`cleanLag` clamps it); the worker always applies it, the server only with `ECHO_DEV=1`, as two `LagQueue`s per player (inbound messages, outbound encoded bytes), drained by the 4 ms pump in order (`DelayLine` never reorders: a "lost" message is resent 200 ms later and holds up the rest, like TCP). Not on the client: a client-side version waited on the busy main thread twice and doubled the jitter. **Ping:** `{t:"ping", t0}` once a second, answered with `{t:"pong", t0}` through the same stream; smoothed 30 %, shown as "PING n ms" online or simulated. `npm run smoke:lag` runs the online smoke under 150 ms ±30 ms 1 % loss.

## Netcode budget
- Snapshot of 8 players + projectiles + phantoms: aim for **under 600 bytes**, about 18 KB/s per client at 30 Hz. Send only what's needed: quantize positions to cm and angles to 16 bits. *B7b: met, 537 bytes average (see "Wire budget B7b").*
- SoundEvents are reliable messages attached to the snapshot.
- Interest management: none needed at 8 players on a 70 m map.

## Rendering budget (must run on a 5-year-old laptop iGPU)
- Target **60 fps at 1080p on integrated graphics**, and under **150 draw calls**: merge static map geometry per material.
- No real-time shadows by default (baked vertex AO plus a few dynamic point lights, max 4 active). "High" quality turns on 1 shadowed light.
- Initial download target: **under 5 MB** for the MVP (no textures needed; procedural or canvas textures only).
- Memory target: under 300 MB.

## Sound loudness tiers (hearing radius in metres)
| Event | Real | Echo |
|---|---|---|
| Gunshot (unsuppressed) | 60 | 45 |
| Explosion / gadget | 45 | 35 |
| Door / glass | 25 | 18 |
| Running step (metal floor ×1.5) | 18 | 13 |
| Landing | 15 | 11 |
| Reload | 8 | 6 |
| Core hum | 22 | 22 (it *is* an echo) |
Walking and crouching make no residual and a 4 m real sound.

## Coding conventions
- `shared` must never import DOM or Node modules. It is pure and testable.
- All tuning numbers go in `constants.ts`. No magic numbers in logic.
- Each new sim feature needs a Vitest test of its core rule.
- Don't add new dependencies without a reason written in this file.
- Commands: `npm run dev` (client + worker, http://localhost:5173), `npm run dev:server`, `npm run smoke:online` / `npm run smoke:lag` (need the preview running), `npm test`, `npm run build`, `npm run typecheck`, `npm run smoke` (needs `npx vite preview --port 4173` running in packages/client; part 1 uses `?mode=range`, part 2 the skirmish with `?bots=hard`: 7 `[BOT]`s that move, die → spectate → respawn, a bot kill in the killfeed).
- Offline modes: default **skirmish** (you + a `[BOT]` teammate vs 3 `[BOT]` duos), or `?mode=range` (B2 practice dummies). `window.__echo.devDie()` kills the local player (offline worker only; test hook).
- Map geometry is axis-aligned boxes only, so there are no ramps: vertical movement uses stairs (0.3 m steps, auto step-up 0.45 m).

## CrazyGames (verify current docs at Phase 5, because requirements change)
- Limits found 2026-12-19: initial download **≤ 50 MB**, total **≤ 250 MB**, **≤ 1,500 files**, and 20 MB on mobile without the SDK. Our target is under 5 MB, so we're far inside them.
- Multiplayer: Basic Launch makes invite links and instant multiplayer optional. **Full Launch requires them** to be listed on the Multiplayer page. Games that need a large audience can go straight to Full Launch. Plan for Full Launch (instant join from the CrazyGames UI plus invite links).
- Chat must be moderated and profanity-filtered, and must respect the SDK's disableChat setting. So: **no text chat in MVP**, only quick-comm pings.
- Integrate SDK v3 behind `client/src/platform/crazygames.ts`, with a no-op fallback for other hosts.
- Use: `loadingStart/Stop`, `gameplayStart/Stop` (match start/end and pause), midgame ads **only between matches**, the data module for progression, invite links for private rooms, and the user module for display names (optional).
- Respect: no external links, mute on ad, handle `visibilitychange`, fullscreen through the SDK/platform, and pointer lock re-acquire after ads.

## Sources (checked 2026-12-19)
- Bot cover and personality (B5b): cover annotated on waypoints offline, with runtime rays to confirm: [Paull & Darken, NPS](https://faculty.nps.edu/cjdarken/pubs/Paull_GAME6.pdf), [Close Quarters dev blog](https://code3d.gamedev.net/blogs/entry/2267533-close-quarters-development-realistic-combat-ai-part-i), [CryEngine Tactical Point System](https://www.cryengine.com/docs/static/engines/cryengine-5/categories/23756813/pages/23306474). Personality as data that biases the same decisions: [Game Developer: personality parameters](https://gamedeveloper.com/design/personality-parameters-flexibly-and-extensibly-providing-a-variety-of-ai-opponents-behaviors), [Programming Game AI by Example](https://www.oreilly.com/library/view/programming-game-ai/9781556220784/chapter-172.html).
- Bot navigation (B5a): navmeshes need fewer nodes and avoid zig-zag paths, waypoint/grid graphs are simpler and fine with path smoothing: [Georgia Tech game AI lecture](https://faculty.cc.gatech.edu/~surban6/2019fa-gameAI/lectures/2019_08_28_searchMovement_continued2-presented%20in%20class.pdf), [GameDev.net: navigation meshes and pathfinding](https://www.gamedev.net/articles/programming/artificial-intelligence/navigation-meshes-and-pathfinding-r4880/). Waypoints can be generated automatically and gaps filled by search: [arXiv 2503.20078](https://arxiv.org/pdf/2503.20078). FPS bots leave the path and steer directly once an enemy is visible: [Xonotic bot discussion](https://forums.xonotic.org/printthread.php?tid=4780).
- CrazyGames requirements: [technical](https://docs.crazygames.com/requirements/technical/), [multiplayer](https://docs.crazygames.com/requirements/multiplayer/), [HTML5 SDK v3](https://docs.crazygames.com/sdk/html5-v3/intro)
- WebAudio 3D cost (B4a): HRTF is the expensive mode (convolution), rule of thumb ~10x equal-power; cap polyphony and use equal-power for low-priority voices: [HdM Stuttgart, Web Audio performance tips](https://blog.mi.hdm-stuttgart.de/index.php/2021/02/24/web-audio-api-tips-for-performance/), [MDN spatialization basics](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Web_audio_spatialization_basics), [abratabia audio performance](https://www.abratabia.com/web-game-audio/audio-performance.php) (unbenchmarked figures).
- Spawn protection (B3): plugin defaults cluster at 3–5 s and commonly end early when the player fires, e.g. [SourceMod spawn-protection](https://github.com/gamemann/spawn-protection) (`sm_sp_on_fire`); ours is shorter (2 s) because respawns are fast and TTK is low.
- Authoritative-server Three.js FPS references: [open-browser-fps](https://github.com/whitwhoa/open-browser-fps), [Notblox](https://github.com/iErcann/Notblox), [MavonEngine](https://mavonengine.github.io/). They confirm the pattern: server authority, client prediction and reconciliation, 100 ms interpolation, server-side hitboxes.
- BLACKSITE bot roles (B6a): CTF team AI assigns per-bot roles from the flag state (carrier goes home, others escort, attack or defend) and re-evaluates them often: [ioRTCW `ai_team.c`](https://sources.debian.org/src/iortcw/1.51.c%2Bdfsg1-8/SP/code/game/ai_team.c), [Unreal CTFSquadAI](https://beyondunrealwiki.github.io/pages/ctfsquadai.html), [AirMash CTF bots](https://github.com/wight-airmash/ab-server/blob/master/docs/ctf-bots.md), [UT3 CTF strategy](https://strategywiki.org/wiki/Unreal_Tournament_3/Capture_the_Flag).
- Map events (B6b): lights-out and timed map events in shooters, as a pattern: [Ready or Not, cutting the power](https://devtrackers.gg/ready-or-not/p/b912669b-cutting-the-power-supply), [Arc Raiders night-event discussion](https://www.gfinityesports.com/article/arc-raiders-stella-montis-is-missing-a-true-night-event), [The Culling map events](https://theculling.gamepedia.com/Map_Events), [CoD kill-block map events](https://www.shacknews.com/article/149334/call-of-duty-modern-warfare-4-multiplayer-kill-block-map-details). Many real spotlights are costly in three.js (each one adds shader work per light); fake cones for others: [three.js forum, stage lights](https://discourse.threejs.org/t/is-the-spotlight-the-right-tool-for-simulating-multiple-stage-lights/44360), [three.js forum, many lights](https://discourse.threejs.org/t/performance-when-handling-large-number-of-lights-in-a-city-game/11802). Doors on a nav graph: carve or flag the blocked area and re-plan: [Unity NavMesh obstacles](https://docs.unity3d.com/Packages/com.unity.ai.navigation@2.0/manual/AboutObstacles.html), [Recast group on doors](https://groups.google.com/g/recastnavigation/c/OqJRHFoiVX8), [Autodesk Navigation obstacles](https://help.autodesk.com/cloudhelp/ENU/Navigation-SDK-Help/nav-help/using_obstacles_and_tagvolumes.html).
- Score and awards (B6c): shooters pick the MVP from one weighted score mixing combat and objective stats and don't publish the weights: [Valorant performance score](https://support.riotgames.com/valorant/gameplay/performance-score), [Marvel Rivals community MVP model](https://everycalculators.com/how-is-mvp-calculated-marvel-rivals.html). Hold-Tab boards are sorted by score ([Counter-Strike scoreboard](https://counterstrike.fandom.com/wiki/File:Panorama_Scoreboard_ArmsRace.png)); Squad hides K/D in-match against kill confirmation ([Squad wiki, Score](https://squad.fandom.com/wiki/Score)), which doesn't apply here because the killfeed shows every death.
- Online B7b: a server should withhold what a client mustn't know rather than trust it to hide it ([Riot: VALORANT fog of war](https://technology.riotgames.com/node/108)); msgpackr's `sequential` flag encodes a structure once and references it later, "with expectation that decoder will read the encoded structures in the same order" ([msgpackr README](https://raw.githubusercontent.com/kriszyp/msgpackr/HEAD/README.md)); tested past its 32-structure default (it recycles slots, still exact). For B7c (built): Source's default interpolation is 100 ms so one lost snapshot can be bridged ([Valve: Source Multiplayer Networking](https://developer.valvesoftware.com/wiki/Source_Multiplayer_Networking), [Valve: Interpolation](https://developer.valvesoftware.com/wiki/Interpolation)); entity interpolation shows others slightly in the past using only real server data ([Gambetta, part III](https://gabrielgambetta.com/entity-interpolation.html)).
- Netcode feel B7c: a client holds snapshots in an interpolation buffer and can skip a lost one; extrapolation works badly for unpredictable motion ([Fiedler: Snapshot Interpolation](https://gafferongames.com/post/snapshot_interpolation)); the buffer should survive two lost packets in a row (100 ms at 30 Hz = 3 snapshots). Unity's network simulator also adds delay, ± jitter and loss %, and applies only in the editor and development builds ([Unity network simulator](https://docs.unity3d.com/Packages/com.unity.multiplayer.tools@2.2/manual/network-simulator.html), [SimulatorParameters](https://docs.unity3d.com/Packages/com.unity.netcode.gameobjects@1.7/api/Unity.Netcode.Transports.UTP.UnityTransport.SimulatorParameters.html)): ours is dev-only on the server for the same reason.
- Online B7a: msgpackr record structures are on by default and stream/shared-structure state is optional: [msgpackr README](https://raw.githubusercontent.com/kriszyp/msgpackr/HEAD/README.md). Server heartbeat: ping on an interval, terminate a client that didn't pong (browsers answer pings automatically): [ws README](https://chromium.googlesource.com/devtools/devtools-frontend/+/ab05f953ced8a3c4adaeb7287c776618b67f032e/node_modules/ws/README.md), [websocket.org heartbeat guide](https://websocket.org/guides/heartbeat/).
