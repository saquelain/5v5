# 3D Models & Art Assets

**Rule (the user, 2026-12-19):** Claude does **not** make final 3D models. The user supplies them. Box shapes in code are **placeholders only**, kept until the real model arrives. When a batch needs a model, Claude asks for it here (adds a row as REQUESTED), tells the user, and waits before building it in.

## Format every model must follow
- **glTF binary (`.glb`)**, one file per model, metres as units, Y up, facing **-Z** (forward).
- **Low-poly:** first-person weapons ≤ 6k triangles; operatives ≤ 8k; props ≤ 1.5k.
- **Textures:** embedded, ≤ 1024 px (512 px for props), PNG or JPG (KTX2 later if size matters).
- **Total art budget:** keep the whole game's first download under 10 MB (CrazyGames allows 50 MB, but small loads faster).
- **Origin and pivot:**
  - Weapons: origin at the grip, with an empty node named `muzzle` at the barrel tip and one named `sight` on the aim line.
  - Operatives: origin at the feet.
  - Props: origin at the bottom centre.
- **Rigs (operatives):** one skeleton, animations named `idle`, `run`, `walk`, `crouch`, `jump`, `fire`, `reload`, `death`.
- **Rights:** you own the model or have a licence for commercial use. Note the source and licence in the table.
- Put files in `packages/client/public/models/` (or send them, and Claude places them).

