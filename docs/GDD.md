# ECHO PROTOCOL: Game Design Document

> "Every action leaves a trace. Every trace can kill you."

This file **replaces the original ChatGPT brief** as the source of truth. The brief's goals still apply: original, fun first, easy to start, hard to master, browser-first, fair, no pay-to-win. Wherever this file decides something the brief left open, this file wins.

Status tags: **LOCKED** (don't change without the user), **MVP** (Phase 1–2), **LATER** (Phase 3+).

---

## 0. Redesign: TEAM DEATHMATCH (LOCKED, the user, 2026-12-26). This section wins over everything below it
The user: "i want the abilities to be removed, it should be a normal game … first to 50 kills. two teams … only two character will be there", then "build the game from scratch again", keeping the engine (the user's pick: "New game, keep the engine").
- **Mode:** team deathmatch. Two teams; a kill is 1 point for your team; **first team to the target wins**. Quick play: target **50**, **10-minute** limit (most kills then wins; a tie goes to the next kill). A private room's host picks the target: **10, 25 or 50**.
- **Teams:** **1 to 3 players each, uneven allowed** (1v1 … 3v3, 2v3, 1v3). **Bots:** quick play fills to 3v3 with `[BOT]`s (a joining player replaces one); a private room's **host chooses** bots on or off and the team sizes (the user: "Room host chooses").
- **Look:** only the **OPERATIVE**: one team all **blue**, the other all **tan** (the user's pick). No character picker.
- **Removed:** Data Cores, extraction terminals, the Phantom, Scan Pulse, every character ability, the gadget plans (Flash, Door Sensor, EMP, barricade) and the map events. Git history keeps the old design.
- **Kept:** movement and the slide, the five guns (loadout: one primary of four + the Sidewinder), hit zones, both maps (THE BLACKSITE, DEAD CITY; quick play rotates them, B14c), online rooms, quick play and private codes, reconnecting, settings.
- **Defaults stated to the user (change on request):** respawn 3 s near your team's side, 2 s spawn protection; friendly fire off; footsteps and gunshots stay audible; XP from kills and wins stays, character unlocks go, daily challenges are rewritten for kills; training is rewritten (move, shoot, slide, aim).
- Sections 1–4, 6, 7's map events and 9 below describe the **old** design and are superseded; they stay until the rebuild batches (ROADMAP Phase R) rewrite them.
- Sources: first-to-50 with a short limit is a known small-team format ([Black Ops Cold War Face Off](https://www.callofduty.com/ja/blog/2021/01/Black-Ops-Cold-War-Mode-Intel-Face-Off-Playlist)); main-series TDM is 6v6 to 75–100 ([Black Ops 6 TDM guide](https://www.callofduty.com/guides/blackops6/modes/call-of-duty-guides-black-ops-6-multiplayer-mode-team-deathmatch), [GameSpot: MW3 score limit](https://www.gamespot.com/articles/call-of-duty-modern-warfare-3-patch-increases-score-limit-on-tdm-and-makes-major-minimap-change/1100-6519206/)).

## 1. Pillars (LOCKED)
1. **Information is a weapon.** Sound tells you where people are. Phantoms can make it lie. *(2026-12-23, the user: the delayed echo replays were removed.)*
2. **Short, dense, decisive.** Matches last 7 minutes, respawn takes 4–6 s, and there's always something to fight over.
3. **Aim matters, but brains can beat aim.** Low TTK keeps both true: a well-placed ambush beats a better aimer.
4. **Readable.** Enemies are always clearly visible. Every phantom has a learnable tell.

## 2. Match format (LOCKED for MVP)
- **8 players in 4 squads of 2 (Duos).** Up to 8 humans; empty slots are filled with bots tagged `[BOT]`.
- Why: with several squads, third-party fights and short-lived truces happen on their own (the brief's "temporary cooperation"), and there's no 5v5 round structure.
- **7-minute match**, or until a squad reaches **5 points**.
- Respawn: 5 s at your squad's spawn zone, or at your living teammate if they're out of combat for 3 s. While dead, you spectate your teammate.
- **Friendly fire: off** (bullets pass through teammates). It's one constant (`FRIENDLY_FIRE`) if playtests want it on. **Spawn protection: 2 s**, ending early when you fire (B3; TECH.md Sources).

## 3. Primary mode: BLACKSITE (MVP)
- **Data Cores** spawn at 2 of 6 core sites (picked randomly each match). New cores appear 20 s after one is extracted.
- Pick up a core by holding **E for 1.5 s**. The carrier:
  - moves at 85 % speed and can't sprint,
  - **hums every 2 s** (a "core hum", heard 22 m away, live since 2026-12-23), so they can be tracked,
  - drops the core on death. Anyone can pick it up.
- **Extraction terminals:** 1 of 3 terminals is active at a time and rotates every 90 s. A HUD warning appears 15 s before it moves.
- Extracting = standing at the active terminal for **4 s** while carrying a core. The upload can be contested: it pauses while an enemy is within 4 m.
- *B16d (built, the user's call): each terminal is a solid console, 1.8 m wide, 0.93 m tall, 1.23 m deep, that stops movement and bullets. It backs onto the nearest wall within 2.6 m, screen facing the open side; with no wall that close it stands in the middle, facing the map centre along the narrower axis. You extract anywhere in the 2.5 m ring around it; it is cover for the carrier.*
- **Scoring:** extraction = 1 point. Kills score 0 points but give XP. This stops it turning into a deathmatch.
- *B6a (built): the core hums from the moment it's picked up, then every 2 s; a dropped core lies where the carrier last stood on the ground; "within 4 m" for contesting is horizontal, within 2.5 m height. HUD markers show cores on the floor, the active terminal, the announced next one and your carrying teammate, but never an enemy carrier: the hum is how you hunt them. The results table shows kills, deaths, cores taken, extractions and carriers stopped.*
- **Match-end awards** (shown as fun cards): MVP, Sharpshooter (accuracy), **Ghost Story** (most enemies who shot or investigated your phantoms), Courier (cores carried), Closer (extractions), Spoilsport (carriers stopped).
- *B6c (built): a personal **match score** (kill 100, core pickup 100, extraction 300, carrier stopped +100 on the kill, phantom victim 50) sorts the hold-Tab scoreboard and picks the MVP. It never touches the squad score, which stays extractions only. Sharpshooter = hits ÷ trigger pulls, 15 pulls minimum. Ghost Story counts each enemy once per phantom that shot it, or (a bot) locked onto it; a human walking up to a phantom without shooting can't be measured, so it doesn't count. An award with no qualifier says "nobody". The Tab board shows kills and deaths: the killfeed already shows every death, so it leaks nothing.*

## 4. Sound and deception (the signature mechanic)

### 4.1 Sound (MVP, everyone)
- **Removed 2026-12-23 (the user's call):** the residual echoes, where every noisy action replayed once 5–8 s later at the same spot. Every sound now plays **once, live, where it happens**.
- Noisy actions: running footsteps (18 m), gunshots (60 m; the Longline 100 m), landings (15 m), reloads (8 m), and the core hum (22 m). Walking or crouching makes 4 m steps.
- Landings count when you fall faster than 5.5 m/s (every jump, or a drop from about 0.8 m); walking down stairs is silent.
- **What it does:** sound tells you where people *are*, so moving quietly matters. The Phantom (§4.2) is now the one thing that makes sound lie.
- **Accessibility:** the HUD shows a **sound ring** marking loud sounds (gunshots, core hum) in your direction.

### 4.2 Phantom (MVP, active, everyone: key `Q`, 2 charges, 25 s recharge)
- Replays **your last 6 s of movement and gunshots** as a full-visibility phantom body, starting from where you were 6 s ago.
- It looks like a real player at a glance.
- **Tell:** shoot it and bullets pass through with a ripple and no hit marker. You've spent ammo and made noise.
- Phantoms deal no damage and can't carry cores.
- *B4b details:* the phantom re-makes your footsteps and gunshots (tracers included) exactly as the real ones sounded, so sound alone never gives it away. Any bullet through any phantom ripples, your own included. Teammates see a "PHANTOM" name tag on yours; enemies see a normal operative. Holding Q while dead does nothing on respawn, and a phantom never contains anything from before your last death.
- **The skill expression:** plan your last 6 s *before* you press Q. Example: run toward the server room, stop, go the other way, then press Q. The enemy sees "you" run to the server room.

### 4.3 Counter-play
- **Scan Pulse** (MVP gadget, 1 charge, 40 s): for 2 s, shows every phantom within 20 m with a red X tag, and nearby real footsteps with a white outline.
  - *B4b details:* Footstep outlines are only for loud (running) steps of other real players during the 2 s: walking/crouching stays hidden, so stealth still beats scan. Placeholder bots can be fooled by phantoms until they see their own bullet ripple.
- Experienced players learn phantom pathing (phantoms never react).

### 4.4 Later deception mechanics (LATER, add one at a time, playtest each)
- Sound decoy (a remote-triggered recording of your gunshots)
- Per-character variants (§6)
- *Removed 2026-12-23 with the echoes: distortion field, echo trap, overlapping echoes, the Tracer rifle.*

## 5. Weapons
TTK target: **0.35–0.6 s** body shots at optimal range, with headshots ×2 (snipers ×2.5). The client fires instantly with no wait for the server; hits are confirmed by the server with lag compensation.

| Weapon | Slot | Role | MVP? |
|---|---|---|---|
| **K-7 Carbine** (assault rifle) | primary | all-rounder, learnable vertical-then-right recoil. *B16e:* reload 1.6 s with rounds left, 2.1 s from empty | MVP |
| **Wasp** (SMG) | primary | close range, fast fire, sprint-to-fire faster. *B16f:* reload 1.4 s with rounds left, 1.8 s from empty | MVP |
| **Breacher** (shotgun) | primary | 8 pellets, fixed spread pattern (not random). *B16f:* 0.5 s a shell; into an empty gun the first takes 0.8 s (chambered, pump closed) | MVP |
| **Sidewinder** (pistol) | secondary | accurate first shot. *B16f:* reload 1.1 s with rounds left, 1.4 s from empty | MVP |
| **Longline** (sniper) | primary | one shot to the head or body kills at any range, a leg takes two (2026-12-24, the user; was one-shot head, 2-shot body), loud; scope up in 0.2 s (was 0.35). *B11a:* bolt 1.3 s, 5 rounds, 3.4× scope; heard across the map (100 m). *B16f:* reload 2.4 s with rounds left, 3.0 s from empty | B11a |
| ~~Tracer~~ | primary | dropped 2026-12-23: it marked echoes, which were removed | n/a |

- Recoil uses **fixed patterns** plus a small random spread (no heavy random deviation).
- ADS: right mouse. Reload: R. Switch: 1/2/mouse wheel. Melee: V (LATER).
- Feedback: hit marker, a distinct headshot sound, kill confirm, and a damage direction indicator.
- **Loadout (B11a):** one primary of four on the menu or pause screen, plus the Sidewinder; a pick mid-match comes with your next life. Bots keep the carbine for now.

## 6. Characters
MVP has one default operative and no ability, so the core loop can be proven. Then add 3, then 3 more. Each character gets one ability with a cooldown; none can guarantee kills.
*B10a (the user's choice):* everyone has two slots, Q and F. The standard OPERATIVE keeps Phantom and Scan Pulse; each character keeps one of them and puts its signature in the other, so a pick is a trade. Bots play characters by personality. A pick mid-match takes effect at your next life (at once in the first 2 s after a spawn).

| Name | Role | Ability | Phase |
|---|---|---|---|
| **GHOST** | deceiver | Q: Long Phantom, 9 s; Q again while it plays peels it away from your path (it runs straight on, steps and all), once and free. F: Scan Pulse | B10a |
| **SPECTRE** | tracker | F: Wide Scan, 30 m; the phantoms it finds stay marked 5 s (no minimap yet, so the marks are in the world). Q: Phantom | B10a |
| **WRAITH** | infiltrator | F: Silent Run, 5 s of running with no footsteps or landings, 1 charge, 35 s; no Scan. Q: Phantom | B10a |
| **VEX** | brawler | Jams phantoms within 8 m (destroys them) | LATER |
| **BRICK** | anchor | Deployable waist-high barricade, 300 HP | LATER |
| **ZERO** | tinkerer | Rewinds or speeds up nearby phantoms ±3 s | LATER |

Silhouettes must read at 40 m: GHOST wears a long coat and hood, SPECTRE a sensor visor with an antenna, WRAITH a slim build with a scarf, VEX is broad with shoulder plates, BRICK is bulky with a backpack shield, and ZERO has a mechanical arm and a halo ring. Lore and voice lines come in Phase 4.
*B10c (the user's pick):* GHOST (long slate coat, deep hood), SPECTRE (visor band, tall antenna) and WRAITH (slim, long scarf) wear their own packs on both sides; a teammate is told by name tag and squad armband. A phantom wears its owner's look. *B10b:* the OPERATIVE wears the user's operator pack: your squad in the blue outfit (helmet, night vision), every other squad and its phantoms in the tan one (cap, scarf, backpack), each with its squad colour as an armband, so friend and foe read at a glance and three enemy squads still tell apart ([80.lv: TF2 and Overwatch art direction](https://80.lv/articles/comparing-team-fortress-2-and-overwatch-art-direction): consistent team colours; [Medium: character readability](https://medium.com/@xavierck/character-readability-in-team-fortress-2-and-overwatch-68c41d454465): silhouettes first).

## 7. Map: THE BLACKSITE (MVP)
- Compact, about 70 × 70 m, on 2 levels. The longest sightline is 45 m.
- **Zones** (each is a landmark): Security Checkpoint, Laboratory, Server Room, Reactor Chamber (2-level atrium, the map's centre), Medical Bay, Observation Deck (upper level), Maintenance Tunnels (low, loud metal floor; Vent Purge fills them with gas).
- 4 squad spawns at the corners. 6 core sites. 3 extraction terminals.
- Every important room has **3 or more entrances**, one of which is vertical or a tunnel.
- Materials affect sound: metal grates are loud, carpet in Observation is quiet.
- **Map events** (MVP, one per match at 3:00, drawn at random from five):
  - Power Failure: 20 s of emergency red lighting, flashlights auto-on.
  - Lockdown: 2 doors seal for 30 s.
  - Alarm Sweep: for 10 s, anyone *running* is pinged to everyone.
  - **Core Surge** (B12): a bonus core appears on the Reactor floor for 30 s. Untouched by then, it fades; taken, it plays like any core (1 point) but nothing replaces it.
  - **Vent Purge** (B12): hot gas fills the Maintenance Tunnels for 20 s: 15 damage a second to anyone inside. The 5 s warning is the time to get out; bots leave and stay out, and skip cores lying in the tunnels.
  - *Built (B6b):* "at 3:00" = 3:00 left on the clock, with a 5 s warning banner. Power Failure: only your own flashlight lights the world; everyone else's shows as a beam (it gives them away); bots see 20 m. Lockdown: 2 of the 12 ground doors (3 per room: to the Reactor and to the two yards) seal; hatches and tunnel mouths never do, so every room stays reachable. Alarm Sweep: "running" = faster than walk speed + 0.3 m/s, checked once a second; a ping shows for 1.5 s. Playtests can force one with `?event=power|lockdown|alarm|surge|vent` (starts about 25 s in).
- LATER maps: THE FREQUENCY.

### 7b. Map 2: DEAD CITY (B14a offline; B14c online)
- *Online (B14c, the user's pick "Rotate"):* quick play is one queue; each room switches map every match (BLACKSITE, DEAD CITY, …) and the room line names the next one. A private room plays the map its opener picked (the menu's map row, or `?map=`) every match.
- An original, abandoned, sun-baked desert town at noon (the user's pick, 2026-12-23). 76 × 76 m, on 3 levels: the **Cisterns** under the plaza (-3.4 m), the streets (0), the flat **roofs** (4 m, behind a 1 m parapet).
- **Zones:** four spawn courtyards at the corners (Caravan Yard, Palm Court, Well Court, Kiln Yard); four buildings on the edges (Covered Bazaar N, Old Hotel E, Bathhouse S, Water Works W), each with a roof; a back alley behind each building (the flank); the Market Ring round the Clock Plaza (the mid, with the clock tower in its centre); the Cisterns under the plaza (4 stairwells down).
- Pinwheel-symmetric like the Blacksite. Every building has 5 ground doors (4 can seal) and 2 stairs to its roof (one outside from a courtyard, one inside up a hatch).
- 6 core sites (Covered Bazaar, East Alley, Bathhouse, Water Works, Cisterns, North Alley), 3 terminals (Old Hotel lobby, Water Works roof, South Alley). Each corner squad has 4 objectives on its two sides.
- **Map events:** Lockdown, Alarm Sweep, Core Surge (the bonus core on the plaza) and Vent Purge (gas fills the Cisterns). No Power Failure: it is daylight.
- *Measured (8 bots, 12 seeded matches):* 41 extractions, every match at least 1, against 65 on the Blacksite; bots spend 42% of their time fighting (31% on the Blacksite). The town is the more open, fight-heavy map. Props and buildings are boxes until the user's models (docs/ASSETS.md).

## 8. Mission conditions (removed)
Removed 2026-12-23 by the user ("keep it simple"): no per-match rule changes. Variety comes from the map events (§7).

## 9. Gadgets
Each player carries 1 gadget in MVP and 2 later. A gadget has charges and a cooldown.
- MVP: **Scan Pulse**, **Smoke**.
- LATER: Flash, Door Sensor, Barricade, EMP (kills phantoms and gadgets in a radius).
- *B15a decisions (2026-12-26, the user's picks; building):* one gadget picked on the menu (a row like the gun pick), used with **G**, **2 per life**, refilled at respawn (the user: "Pick one, 2 per life"). The **Flash** blinds **everyone who sees it go off**, your squad and you included, like Counter-Strike (the user: "Everyone who sees it"): up to 2 s, less when turned away or far, none behind a wall; bots too. Door Sensor and EMP: being decided.

## 10. Bots (MVP)
*B5a (built): nav graph, roam / investigate / fight / retreat, hearing through the same SoundEvents players get, difficulty easy/normal/hard (`?bots=`; reaction and aim; their echo discernment went with the echoes, 2026-12-23). B5b (built): the five personalities are one number table (`BOT_STYLE` in constants.ts: push distance, cover chance, hold/look time, quiet, fake-retreat and scan chance, objective share, third-party and backstab bias, jumpiness); half cover in fights; Phantom as a fake retreat (chaotic bots also at random); Scan Pulse on the way to a sound, and scanned phantoms and steps change what they believe. B6a (built): an objective state with roles, re-chosen every second like CTF team AI: carry to the terminal, escort a carrying teammate, fetch the nearest free core, or ambush the terminal enemy carriers need (the next one if it moves within 8 s). A free bot plays the objective at least half the time, plus its personality's share. In a match a bot chases only sounds within 15 m and drops an investigation after 8 s; a fetching bot within 6 m of its core shoots back from where it is and keeps holding E.*

They run on the same sim as players and use the same inputs (no cheating aim). Each bot has a personality: Aggressive, Defensive, Patient, Opportunist, Chaotic. Behaviour:
- Wants cores, escorts its carrier teammate, ambushes terminals.
- **Hearing uses the same sounds players get.** Bots investigate sounds (a phantom's sounds fool them), and sometimes run Scan Pulse.
- Use cover points, retreat when below 35 HP, and reaction time of 200–450 ms with aim error by difficulty.
- They use Phantom sometimes (a scripted "fake retreat").

## 11. Progression (LATER, no pay-to-win: LOCKED)
- XP comes from objectives, awards and kills, with objectives weighted highest. Built (B13a): match played 100, squad win 150 (draw 50), extraction 150, core picked up 40, carrier stopped 60, award 50, kill 25; the first training finish 250 once. A typical match is about 400–700.
- Levels: 500 XP to level 2, then 250 more per level (level 6 is 5,000 XP, about 9 matches).
- Account levels unlock **characters** first: GHOST at 2, SPECTRE at 4, WRAITH at 6 (the user's pick, 2026-12-23; was "by about level 10"). OPERATIVE is always open. Cosmetics fill the levels after, once there are models to skin.
- Weapon mastery (B13b): each gun earns points from its own kills (10, +5 for a headshot) and climbs ranks I to V (100, 300, 600, 1,000, 1,500 points; V is about 120 kills). A rank gives a badge on the loadout card and rank × 100 account XP. Skins per rank come with the weapon models (the user's call, 2026-12-23).
- Daily challenges (B13b): three a day from a pool of 13 (cores, carriers, wins, kills, headshots, Phantom fools, matches, kills with one named gun: at most one of those a day), picked from the local date, new at local midnight, 150–250 XP each, done across any number of matches. No streaks and nothing lost for a missed day. Weekly challenges: later, if playtests want them.
- Storage: local first (`localStorage` plus the CrazyGames SDK data module). No account needed.
- Monetization is cosmetic only and comes last.

## 12. Social (LATER)
Private rooms with an invite link (CrazyGames invite API), party queue, leaderboards (weekly extractions), and match history.

## 13. Audio & visual identity
- **Look:** grounded industrial sci-fi, dark concrete and steel, with sodium and cold-white lights and **teal accents**. Enemies get a subtle rim light so they're readable in the dark. Low-poly. **The user supplies all final models** (glTF, see docs/ASSETS.md); shapes built in code are placeholders until those arrive.
- **Audio:** WebAudio with HRTF panning. All MVP sounds are synthesized in code (small download, consistent). Real samples can replace them in Phase 4.
- Loudness tiers (shown in TECH.md): gunshot > explosion > door > running step > reload > core hum.

## 14. Controls (defaults, all rebindable later)
WASD move, Shift sprint, C crouch (not Ctrl: Ctrl+W closes the browser tab), Z walk (silent), Space jump, LMB fire, RMB ADS, R reload, 1/2 or mouse wheel weapons, T swap primary (practice range only; matches use the loadout row, B11a), E interact, Q Phantom, F gadget, Tab scoreboard, Esc menu.
