# Model credits

Every model here except the five gun packs and the operator pack (below) is from Sketchfab under **Creative Commons Attribution 4.0** (https://creativecommons.org/licenses/by/4.0/).
**Changed by us:** textures recompressed to WebP and resized (1024 px; 512 px for props, the Data Core and the terminal), duplicate data and unused nodes removed; operative.glb also lost a stray 12-triangle box that sat under its feet. Shapes are otherwise unchanged. In the game the guns use our own names. In the game (B16d) every model is rescaled, and fully metallic materials are made semi-metallic (metalness 0.45), with plain white metal tinted steel grey (the shotgun and pistol); the terminal's screens are recoloured to show which terminal is active.

| File | Title | Author | Source |
|---|---|---|---|
| operative.glb | Low Poly Soldier -Free | manoeldarochadeoliveira | https://sketchfab.com/3d-models/739772a9b0f14feeb4a4f1b45dadf4e3 |
| ghost.glb | Cultist armed | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/63af0c04ad5d4d6180c15dd0c09d6a3a |
| spectre.glb | Futuristic soldier (lowpoly) | SlagPerch 3D | https://sketchfab.com/3d-models/5ebade1ccbff4adb91ddd3a4d1fcd541 |
| wraith.glb | Sci-fi Warrior | po (ChocoCookie) | https://sketchfab.com/3d-models/9f24ee45683e40358c0392501ba681be |
| datacore.glb | Sci Fi Power Cell | roger.soucy | https://sketchfab.com/3d-models/814eedf8b7b345948d733f4f923cbecf |
| terminal.glb | Futuristic Free-Standing Terminal | Inditrion Dradnon | https://sketchfab.com/3d-models/9a1a7f78cd4e4f709b59f070ac5bd48a |
| blastdoor.glb | Low poly old Sci-fi gate | GTKima | https://sketchfab.com/3d-models/034f8114453547b6887fcfeb7815e0a2 |
| prop-market.glb | Medieval Props Minipack 4 - Market Props | Typetree Studio (dyohandri) | https://sketchfab.com/3d-models/44658609c33d46c18bf3e5eb5221f262 |
| prop-barrel.glb | Low Poly Barrel | luckyshotlayne | https://sketchfab.com/3d-models/04d6ac03ae3f4857969599e550dc4149 |
| prop-sandbags.glb | Sandbags or Ricebags | BytesCrafter | https://sketchfab.com/3d-models/1cd530f94d6c4c87a99712e5dae4ce33 |

## The gun packs (B16e rifle, B16f SMG, shotgun, pistol, sniper)
`rifle*.glb`, `smg*.glb`, `shotgun*.glb`, `pistol*.glb`, `sniper*.glb`, `../sounds/<gun>/*.wav` and `../fx/<gun>/*` come from five game packs the user supplied (B16e the rifle; B16f the other four, in the same layout). B16f, every gun file: meshes meshopt-compressed (EXT_meshopt_compression); the SMG's loose magazine simplified (30,900 → 16,700 triangles); the sniper's scope image recompressed to WebP. For the rifle: Its README: "Name, markings and shape are made up. Free to use in your games." No author is named. **Changed by us:** the light rifle (39,000 triangles) and the case and magazine compressed (WebP 512 px textures, quantized vertices, duplicates removed; the marker nodes kept); in the game its Recoil and EmptyCase animation tracks are not played, its clips are slowed to the game's reload times, and the sounds play at 0.6 gain. The pack's full-detail rifle, loose round and smoke sprite are not used. B16d's `carbine.glb` (Daewoo K1A, TastyTony, CC-BY-4.0) was removed; B16f also replaced B16d's `smg.glb`, `shotgun.glb`, `pistol.glb` and `sniper.glb` (TastyTony's HK MP5K, Mossberg 590, G17 and M24a2, CC-BY-4.0) under the same names. Each pack's README says the same: "Name, markings and shape are made up. Free to use in your games." No author is named.

## The operator pack (B10b)
`operator-blue.glb`, `operator-tan.glb` and `rifle-3p.glb` come from an "OPERATOR" game pack the user supplied. Its README: "Clothes, gear, markings and shape are made up. The body under them starts from the free human model of the MakeHuman community (CC0). The moves are the Mixamo animations you downloaded with your own account, changed so that both hands hold the guns: use them inside your games, but do not sell or share them as loose animation files." They stay inside the models here. **Changed by us:** the light files only; 15 of the 33 clips kept (resampled), textures WebP 512 px, meshes and clips meshopt-compressed. `rifle-3p.glb` is the rifle pack's gun made light for other players' hands: one mesh, each part's average texture colour baked into vertex colours, no textures or normals, simplified to 2,300 triangles.
