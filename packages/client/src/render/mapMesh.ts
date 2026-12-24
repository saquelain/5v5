import * as THREE from "three";
import type { GameMap, MapBox, Material, PropModel } from "@echo/shared";
import { Occluders } from "./bake";
import { makeTextures, normalFrom, roughnessFrom } from "./textures";

const TILE = 2; // metres per texture repeat
/** B16a: faces are cut into cells this size (m) so the baked AO has detail; at most MAX_SEG per side. */
const CELL = 0.8;
const MAX_SEG = 90;

const MATERIAL_TINT: Record<Material, number> = {
  floor: 0x8a9097,
  wall: 0xb8bec6,
  concrete: 0x9a9894,
  metal: 0x8f99a6,
  grate: 0xa6adb5,
  crate: 0xffffff,
  hazard: 0xffffff,
  accent: 0x3ff2dc,
  glass: 0x7fd8ff,
  console: 0x8f99a6, // B16d: never drawn here (ObjectiveView draws the terminal model, or a box until it loads)
};

/**
 * B16a "High" surfaces (MeshStandardMaterial): roughness base/spread (from the texture's grime), metalness, normal
 * strength, and how much the environment reflects. Polished floors and steel catch the lights; concrete stays matte.
 */
const PBR: Partial<Record<Material, { rough: number; spread: number; metal: number; normal: number; env: number; tint?: number }>> = {
  floor: { rough: 0.42, spread: 1.1, metal: 0.0, normal: 3, env: 0.35, tint: 0x5c636b },
  wall: { rough: 0.66, spread: 0.6, metal: 0.0, normal: 2.5, env: 0.2, tint: 0x7f8790 },
  concrete: { rough: 0.85, spread: 0.5, metal: 0.0, normal: 4, env: 0.12, tint: 0x74726e },
  metal: { rough: 0.36, spread: 0.7, metal: 0.8, normal: 2, env: 0.7, tint: 0x8a95a3 },
  grate: { rough: 0.45, spread: 0.6, metal: 0.8, normal: 5, env: 0.6 },
  crate: { rough: 0.78, spread: 0.4, metal: 0.0, normal: 3, env: 0.15 },
  hazard: { rough: 0.55, spread: 0.5, metal: 0.1, normal: 2, env: 0.2 },
};

/**
 * B14a DEAD CITY: sun-baked sandstone, plaster and rusted iron in place of the facility's grey (Low tints, then the
 * High PBR tints). Accents are faded awning cloth, not light strips: they don't glow in daylight.
 */
const DESERT_TINT: Partial<Record<Material, number>> = { floor: 0xd9c29a, wall: 0xead6b0, concrete: 0xcdb28c, metal: 0xa3876a, grate: 0xb49e84, accent: 0xb85a3a, glass: 0x5aa6b8 };
const DESERT_PBR: Partial<Record<Material, number>> = { floor: 0xb08d5e, wall: 0xc9a16c, concrete: 0xab875c, metal: 0x7a5e46, grate: 0x8e7458 };
/** Desert stone is matte and the iron is rusted: no polished floors mirroring the sky, no bright steel. */
const DESERT_SURFACE: Partial<Record<Material, { rough: number; metal: number; env: number }>> = {
  floor: { rough: 0.9, metal: 0, env: 0.08 },
  wall: { rough: 0.9, metal: 0, env: 0.06 },
  concrete: { rough: 0.95, metal: 0, env: 0.05 },
  metal: { rough: 0.7, metal: 0.25, env: 0.25 },
  grate: { rough: 0.7, metal: 0.25, env: 0.2 },
};

/** Light strips glow above white so bloom picks them up (B16a: HDR emissive). */
const ACCENT_GLOW = 1.9;

export type Quality = "high" | "low";

/** The level's merged meshes (one per material: ~10 draw calls), with both material sets. */
export interface MapMeshes {
  group: THREE.Group;
  setQuality(q: Quality): void;
  /** The High mesh's vertices and bake time (0 until High is first shown), for the F3 overlay and the batch log. */
  stats: { vertices: number; bakeMs: number; propsHidden: number };
  /** B14b: stop drawing a prop's boxes (its model is in); on both looks, now and when High is first built. */
  hideProp(model: PropModel): void;
}

