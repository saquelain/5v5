# Lessons & Working Rules

Every session reads this file. Format: **the rule first**, then *why*, which is the incident that taught it.
Add a rule the moment something bites you, in the same session.

## A. Carried over from the MJ Digital CRM project
Source: `MJ-Digital-Services/mj-digital-docs` (CLAUDE.md, TESTING.md, KNOWN_ISSUES.md, REDESIGN.md), read 2026-12-19. Only the rules that apply to a game are kept here; CRM-specific ones are left out.

### Working with the user
1. **Say the git steps before running them, and wait for a yes.** Name each command and the branch it acts on. "Build it" is not a yes for git.
   *Why:* in MJ, branches were created and pushes run before the go-ahead several times, and each time it had to be owned afterward.
   *This project:* see §C for the agreed rule.
2. **Discuss before building when a request grows or drifts.** Recommend an option, then ask **one question at a time** with the recommended option first. State the small defaults you're applying instead of asking about each one.
   *Why:* "add search to the board" turned into a real design discussion. Building first would have meant rebuilding.
3. **Don't expand scope silently, and don't silently ignore an idea either.** If a natural extension shows up mid-batch, mention it in one line and add it to ROADMAP.md as its own batch.
4. **Flag anything that looks wrong or stale, even outside the task.** That includes docs that contradict the code, a nearby bug, or a design gap. Verify it, report it in one line, and let the user decide. Don't fix it silently.
5. **Own slips immediately and specifically**, then write the lesson here.
6. **End every build turn the same way:** what changed (short, grouped); how it was verified (with numbers); new findings; a short **playtest list** (what to try, and which keys); the git steps; then the next batch with a one-line "why".
7. **Answer "what is X / why" first.** Don't jump to building when the user asks a question.

### Deciding
8. **Run a real web search before any decision that would go in a design doc**, and cite it. Don't reason from memory and call it "considering alternatives."
   *Why:* MJ first recommended Socket.io + Redis from memory. A search then found Server-Sent Events, which was simpler and a better fit.
   *Applied here:* stack choices were checked on 2026-12-19 (see TECH.md "Sources").
9. **Design the whole layer before building it** when the rules aren't settled. Ask in rounds: independent facts first, then the questions that depend on them.
   *Why:* MJ's roles and ticket-flow redesign parked a half-built feature, because earlier layers had been built on rules that later changed.
   *Here:* GDD.md locks the core. The Phase 1 playtest gate comes before any multiplayer work.
10. **Challenge already-built things too.** Periodically ask whether there's now a better way, and flag it. Don't rewrite unprompted.

### Verifying
11. **A passing type-check is not verification.** Run the real thing, scoped to the change: build, the existing tests, and the game actually running.
12. **A probe must use the same code path as the game.** Test the real `shared/sim` functions, never a re-implementation in the test.
    *Why:* an MJ probe bypassed the ORM, "found" a 5h30m time bug that didn't exist, and nearly triggered a wrong data fix.
13. **A hand-built payload only proves your code agrees with your own guess of the format.** Check every field against the provider's real docs, or a real sample, before calling an integration done.
    *Why:* MJ's email-bounce handler was "verified" with a made-up payload. Every real bounce was ignored for months.
    *Here:* this applies to the CrazyGames SDK events and the QA tool (Phase 5).
14. **Test selectively, where being wrong hurts.** Here that means damage and headshots, hit registration and lag compensation, echo timing, phantom playback, scoring and extraction rules, and the protocol encode/decode. Skip trivial UI and glue code.
15. **Mutation-check key rules:** break the rule on purpose, see the right test fail, restore it, and see green.
16. **Visual checks cost tokens.** Use headless Playwright screenshots (deviceScaleFactor 1) only when the look itself is the question. For game feel, give the user a playtest list instead of guessing.
17. **When a bug looks like "just bad data/tuning", check whether the design produces it** before tweaking a number.