## Status
| Model | Used for | Spec | Status | Source / licence |
|---|---|---|---|---|
| K-7 Carbine (FP) | B2 first-person weapon | weapon rules above | **in, B16e: the user's rifle pack** (`rifle.glb`, animated, 0.85 m; case, magazine, 8 sounds, flash images) | the pack's README: "free to use in your games"; replaced B16d's `carbine.glb` (Daewoo K1A, TastyTony) |
| Wasp SMG (FP) | B2 | weapon rules above | **in, B16f: the user's SMG pack** (`smg.glb`, animated; case, magazine, 8 sounds, flash images) | the pack's README: "free to use in your games"; replaced B16d's HK MP5K (TastyTony) |
| Breacher shotgun (FP) | B2 | weapon rules above | **in, B16f: the user's shotgun pack** (`shotgun.glb`, animated, shell by shell; shell, 6 sounds, flash images) | the pack's README; replaced B16d's Mossberg 590 (TastyTony) |
| Sidewinder pistol (FP) | B2 | weapon rules above | **in, B16f: the user's pistol pack** (`pistol.glb`, animated; case, magazine, 8 sounds, flash images) | the pack's README; replaced B16d's G17 (TastyTony) |
| Longline sniper (FP) | B11a | weapon rules above | **in, B16f: the user's sniper pack** (`sniper.glb`, animated bolt; case, magazine, 9 sounds, flash images, the scope image) | the pack's README; replaced B16d's M24 (TastyTony) |
| Practice dummy | B2 range | ~1.8 m tall, origin at feet | placeholder | n/a |
| Operative (default) | B3 other players and bots | operative rules above | **in, B10b: the user's operator pack** (`operator-blue.glb` your squad, `operator-tan.glb` everyone else; 33 clips, 15 shipped; `rifle-3p.glb` in their hands) | the pack's README: made up on a CC0 MakeHuman body; the moves are Mixamo clips the user downloaded (for use inside games, not as loose files) |
| Data Core | B6a: the objective, on the floor and on a carrier's back | prop rules above | **in, B16d** (`datacore.glb`: 0.66 m tall on the floor, 0.42 m on a back; its own cyan glow) | Sci Fi Power Cell, roger.soucy, CC-BY-4.0 |
| Extraction terminal | B6a: the 3 terminals (the active one lights up) | prop rules above | **in, B16d** (`terminal.glb` on a solid 1.8 × 0.93 × 1.23 m console; its 3 screen materials are recoloured: amber active, cold idle) | Futuristic Free-Standing Terminal, Inditrion Dradnon, CC-BY-4.0 |
| Blast door (Lockdown) | B6b: the slab that seals a doorway | prop rules above | **in, B16d** (`blastdoor.glb`, stretched into each doorway; the amber band is kept for readability) | Low poly old Sci-fi gate, GTKima, CC-BY-4.0 |
| GHOST, SPECTRE, WRAITH | B10c: each character's look in play and on the menu | operative rules; silhouettes that read at 40 m (GDD §6) | **in, B10c: the user's packs** (`ghost.glb` long coat and deep hood, `spectre.glb` visor band and tall antenna, `wraith.glb` slim with a long scarf; same skeleton and clips as the operator, plus cloth bones) | the packs' READMEs: made for these characters on a CC0 MakeHuman body; Mixamo moves from the user's account (inside games only) |
| First-person arms | B16h: your hands on every gun | the arms pack's own layout (zero at the eye, +Z forward, `WeaponR` in the right hand) | **in, B16h: the user's arms pack** (`arms-operator-blue.glb`, `arms-ghost.glb`, `arms-spectre.glb`, `arms-wraith.glb`: yours by character; `anim-ar/smg/sniper/shotgun/pistol.glb`: the arm clips per gun type, each starting the gun's own clip) | the pack's README: made for these arms on a CC0 MakeHuman body, no Mixamo clips; free to use and change, also in games that earn money |

2026-12-24: every requested model is in the repo (B16h: and the first-person arms). In the game since B16d: the five guns, the Data Core, the terminal and the blast door. In since B10b/B10c: the operator and GHOST, SPECTRE and WRAITH. Waiting for their batch: the DEAD CITY props (B14b). Boxes stay until each model loads, and if a file fails.
B13b: weapon mastery ranks I–V show as badges until the weapon models come; then each rank gets a skin per gun (a material swap on the model, so the models need one main material slot).

**2026-12-23, first set found (not yet in the repo):** 15 free CC-BY-4.0 GLBs from Sketchfab, listed with links, authors, triangle counts and rigs in `docs/models/MANIFEST.md`: the four characters, the five guns, the Data Core, the terminal, the blast door, and desert props for DEAD CITY (a market pack with stalls and carts, a barrel, sandbags). They are in the user's Downloads, not here: they go in `packages/client/public/models/` with those file names. Before use: check each licence page again, rename guns in game to our own names (the source titles name real makers), scale each on load, and add a credits list (CC-BY needs title, author, link, licence and "modified" where changed). Known gaps: no shared skeleton (animations must be retargeted), no shoot or death animations, the ghost is 11.4 MB (over budget: shrink its textures), the wraith has no scarf. DEAD CITY (B14a) stays boxes until then; B14b dresses it.

**2026-12-23, in the repo (not yet used by the game):** the 15 files are in `packages/client/public/models/` with `CREDITS.md` beside them. Each file's embedded licence (CC-BY-4.0, author, source) matches the manifest. Textures were recompressed to WebP within the limits above (25.2 MB → 7.8 MB; the raw files were never committed); a three.js load of every file shows no errors and the same look. *B10c: the user's packs replaced three of them under the same names (`ghost.glb`, `spectre.glb`, `wraith.glb`); the Sketchfab characters were never used in the game.* Scale on load: the wraith and the barrel are about 10 cm, the carbine about 1,000× and the sniper and sandbags about 100× too big, spectre 3.1 m. **`operative.glb` is broken:** its parts were exported at two scales and posed it stretches its arms tens of metres, with or without its "Standing" clip. It needs a replacement (the manifest's backup soldier) or a stand-in; it is not used until then. **Replaced the same day** (the user's pick) by the backup "Low Poly Soldier -Free" (manoeldarochadeoliveira, CC-BY-4.0): 1,420 triangles, 41 joints, idle, walk, run, a jump and a knife clip, 1.83 m tall with its feet at 0; a stray box under its feet removed. It holds a knife (a separate mesh): hide it when a gun goes in its hands.
