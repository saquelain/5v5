import * as THREE from "three";
import type { GameMap, MapBox, Material } from "@echo/shared";
import { makeTextures } from "./textures";

const TILE = 2; // metres per texture repeat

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
};

/** One merged mesh per material: ~10 draw calls for the whole level. */
export function buildMapMeshes(map: GameMap): THREE.Group {
  const group = new THREE.Group();
  const tex = makeTextures();
  const byMat = new Map<Material, MapBox[]>();
  for (const b of [...map.boxes, ...map.decor]) {
    let list = byMat.get(b.mat);
    if (!list) byMat.set(b.mat, (list = []));
    list.push(b);
  }

  for (const [mat, list] of byMat) {
    const geo = boxesGeometry(list, mat === "accent");
    let material: THREE.Material;
    if (mat === "accent") {
      material = new THREE.MeshBasicMaterial({ color: MATERIAL_TINT.accent });
    } else if (mat === "glass") {
      material = new THREE.MeshLambertMaterial({ color: MATERIAL_TINT.glass, transparent: true, opacity: 0.28, depthWrite: false, emissive: 0x0b3040 });
    } else {
      material = new THREE.MeshLambertMaterial({ map: tex[mat], color: MATERIAL_TINT[mat], vertexColors: true });
    }
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = `map:${mat}`;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}

// Face definitions: normal, and the 4 corners as (axis-from-min-or-max) per component.
const FACES: { n: [number, number, number]; c: [number, number, number][]; u: 0 | 1 | 2; v: 0 | 1 | 2 }[] = [
  { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], u: 2, v: 1 },
  { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], u: 2, v: 1 },
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], u: 0, v: 2 },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], u: 0, v: 2 },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], u: 0, v: 1 },
  { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], u: 0, v: 1 },
];

function boxesGeometry(list: MapBox[], flat: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const b of list) {
    const mn = [b.minX, b.minY, b.minZ];
    const mx = [b.maxX, b.maxY, b.maxZ];
    for (const f of FACES) {
      const base = pos.length / 3;
      for (const c of f.c) {
        const p = [c[0] ? mx[0]! : mn[0]!, c[1] ? mx[1]! : mn[1]!, c[2] ? mx[2]! : mn[2]!];
        pos.push(p[0]!, p[1]!, p[2]!);
        nor.push(...f.n);
        uv.push(p[f.u]! / TILE, p[f.v]! / TILE);
        // Fake ambient occlusion: vertical faces darken toward their own base; undersides are dim.
        let ao = 1;
        if (!flat) {
          if (f.n[1] === 0) ao = 0.5 + 0.5 * Math.min(1, (p[1]! - b.minY) / 1.6);
          else if (f.n[1] === -1) ao = 0.55;
        }
        col.push(ao, ao, ao);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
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
