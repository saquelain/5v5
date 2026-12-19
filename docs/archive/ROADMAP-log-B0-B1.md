# ROADMAP progress log, archived (B0–B1)
(moved out of ROADMAP.md to keep it short: LESSONS §A19)

**B1, 2026-12-19:** npm workspaces (shared/client/server), TS 7 strict, Vite 8, Vitest 5, Three r187. BLACKSITE greybox (186 solid boxes + 9 decor, 9 draw calls, 2.3k tris) with zones, spawns, core sites and terminals as data. Shared `stepMovement` (run/sprint/walk/crouch/jump, AABB collision, step-up/snap-down) runs in a Web Worker as the authority, with client prediction and reconciliation (0.000 m correction measured). F3 overlay. 11 Vitest tests, including scripted walks through every door, both atrium stairs and the deck. Headless smoke test (`npm run smoke`) passes. Build is 139 KB gzipped.
Not done or known: real-GPU FPS not measured (headless is software-rendered), lighting is a first pass, the reactor column is over-bright, and the grate texture is busy. The deck and its exterior stair give Yard Bravo the shortest route up (map fairness to check in B6 playtests).

**B0b, 2026-12-19:** Read the MJ CRM docs and wrote 24 transferable rules into LESSONS.md §A. Web-checked the stack and CrazyGames limits (TECH.md Sources). Added: no text chat in MVP, plan for Full Launch multiplayer. Open: the git rule (LESSONS §C) is waiting on the user.

**B0, 2026-12-19:** Wrote the design and tech docs. Locked: TypeScript + Three.js + Node/ws, one shared sim (Worker offline, Node online), 4×2 Duos, BLACKSITE extraction mode, Echo v1 = residuals + Phantom + Scan Pulse.
