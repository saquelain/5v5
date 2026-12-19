# ECHO PROTOCOL — instructions for any Claude session

Browser tactical FPS for CrazyGames. Work happens in **small batches**: one batch per session, then stop.

## Start of every session (read in this order, only what you need)
1. `docs/ROADMAP.md`: find the first batch that isn't done. That batch is the session's job, and nothing more.
2. `docs/LESSONS.md`: rules learned the hard way. Follow them.
3. `docs/TECH.md`: architecture and conventions. Read it before you write code.
4. `docs/GDD.md`: game design. Read only the sections the batch touches.

Don't read the whole repo. Don't re-litigate decisions marked **LOCKED**. Change one only if the user asks, and log the change in ROADMAP.md.

## End of every session
- The batch's "Done when" checks pass (build passes, type-check passes, the game runs in a browser).
- Tick the batch in `docs/ROADMAP.md` and add 2–5 lines to its Progress Log: what was built, what's not done, known bugs.
- Add any new hard-won rule to `docs/LESSONS.md`.
- List the git commands in chat, then commit and push only to the session's own work branch, following the rule in LESSONS.md §C. Never touch `main`, merge or deploy without an explicit yes.
- End the turn in the fixed format from LESSONS.md A6: changes, verification (with numbers), findings, playtest list, git, next batch.

## Hard rules
- Never claim something works without running it. Never fake multiplayer with local bots presented as humans. Bots are always labelled `[BOT]`.
- Gameplay first. No menu polish before the game loop is fun.
- One simulation codebase (`packages/shared`) runs both offline (Web Worker) and online (Node server). Never fork the gameplay logic.
- No copied names, maps, characters, UI or art from existing games.
- Keep batches small. If a batch is growing, split it in ROADMAP.md and stop at a clean point.
- Run a web search before any real design or tech decision, and cite it. Discuss before building, one question at a time.
- Don't make final 3D models: the user supplies them (docs/ASSETS.md). Boxes in code are placeholders; ask for a model and wait.
- Keep this file under 60 lines (LESSONS.md A19).
