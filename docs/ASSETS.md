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
| K-7 Carbine (FP) | B2 first-person weapon | weapon rules above | placeholder (boxes) | n/a |
| Wasp SMG (FP) | B2 | weapon rules above | placeholder | n/a |
| Breacher shotgun (FP) | B2 | weapon rules above | placeholder | n/a |
| Sidewinder pistol (FP) | B2 | weapon rules above | placeholder | n/a |
| Longline sniper (FP) | B11a | weapon rules above, plus a `scope` node at the eyepiece | **REQUESTED** (boxes: long barrel, scope tube) | n/a |
| Practice dummy | B2 range | ~1.8 m tall, origin at feet | placeholder | n/a |
| Operative (default) | B3 other players and bots | operative rules above | **REQUESTED** (B3 uses hitbox-sized boxes with a squad-colour visor and band; needed by B5/B6 playtests) | n/a |
| Data Core | B6a: the objective, on the floor and on a carrier's back | prop rules above; about 0.35 m cube-ish, must glow (an emissive part), readable at 30 m; origin at the bottom centre | **REQUESTED** (B6a uses a glowing white box, plus a box on the carrier's back) | n/a |
| Extraction terminal | B6a: the 3 terminals (the active one lights up) | prop rules above, ≤ 1.5 m tall, with an emissive screen part the game can recolour | **REQUESTED** (B6a draws only a floor ring and a light beam) | n/a |
| Blast door (Lockdown) | B6b: the slab that seals a doorway | prop rules above; 3.0 m wide × 2.8 m tall × 0.4 m thick, origin at the bottom centre; hazard markings on both faces | **REQUESTED** (B6b uses a dark red box with an amber band) | n/a |
| GHOST, SPECTRE, WRAITH | B10b: the menu showcase and each character's look in play | operative rules; silhouettes that read at 40 m (GDD §6: GHOST long coat and hood, SPECTRE sensor visor with an antenna, WRAITH slim build with a scarf) | **REQUESTED** (B10a plays the kits with the default box operative) | n/a |

REQUESTED now (the user sends them all at the end, 2026-12-23): the operative, GHOST, SPECTRE, WRAITH, the Longline, the Data Core, the terminal and the blast door. Placeholders stay until they arrive, and the game is playable without them.
B13b: weapon mastery ranks I–V show as badges until the weapon models come; then each rank gets a skin per gun (a material swap on the model, so the models need one main material slot).

**2026-12-23, first set found (not yet in the repo):** 15 free CC-BY-4.0 GLBs from Sketchfab, listed with links, authors, triangle counts and rigs in `docs/models/MANIFEST.md`: the four characters, the five guns, the Data Core, the terminal, the blast door, and desert props for DEAD CITY (a market pack with stalls and carts, a barrel, sandbags). They are in the user's Downloads, not here: they go in `packages/client/public/models/` with those file names. Before use: check each licence page again, rename guns in game to our own names (the source titles name real makers), scale each on load, and add a credits list (CC-BY needs title, author, link, licence and "modified" where changed). Known gaps: no shared skeleton (animations must be retargeted), no shoot or death animations, the ghost is 11.4 MB (over budget: shrink its textures), the wraith has no scarf. DEAD CITY (B14a) stays boxes until then; B14b dresses it.

**2026-12-23, in the repo (not yet used by the game):** the 15 files are in `packages/client/public/models/` with `CREDITS.md` beside them. Each file's embedded licence (CC-BY-4.0, author, source) matches the manifest. Textures were recompressed to WebP within the limits above (25.2 MB → 7.8 MB; the raw files were never committed); a three.js load of every file shows no errors and the same look. Scale on load: the wraith and the barrel are about 10 cm, the carbine about 1,000× and the sniper and sandbags about 100× too big, spectre 3.1 m. **`operative.glb` is broken:** its parts were exported at two scales and posed it stretches its arms tens of metres, with or without its "Standing" clip. It needs a replacement (the manifest's backup soldier) or a stand-in; it is not used until then. **Replaced the same day** (the user's pick) by the backup "Low Poly Soldier -Free" (manoeldarochadeoliveira, CC-BY-4.0): 1,420 triangles, 41 joints, idle, walk, run, a jump and a knife clip, 1.83 m tall with its feet at 0; a stray box under its feet removed. It holds a knife (a separate mesh): hide it when a gun goes in its hands.
