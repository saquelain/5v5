# Lessons & Working Rules

These are rules learned the hard way. Every session reads this file. Add a rule whenever something bites you.

## A. From the MJ Digital CRM project
> **TODO:** The `MJ-Digital-Services/mj-digital-docs` repo hasn't been read yet (Claude had no GitHub access). When access works, read it and put the relevant lessons here as short rules, each with a one-line "why".

## B. Starting rules for this project
1. **Run it before you claim it.** Every batch ends with build + type-check + a real browser run. Say plainly what wasn't verified.
2. **One source of truth per fact.** Design is in GDD.md, architecture in TECH.md, status in ROADMAP.md, tuning numbers in `constants.ts`. Don't duplicate them.
3. **Don't build two versions of the same logic.** Offline and online share one sim. Rewriting gameplay for the server later is the #1 browser-FPS trap.
4. **Small batches, clean stops.** Never leave the main branch broken. If time or tokens run short, stop at the last working state and log what's left.
5. **Playtest gates beat feature lists.** Don't start the next phase until the user has played the current one.
6. **No silent scope creep.** New ideas go into ROADMAP.md as a batch. They don't get slipped into the current one.
7. **Numbers in one place.** Balance changes should be one-line edits in `constants.ts`.
8. **Measure performance early.** Keep an FPS/draw-call/ping overlay (F3) from B1 onward.
