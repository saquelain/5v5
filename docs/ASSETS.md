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
| Practice dummy | B2 range | ~1.8 m tall, origin at feet | placeholder | n/a |
| Operative (default) | B3 other players and bots | operative rules above | **REQUESTED** (B3 uses hitbox-sized boxes with a squad-colour visor and band; needed by B5/B6 playtests) | n/a |
| GHOST, SPECTRE, WRAITH | B10 | operative rules, distinct silhouettes (GDD §6) | not yet needed | n/a |

Nothing is REQUESTED yet: the box placeholders are fine for playtesting the B2–B6 game loop. Claude will ask for the first models when a batch actually needs them (likely operatives in B3 or B5).