export function buildMapMeshes(map: GameMap): MapMeshes {
  const group = new THREE.Group();
  const desert = map.theme === "desert";
  const tint = (m: Material): number => (desert ? DESERT_TINT[m] : undefined) ?? MATERIAL_TINT[m];
  const pbrTint = (m: Material): number => (desert ? DESERT_PBR[m] : undefined) ?? PBR[m]?.tint ?? tint(m);
  const lowTex = makeTextures(128);
  // one mesh per material; B14b: a prop's boxes (and the decor its model shows) get their own, to hide once it is in
  const byKey = new Map<string, { mat: Material; prop?: PropModel; list: MapBox[] }>();
  for (const b of [...map.boxes, ...map.decor]) {
    if (b.mat === "console") continue; // B16d: the terminal console is ObjectiveView's
    const prop = b.prop?.model ?? b.partOf;
    const key = prop ? `${b.mat}@${prop}` : b.mat;
    let e = byKey.get(key);
    if (!e) byKey.set(key, (e = { mat: b.mat, prop, list: [] }));
    e.list.push(b);
  }
  const hidden = new Set<PropModel>();
  const add = (into: THREE.Group, mat: Material, g: THREE.BufferGeometry, m: THREE.Material, prop?: PropModel): void => {
    const mesh = new THREE.Mesh(g, m);
    mesh.name = prop ? `map:${mat}@${prop}` : `map:${mat}`;
    mesh.matrixAutoUpdate = false;
    if (prop) {
      mesh.userData.prop = prop;
      mesh.visible = !hidden.has(prop);
    }
    into.add(mesh);
  };

  // Low: plain boxes (2 triangles a face, as before B16a). Built now: it is cheap.
  const lowGroup = new THREE.Group();
  for (const { mat, prop, list } of byKey.values()) {
    const low =
      mat === "accent"
        ? desert
          ? new THREE.MeshLambertMaterial({ color: tint("accent") })
          : new THREE.MeshBasicMaterial({ color: MATERIAL_TINT.accent })
        : mat === "glass"
          ? new THREE.MeshLambertMaterial({ color: tint("glass"), transparent: true, opacity: 0.28, depthWrite: false, emissive: 0x0b3040 })
          : new THREE.MeshLambertMaterial({ map: lowTex[mat] as THREE.CanvasTexture, color: tint(mat) });
    add(lowGroup, mat, boxesGeometry(list, null), low, prop);
  }

  // High: the AO-baked grid (~80k triangles) and PBR maps: ~0.5 s of CPU, so built the first time High is shown. A
  // device that runs on Low (chosen, or dropped to it and remembered) never pays for it.
  const stats = { vertices: 0, bakeMs: 0, propsHidden: 0 };
  let highGroup: THREE.Group | null = null;
  const buildHigh = (): THREE.Group => {
    const t0 = performance.now();
    const tex = makeTextures(256);
    const g = new THREE.Group();
    const occ = new Occluders(map.boxes.filter((b) => b.mat !== "glass"));
    for (const { mat, prop, list } of byKey.values()) {
      const geo = boxesGeometry(list, mat === "accent" || mat === "glass" ? null : occ);
      stats.vertices += geo.getAttribute("position").count;
      let high: THREE.Material;
      if (mat === "accent" && desert) {
        high = new THREE.MeshStandardMaterial({ color: tint("accent"), roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
      } else if (mat === "accent") {
        high = new THREE.MeshBasicMaterial({ color: new THREE.Color(MATERIAL_TINT.accent).multiplyScalar(ACCENT_GLOW) });
      } else if (mat === "glass") {
        high = new THREE.MeshStandardMaterial({ color: 0x1d3a48, transparent: true, opacity: 0.32, roughness: 0.06, metalness: 0.2, depthWrite: false, emissive: 0x06202c, envMapIntensity: 1.6 });
      } else {
        const p = { ...PBR[mat]!, ...(desert ? DESERT_SURFACE[mat] : undefined) };
        const map = tex[mat] as THREE.CanvasTexture;
        high = new THREE.MeshStandardMaterial({
          map,
          color: pbrTint(mat),
          vertexColors: true,
          roughness: 1,
          roughnessMap: roughnessFrom(map, p.rough, p.spread),
          metalness: p.metal,
          normalMap: normalFrom(map, p.normal),
          envMapIntensity: p.env,
        });
      }
      add(g, mat, geo, high, prop);
    }
    stats.bakeMs = Math.round(performance.now() - t0);
    group.add(g);
    return g;
  };

  group.add(lowGroup);
  return {
    group,
    setQuality: (q) => {
      if (q === "high" && !highGroup) highGroup = buildHigh();
      if (highGroup) highGroup.visible = q === "high";
      lowGroup.visible = q === "low";
    },
    stats,
    hideProp: (model) => {
      hidden.add(model);
      stats.propsHidden = hidden.size;
      group.traverse((o) => {
        if (o.userData.prop === model) o.visible = false;
      });
    },
  };
}

// Face definitions: normal, the corner at (u=0, v=0) per component, and the axes u and v run along.
const FACES: { n: [number, number, number]; u: 0 | 1 | 2; v: 0 | 1 | 2 }[] = [
  { n: [1, 0, 0], u: 2, v: 1 },
  { n: [-1, 0, 0], u: 2, v: 1 },
  { n: [0, 1, 0], u: 0, v: 2 },
  { n: [0, -1, 0], u: 0, v: 2 },
  { n: [0, 0, 1], u: 0, v: 1 },
  { n: [0, 0, -1], u: 0, v: 1 },
];

/**
 * All the boxes' faces as one geometry. With `occ` (B16a), each face is a grid of CELL-sized quads whose vertex
 * colours carry the baked ambient occlusion, and cells buried in another box are left out.
 */
export function boxesGeometry(list: MapBox[], occ: Occluders | null): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const b of list) {
    const mn = [b.minX, b.minY, b.minZ];
    const mx = [b.maxX, b.maxY, b.maxZ];
    for (const f of FACES) {
      const w = f.n[0] + f.n[1] + f.n[2] > 0 ? 1 : 0; // which side of the box along the normal axis
      const a = f.n[0] !== 0 ? 0 : f.n[1] !== 0 ? 1 : 2;
      const plane = w ? mx[a]! : mn[a]!;
      const lu = mx[f.u]! - mn[f.u]!;
      const lv = mx[f.v]! - mn[f.v]!;
      const su = occ ? Math.min(MAX_SEG, Math.max(1, Math.ceil(lu / CELL))) : 1;
      const sv = occ ? Math.min(MAX_SEG, Math.max(1, Math.ceil(lv / CELL))) : 1;
      // Buried cells (just outside the face, inside another box) are never visible: drop them one cell at a time.
      // (Judging the whole face by its centre dropped a whole wall or floor whose middle touched another box.)
      const keep: boolean[] = [];
      let kept = 0;
      for (let j = 0; j < sv; j++)
        for (let i = 0; i < su; i++) {
          let open = true;
          if (occ) {
            const c = [0, 0, 0];
            c[a] = plane + f.n[a]! * 0.01;
            c[f.u] = mn[f.u]! + (lu * (i + 0.5)) / su;
            c[f.v] = mn[f.v]! + (lv * (j + 0.5)) / sv;
            open = !occ.inside(c[0]!, c[1]!, c[2]!);
          }
          keep.push(open);
          if (open) kept++;
        }
      if (kept === 0) continue;
      const base = pos.length / 3;
      for (let j = 0; j <= sv; j++)
        for (let i = 0; i <= su; i++) {
          const p = [0, 0, 0];
          p[a] = plane;
          p[f.u] = mn[f.u]! + (lu * i) / su;
          p[f.v] = mn[f.v]! + (lv * j) / sv;
          pos.push(p[0]!, p[1]!, p[2]!);
          nor.push(...f.n);
          uv.push(p[f.u]! / TILE, p[f.v]! / TILE);
          const ao = occ ? occ.at(p[0]!, p[1]!, p[2]!, f.n) : 1;
          col.push(ao, ao, ao);
        }
      // winding: counter-clockwise seen from outside (u × v points along +normal or not)
      const uxv = (f.u + 1) % 3 === f.v ? 1 : -1; // e_u × e_v = ±e_a
      const flip = uxv * f.n[a]! < 0;
      for (let j = 0; j < sv; j++)
        for (let i = 0; i < su; i++) {
          if (!keep[j * su + i]) continue;
          const q = base + j * (su + 1) + i;
          const q1 = q + 1;
          const q2 = q + su + 1;
          const q3 = q2 + 1;
          if (flip) idx.push(q, q2, q1, q1, q2, q3);
          else idx.push(q, q1, q2, q1, q3, q2);
        }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
