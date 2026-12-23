# ECHO PROTOCOL: Game Design Document

> "Every action leaves a trace. Every trace can kill you."

This file **replaces the original ChatGPT brief** as the source of truth. The brief's goals still apply: original, fun first, easy to start, hard to master, browser-first, fair, no pay-to-win. Wherever this file decides something the brief left open, this file wins.

Status tags: **LOCKED** (don't change without the user), **MVP** (Phase 1–2), **LATER** (Phase 3+).

---

## 1. Pillars (LOCKED)
1. **Information is a weapon.** Sound tells you where people *were*. Echoes can make it lie.
2. **Short, dense, decisive.** Matches last 7 minutes, respawn takes 4–6 s, and there's always something to fight over.
3. **Aim matters, but brains can beat aim.** Low TTK keeps both true: a well-placed ambush beats a better aimer.
4. **Readable.** Enemies are always clearly visible. Every echo has a learnable tell.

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
  - **emits a residual echo every 2 s** (a "core hum"), so they leave a trail,
  - drops the core on death. Anyone can pick it up.
- **Extraction terminals:** 1 of 3 terminals is active at a time and rotates every 90 s. A HUD warning appears 15 s before it moves.
- Extracting = standing at the active terminal for **4 s** while carrying a core. The upload can be contested: it pauses while an enemy is within 4 m.
- **Scoring:** extraction = 1 point. Kills score 0 points but give XP. This stops it turning into a deathmatch.
- *B6a (built): the core hums from the moment it's picked up, then every 2 s; a dropped core lies where the carrier last stood on the ground; "within 4 m" for contesting is horizontal, within 2.5 m height. HUD markers show cores on the floor, the active terminal, the announced next one and your carrying teammate, but never an enemy carrier: the hum trail is how you hunt them. The results table shows kills, deaths, cores taken, extractions and carriers stopped.*
- **Match-end awards** (shown as fun cards): MVP, Sharpshooter (accuracy), **Ghost Story** (most enemies who shot or investigated your phantoms), Courier (cores carried), Closer (extractions), Spoilsport (carriers stopped).
- *B6c (built): a personal **match score** (kill 100, core pickup 100, extraction 300, carrier stopped +100 on the kill, phantom victim 50) sorts the hold-Tab scoreboard and picks the MVP. It never touches the squad score, which stays extractions only. Sharpshooter = hits ÷ trigger pulls, 15 pulls minimum. Ghost Story counts each enemy once per phantom that shot it, or (a bot) locked onto it; a human walking up to a phantom without shooting can't be measured, so it doesn't count. An award with no qualifier says "nobody". The Tab board shows kills and deaths: the killfeed already shows every death, so it leaks nothing.*

## 4. The Echo System (the signature mechanic)

### 4.1 Residual Echoes (MVP, passive, everyone)
- Every **noisy action** records a residual at its world position: footsteps (running only; walking or crouching is silent), gunshots, reloads, doors, landings, and the core hum.
- Each residual **replays once, 5–8 s later**, at the original spot, at about 70 % volume. The delay is random per *burst or run*: sounds of one player and kind within the same 2 s window share a delay, so a burst echoes as a burst and a run as a run (B4a; a delay per single sound scrambled them into noise).
- Landings count when you fall faster than 5.5 m/s (every jump, or a drop from about 0.8 m); walking down stairs is silent.
- **The tell:** echo audio has a faint metallic "phase shimmer" (a short comb filter plus a slight detune) and a reversed-reverb pre-swell. A careful listener can tell an echo apart; a panicked one can't.
- **What it does:** sound is now unreliable. Chasing a gunshot may lead you to where someone *was* 6 s ago, which can be a trap. Shooting twice gives away your position twice.
- **Accessibility:** the HUD shows a **sound ring** marking loud sounds (gunshots, explosions, core hum) in your direction. It shows echoes too, with the *same* icon but a hollow centre, so the tell can be read visually as well. Hearing the tell is just faster.

### 4.2 Phantom (MVP, active, everyone: key `Q`, 2 charges, 25 s recharge)
- Replays **your last 6 s of movement and gunshots** as a full-visibility phantom body, starting from where you were 6 s ago.
- It looks like a real player at a glance.
- **Tell:** shoot it and bullets pass through with a ripple and no hit marker. You've spent ammo and made noise.
- Phantoms deal no damage and can't carry cores.
- *B4b details:* the phantom re-makes your footsteps and gunshots (tracers included) exactly as the real ones sounded, residual echoes too, so sound alone never gives it away. Any bullet through any phantom ripples, your own included. Teammates see a "PHANTOM" name tag on yours; enemies see a normal operative. Holding Q while dead does nothing on respawn, and a phantom never contains anything from before your last death.
- **The skill expression:** plan your last 6 s *before* you press Q. Example: run toward the server room, stop, go the other way, then press Q. The enemy sees "you" run to the server room.

### 4.3 Counter-play
- **Scan Pulse** (MVP gadget, 1 charge, 40 s): for 2 s, shows every echo and phantom within 20 m with a red X tag, and nearby real footsteps with a white outline.
  - *B4b details:* "every echo" = every residual still waiting to replay within 20 m when you press F (where the fakes *will* sound). Footstep outlines are only for loud (running) steps of other real players during the 2 s: walking/crouching stays hidden, so stealth still beats scan. Placeholder bots can be fooled by phantoms until they see their own bullet ripple.
- Experienced players learn the audio tells, the 5–8 s delay, and phantom pathing (phantoms never react).

### 4.4 Later echo mechanics (LATER, add one at a time, playtest each)
- Distortion field (scrambles echo tells in an area)
- Echo trap (a remote-triggered residual of a recorded sound)
- Overlapping echoes
- Echo-reveal weapon (Tracer rifle)
- Per-character variants (§6)

## 5. Weapons
TTK target: **0.35–0.6 s** body shots at optimal range, with headshots ×2 (snipers ×2.5). The client fires instantly with no wait for the server; hits are confirmed by the server with lag compensation.

| Weapon | Slot | Role | MVP? |
|---|---|---|---|
| **K-7 Carbine** (assault rifle) | primary | all-rounder, learnable vertical-then-right recoil | MVP |
| **Wasp** (SMG) | primary | close range, fast fire, sprint-to-fire faster | MVP |
| **Breacher** (shotgun) | primary | 8 pellets, fixed spread pattern (not random) | MVP |
| **Sidewinder** (pistol) | secondary | accurate first shot | MVP |
| **Longline** (sniper) | primary | one-shot head, 2-shot body, loud with long echo. *B11a:* bolt 1.3 s, 5 rounds, 3.4× scope; heard across the map (echo 75 m) | B11a |
| **Tracer** (experimental) | primary | marks enemy residuals it hits for 4 s | LATER |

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
| **SPECTRE** | tracker | F: Wide Scan, 30 m; its echo marks stay until each echo plays (no minimap yet, so the marks are in the world). Q: Phantom | B10a |
| **WRAITH** | infiltrator | F: Silent Run, 5 s of running with no footsteps or landings (no residuals), 1 charge, 35 s; no Scan. Q: Phantom | B10a |
| **VEX** | brawler | Jams echoes and phantoms within 8 m (destroys them) | LATER |
| **BRICK** | anchor | Deployable waist-high barricade, 300 HP | LATER |
| **ZERO** | tinkerer | Delays or speeds up nearby residual timings ±3 s | LATER |

Silhouettes must read at 40 m: GHOST wears a long coat and hood, SPECTRE a sensor visor with an antenna, WRAITH a slim build with a scarf, VEX is broad with shoulder plates, BRICK is bulky with a backpack shield, and ZERO has a mechanical arm and a halo ring. Lore and voice lines come in Phase 4.

## 7. Map: THE BLACKSITE (MVP)
- Compact, about 70 × 70 m, on 2 levels. The longest sightline is 45 m.
- **Zones** (each is a landmark): Security Checkpoint, Laboratory, Server Room, Reactor Chamber (2-level atrium, the map's centre), Medical Bay, Observation Deck (upper level), Maintenance Tunnels (low, loud metal floor, so running there leaves residuals).
- 4 squad spawns at the corners. 6 core sites. 3 extraction terminals.
- Every important room has **3 or more entrances**, one of which is vertical or a tunnel.
- Materials affect sound: metal grates are loud, carpet in Observation is quiet.
- **Map events** (MVP, one per match at 3:00, drawn at random):
  - Power Failure: 20 s of emergency red lighting, flashlights auto-on.
  - Lockdown: 2 doors seal for 30 s.
  - Alarm Sweep: for 10 s, anyone *running* is pinged to everyone.
  - *Built (B6b):* "at 3:00" = 3:00 left on the clock, with a 5 s warning banner. Power Failure: only your own flashlight lights the world; everyone else's shows as a beam (it gives them away); bots see 20 m. Lockdown: 2 of the 12 ground doors (3 per room: to the Reactor and to the two yards) seal; hatches and tunnel mouths never do, so every room stays reachable. Alarm Sweep: "running" = faster than walk speed + 0.3 m/s, checked once a second; a ping shows for 1.5 s. Playtests can force one with `?event=power|lockdown|alarm` (starts about 25 s in).
- LATER maps: DEAD CITY, THE FREQUENCY.

## 8. Mission conditions (LATER, Phase 3)
One random condition per match: Long Echoes (replay 8–12 s), Silent Running (only gunshot residuals), Comms Down (no minimap), Double Core (one core worth 2), Hot Terminal (extraction 2 s, terminals rotate every 45 s), Low Power (dim lighting all match).

## 9. Gadgets
Each player carries 1 gadget in MVP and 2 later. A gadget has charges and a cooldown.
- MVP: **Scan Pulse**, **Smoke**.
- LATER: Flash, Door Sensor, Barricade, Remote Echo Trigger, EMP (kills phantoms and gadgets in a radius).

## 10. Bots (MVP)
*B5a (built): nav graph, roam / investigate / fight / retreat, hearing through the same SoundEvents players get, difficulty easy/normal/hard (`?bots=`; echo discernment 10/45/80 %: a fooled bot walks to where the sound was 5–8 s ago). B5b (built): the five personalities are one number table (`BOT_STYLE` in constants.ts: push distance, cover chance, hold/look time, quiet, fake-retreat and scan chance, objective share, third-party and backstab bias, jumpiness); half cover in fights; Phantom as a fake retreat (chaotic bots also at random); Scan Pulse on the way to a sound, and scanned echoes, phantoms and steps change what they believe. B6a (built): an objective state with roles, re-chosen every second like CTF team AI: carry to the terminal, escort a carrying teammate, fetch the nearest free core, or ambush the terminal enemy carriers need (the next one if it moves within 8 s). A free bot plays the objective at least half the time, plus its personality's share. In a match a bot chases only sounds within 15 m and drops an investigation after 8 s; a fetching bot within 6 m of its core shoots back from where it is and keeps holding E.*

They run on the same sim as players and use the same inputs (no cheating aim). Each bot has a personality: Aggressive, Defensive, Patient, Opportunist, Chaotic. Behaviour:
- Wants cores, escorts its carrier teammate, ambushes terminals.
- **Hearing uses the same residual system.** Bots investigate sounds, are fooled by echoes with probability that depends on difficulty, and sometimes run Scan Pulse.
- Use cover points, retreat when below 35 HP, and reaction time of 200–450 ms with aim error by difficulty.
- They use Phantom sometimes (a scripted "fake retreat").

## 11. Progression (LATER, no pay-to-win: LOCKED)
- XP comes from objectives, awards and kills, with objectives weighted highest.
- Account levels unlock **cosmetics and characters** (all characters by about level 10).
- Weapon mastery gives skins. Challenges are daily and weekly.
- Storage: local first (`localStorage` plus the CrazyGames SDK data module). No account needed.
- Monetization is cosmetic only and comes last.

## 12. Social (LATER)
Private rooms with an invite link (CrazyGames invite API), party queue, leaderboards (weekly extractions), and match history.

## 13. Audio & visual identity
- **Look:** grounded industrial sci-fi, dark concrete and steel, with sodium and cold-white lights and **teal echo accents**. Enemies get a subtle rim light so they're readable in the dark. Low-poly. **The user supplies all final models** (glTF, see docs/ASSETS.md); shapes built in code are placeholders until those arrive.
- **Audio:** WebAudio with HRTF panning. All MVP sounds are synthesized in code (small download, consistent, easy to make echo variants). Real samples can replace them in Phase 4.
- Loudness tiers (shown in TECH.md): gunshot > explosion > door > running step > reload > core hum.

## 14. Controls (defaults, all rebindable later)
WASD move, Shift sprint, C crouch (not Ctrl: Ctrl+W closes the browser tab), Z walk (silent), Space jump, LMB fire, RMB ADS, R reload, 1/2 or mouse wheel weapons, T swap primary (practice range only; matches use the loadout row, B11a), E interact, Q Phantom, F gadget, Tab scoreboard, Esc menu.