### Docs
18. **Update the docs in the same session as the code**: ROADMAP.md progress, and GDD.md/TECH.md if a rule changed. Look for duplicate or stale mentions of the same item.
19. **Keep the docs small enough to read cheaply** (this one is our own conclusion from reading MJ's docs). MJ's CLAUDE.md reached 1,227 lines, and its DECISIONS.md and CHANGELOG.md went past 6,000 lines each, so every new session paid to read them.
    *Rule:* CLAUDE.md stays under 60 lines, and LESSONS.md under 150. When ROADMAP.md's log grows past about 80 lines, move older entries to `docs/archive/`.

### Shell & tooling
20. **Don't `npx` a tool that isn't in the repo's devDependencies.** It downloads whatever version it finds.
21. **Never run a formatter over whole existing files.** It hides the real diff. Format only new files, or set up the formatter in B1 before any code exists.
22. **Never invent real-looking credentials** in examples. Use obvious placeholders like `YOUR_SERVER_URL`.
23. **Check the current branch (`git status -sb`) before committing.** A local `main` goes stale after merges on GitHub.
24. **Don't use generic workflow skills or subagents that auto-commit.** The process in this file wins.

## B. Rules for this project (from the start)
1. **One simulation, two hosts.** Offline (Web Worker) and online (Node) run the same `shared/sim`. Rewriting gameplay for the server later is the #1 browser-FPS trap.
2. **Small batches, clean stops.** Never leave the branch broken. If time or tokens run short, stop at the last working state and log what's left.
3. **Playtest gates beat feature lists.** Don't start the next phase until the user has played the current one.
4. **Tuning numbers live in one place:** `shared/src/constants.ts`.
5. **Measure performance from B1:** the F3 overlay shows FPS, draw calls and ping.
6. **No text chat until there's a profanity filter and moderation** (a CrazyGames rule). Quick-comm pings are fine.

7. **A tuning number's comment is a claim, so prove it with a test.** The formula said a 6.6 m/s jump reaches 1.09 m, but the 30 Hz integration only reached 0.98 m, so the player couldn't get onto 1.0 m cover. The B1 jump test caught it.
8. **Headless screenshots need `--use-gl=angle --use-angle=swiftshader`, and their FPS means nothing.** They render in software (about 16 fps). Measure real FPS on the user's machine with F3.
9. **Map changes need a route test.** The movement tests walk scripted routes through every door and stair (`packages/shared/test/movement.test.ts`). Add a route whenever geometry changes; it caught a blocked stair entrance in B1.

10. **Latch inputs shorter than one tick.** A click or key tap can start and end inside one 33 ms tick and vanish. Fire, reload, jump and swap are latched until the next input is built. *Why (B2):* a quick R tap never reloaded.
11. **Code that runs every frame must stay stable at low FPS.** Springs and physics in render code are substepped. *Why (B2):* the recoil spring blew up at about 10 fps and the gun model disappeared. A low-end PC can hit that too.
12. **Ignore impossible mouse jumps.** Drop single events over 400 px after pointer lock. *Why (B2):* the headless browser (and some real browsers) report one bogus jump, which snapped the aim straight up.
13. **Scripted text edits must fail loudly.** A Python `str.replace` whose anchor isn't found changes nothing and says nothing. Assert that the anchor exists. *Why (B2):* one edit silently didn't apply and cost a debugging round.

14. **The user supplies 3D models; Claude doesn't make final ones** (the user, 2026-12-19: code-built models "will look not good"). Ask for a model via docs/ASSETS.md when a batch needs one, and keep placeholders until it arrives.

15. **The sim is deterministic, so timing races in browser tests repeat exactly.** A check that "the teammate is alive" passed, then the teammate died 0.7 s later in every run, because the bots replay the same fight. Run timing-sensitive checks at a quiet, known moment (start of the match), not after waiting for an event. *Why (B3):* the spectate check failed 3 runs in a row.
16. **Same-typed positional arguments get swapped.** `addKill(killer, weapon, victim)` was called as `(killer, victim, weapon)` and the killfeed showed the wrong columns; the compiler couldn't see it. Use a named-object parameter when a function takes 3+ strings or numbers. *Why (B3).*
17. **Set up a delayed effect completely before it can first fire.** The echo check walked and *then* turned around, but the echo (5–8 s) could replay before the turn, so its marker landed "behind" and looked like a bug. Do all movement before the earliest trigger time, then assert the exact value (the strafe test now asserts −90°). *Why (B4a).*
18. **Count drops by reason.** One "culled" counter mixed out-of-range sounds with voice-cap drops and hid that the cap was full. Separate counters showed it at once. *Why (B4a).*

19. **A surviving mutation can mean dead code, not a missing test.** Removing the history clear on death broke no test because respawn clears it again. Delete the redundant line, then mutate the one that matters. *Why (B4b).*
20. **Ignored inputs must still update edge state.** Dead players' inputs were dropped without updating "previous buttons", so Q held while dead fired a phantom on respawn. *Why (B4b):* caught by the death test.
21. **A "never" sentinel must not take part in time arithmetic.** `alertAt = -1` meant "never hurt", but `alertAt === tick - 1` is true at tick 0, so every bot thought it had been shot at the origin on its first tick. Guard the sentinel first (`alertAt >= 0 && …`). *Why (B5a):* caught by the echo test, which runs a fresh brain at tick 0.
22. **Make a test fail on the fallback, not just the happy path.** The retreat test still passed when the cover search ignored line of sight, because the fallback ("run far away") also ended hidden. Asserting how fast (< 3 s, 1.9 s measured vs 3.5 s) and that the hold spot itself is hidden made it catch the mutation. *Why (B5a).*
23. **Check a shortcut against brute force over the whole map, once.** `nearestNode` looked fine on 9 named spots, but a 0.1 m sweep found 3,558 standing spots where it returned a node behind a wall, and the 80-ray retreat budget only "worked" in B5a by luck (a full search found closer cover). Sweep the map, compare with the exhaustive answer, then keep the sweep as a test. *Why (B5b).*
24. **Test the outcome with everyone in, not each part alone.** A lone bot fetched and extracted 3 cores in 56 s, yet full 8-bot matches scored 0 on some seeds: every pickup attempt was cut short by a fight or a sound across the map. Run seeded full matches and count the result (extractions), then fix the priorities (here: a pickup commit within 6 m, a 15 m hearing limit and an 8 s investigation cap in a match). *Why (B6a).*
25. **When bots can kill the browser test's idle player, give the test a shield, don't add retries.** The smoke test stood still on a core and was shot about half the time on hard. A test-only spawn-protection hook (`devShield`) made it pass 6 runs out of 6. *Why (B6a).*
26. **Check what's drawn, not the flag you set.** `.mk { display: flex }` beat the `hidden` attribute, so "hidden" HUD markers stayed on screen at their last spot since B6a; every check read `el.hidden` and passed. Keep the global `[hidden] { display: none !important }` and assert `getComputedStyle(el).display`. *Why (B6b):* only a screenshot showed stale pings.
27. **In the headless browser, wait for the state, never a fixed sleep.** SwiftShader draws about 10 frames a second and frame `dt` is capped, so a 0.35 s fade took over 1.2 s; and a 1 s warning was missed by a slow poll. Use `waitForFunction` (fast polling, with a timeout) on the exact value. *Why (B6b):* 2 false smoke failures.
28. **Before asserting "nothing happened", assert the cause happened.** "A teammate shooting your phantom doesn't count" passed even when it did count, because the teammate's bullet missed the phantom. Assert the ripple event first, then the count. *Why (B6c):* a mutation survived.
29. **Logic that tests drive must take time as an input, not read the clock.** The room read `performance.now()` when a match started while its tests passed their own clock to `pump(now)`, so no tick ever ran. Start the clock at the first `pump` in the caller's time base. *Why (B7a):* 4 room tests failed at once.
30. **A secret leaks through every channel that carries it, not just the obvious field.** Hiding "which body is the phantom" needed more than one anonymous list: the phantom's replayed sounds and fake tracers carried its owner's id, ripples carried the phantom id, and a carried core's position pointed at the real carrier. List every field and event a viewer gets, then run a long seeded match and assert none of them names an enemy. *Why (B7b):* found by reading every `SimEvent`, not by the first test.
31. **A stateful codec makes "skip this message" a protocol rule.** With a per-connection stream codec (structures sent once), encoding a message you then don't send puts the decoder out of step for good. Decide to skip before encoding, and test that the encoder isn't called. *Why (B7b):* the behaviour tests missed it (mutation survived) until the test watched the encoder.
32. **Simulate the network where the network is, not on the busy thread that receives it.** A lag simulator in the browser's main thread waited on rendering twice (the socket event, then its own timer) and doubled the jitter: 27 % of frames held under constant lag versus 4 % with the same lag applied by the server. Delay messages in the authority (server or worker), then let the client see them like real packets. *Why (B7c).*
33. **A test-driver quirk can hide behind a filter, and resizing the page can uncover it.** Under pointer lock, Playwright reports a bogus mouse jump back to (0, 0) on mousedown; the input drops jumps over 400 px, so at 960×540 nobody noticed. At 480×270 the jump slipped under the filter and Alice aimed away from Bob. Find it in the server log (the inputs' yaw), not by retrying; set the look again after mousedown. *Why (B7c).*
34. **A test step that "sets up" a state must be checked to have produced it, especially after an edit to the setup.** Making the victim respawn in the same step it died meant no tick was ever recorded dead, so "can't hit someone dead on your screen" passed with the check deleted. And when a later guard also blocks the bad result (damage to the dead is ignored), test what only the first guard prevents (the corpse stopping a bullet meant for the player behind it). *Why (B8a):* 2 of 13 mutations survived until both were fixed.
35. **A browser test that aims must aim inside the game's frame.** A test's own `requestAnimationFrame` loop runs after the game's, so its aim reached the next frame's input: at about 10 fps headless that is a body width at running speed, and every lag-compensated shot missed. Use the `onFrame` hook. *Why (B8a).*
36. **Give a long pass condition names, and start each test phase from a known state.** One `a && b && …` chain of 40 checks said only "FAIL"; named checks said `strafeHit` at once, and the cause was the phase before it leaving Bob at 16 hp, so the first hit killed him and he respawned across the map. Reset what a phase depends on (full health) instead of inheriting it, and bound a measured value on both sides when the wrong cause can also pass (a 45 m "walk" was a teleport). *Why (B8b).*
37. **Measure a cost before you write it down, and scale it to the host's CPU share.** A comment claimed "~0.15 ms a room" unmeasured; measured it was 0.2 ms on a full CPU, and Render's free plan has 0.1 CPU, so the planned 20 rooms would have blown the 33 ms tick. Limits that depend on the host go in an env var (`MAX_ROOMS`), with the measurement next to the default. *Why (B8c).*
38. **A quality setting's cheap path must cost what it did before, load included.** B16a's Low first drew the 80k-triangle AO mesh and every page baked it: frame rate looked fine, yet the online smoke failed 2 runs in 4 (pages opening mid-test stole the CPU). Low got its own plain boxes and 128 px textures (the 256 px set alone cost 0.25 s at load), and High builds only when first shown. Compare against the old build (`git stash`, same test, 2 runs), not against a guess.
39. **Slow frames magnify per-frame bugs: run a fade at 2 fps once.** A lights-out fade compared `want > level`, so at full dark it took the fade-back branch every frame: 1.6 % flicker at 60 fps, unseen for 4 batches; 10 % at headless High's 2 fps. Compare with the target state, not the current level.
40. **Shoot the same viewpoints before and after a visual change, and look at both.** All tests passed while High was missing a whole yard wall (its centre touched another box, so the face was judged buried). Only the before/after pair showed it. Judge per piece, not per whole face.
41. **A simulated network must close like the real one: what was sent before a close still arrives.** The room's lag simulator dropped its inbound queue on disconnect, so a shield sent 1 ms before a test drop vanished and bots killed the player; the failure looked like an input-numbering bug after a reconnect. Read the player's state (alive, protected) at the failing moment before suspecting the protocol. *Why (fix after B16a).*
42. **A brief effect must decide "visible" before it counts down, and a test must count it per frame.** The muzzle flash (45 ms) subtracted the frame time first, so below ~22 fps it was never drawn, and no test could see it. Now each frame with a shot must draw the flash (`shotFrames === flashFrames`), checked at headless's 2 fps, where the bug always shows.
43. **A test must own the server it talks to: start the real process, check that it is the one answering, stop it for good.** `spawn("npx", ["tsx", …]).kill()` stopped npx and left the server running. After a day of runs 28 old servers held ports, and a run that drew a busy one ignored the missing "listening" after 10 s and played on an old server: old rooms (`rooms` counted 3), old code (a mutant's 0 hits), CPU taken from the pages. Spawn `node --import tsx`, wait for *this port's* "listening" or stop, count leftover processes after a run. *Why (smoke flakes).*
44. **Keep a hazard off until the step it endangers is done, and judge a sample against its own moment.** Bots released 0.4 s before Bob's shield sometimes killed him (the shield landed on a corpse), and offline the teammate died before the spectate check; `smooth` compared each drawn interval with the walk's median, so a real slow-down drawn faithfully counted as jerky; `strafeHit` tapped at a turn, where lag adds no lead. After loosening a check, replay it on saved runs with the bug injected to show it is as strict. *Why (smoke flakes).*
45. **An element that animates must be built once and updated in place.** The death screen rebuilt its markup on every 0.1 s countdown tick, so any entrance animation would restart ten times a second; health and ammo did the same per change. Build the nodes once, change their text and widths, and replay one-shot animations by class. The UI smoke checks the death title is the same node 0.6 s later.
46. **Search a class name across `src` and `scripts` before giving it to a new element.** B16c named the new ammo bar `.mbar`, already the match score bar: the score bar's CSS moved the ammo bar and the smoke read the wrong element (`matchOk` failed). The offline smoke caught it; the unit tests couldn't.
47. **A new message type must pass the real decoder, and a test must go through it.** B9a's `enter` worked offline and in every room unit test (they call `Room.message` with objects), but the server's `decodeClient` only lets known types through and silently dropped it: online you could never leave the menu. Only the browser smoke over a real socket caught it. Add the type to the decoder with its own decode test, and keep one test on the wire path.
48. **A test that "earlier actions don't count" must do them after the baseline is taken.** B9b's first version did them in the very first update, which *is* the baseline, so a mutant that never reset the baseline between steps still passed. Take the baseline, then act, then move on and check.
49. **A smoke clicks a control or a named point, never an element's centre.** B10a put character cards where the overlay's centre was, and four smokes "clicked anywhere" onto a card. Click the button (`.play`) or a point you know is empty; where the aim after the click matters (the look smoke), keep the old point and say why.
50. **Before you loosen a bot-statistics test, measure it with and without your change on more seeds.** B10a's seed 3 dropped to one extraction; 12 seeds showed the kits raise the total (57 vs 49) and a single-extraction seed exists without them too. Then a floor per match plus a total is honest; a new seed list picked to pass is not.
51. **Each new menu row: measure the panel at 576, 600 and 720 px tall, and keep the overlay scrollable.** B11a's second picker row pushed ENTER off the top of a 480×270 window (a centred flex box overflows both ways); the online smoke caught it. `align-items: safe center` with `overflow-y: auto`, plus a compact layout under 780 px.
52. **A phantom made in a test needs recorded history: tick the owner for 1 s before Q.** With one tick of history the phantom ends before the next check and a scan finds nothing (B11b's Wide Scan test).
53. **HUD state classes must not reuse a global class name.** The event banner's `alert` state also matched the menu's `.alert` rule and moved the banner 16 px down over the feed (B12 found it; it had been there since B6b). Check `grep -n "^\.name"` in style.css before naming a state class.
54. **Run the regression smokes the way they're written: no screenshot argument unless you need the picture.** Some scripts read their first argument as something else and crash; in others, screenshots slow headless runs enough to miss timing windows (B13a: tutorial and loadout failed with shots on, both passed without).
55. **Each block added to a panel: look at it at 1280×720 and check that its main button is still on screen.** The B13b XP chips pushed the results' PLAY AGAIN below the fold; the smoke clicked it fine (Playwright scrolls), only the screenshot showed it. Assert the button's rect is inside the viewport.

## C. Git rule agreed for this repo
- **Agreed 2026-12-19** (the user said "Start B1 now" to the proposed rule): at the end of each batch, Claude lists the git commands in chat, then commits and pushes to its own `claude/…` work branch. Anything touching `main`, a PR merge or a deploy needs an explicit yes every time.
- **Slip owned:** the B0 commit and push (2026-12-19) ran without asking first. Harmless, because it only touched the work branch, but it was against rule A1.
- **The MJ docs repo (`MJ-Digital-Services/mj-digital-docs`) is read-only reference.** Never edit, commit, branch or push there (the user, 2026-12-19: "i don't want you to do anything in the mjdigital docs"). Only read it.
