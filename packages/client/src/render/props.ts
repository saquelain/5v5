import * as THREE from "three";
import type { GameMap, MapBox, PropModel } from "@echo/shared";
import { boundsOf, loadModel } from "./models";

/*
  B14b: the user's DEAD CITY props drawn in place of the map's boxes (the sim keeps the boxes: they are what you
  collide with and shoot). Each model is an InstancedMesh per mesh it has and per CELL-sized patch of the map (one
  draw call for the copies in a patch, the three.js advice for many copies; a patch out of view is culled whole).
  A prop's boxes stay drawn until its model is in, and for good if it fails.
*/

/** One copy of a model: where its origin (bottom centre) goes, its turn, its stretch. */
export interface PropPiece {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: [number, number, number];
}

/**
 * Where a box's prop goes (pure, tested). `size`: the model's own width, height, depth (x, y, z). The model's
 * origin is its bottom centre (the pack's README), so it sits on the box's bottom centre. A fitted prop is
 * stretched to fill the box, turned by its yaw first (a quarter turn swaps width and depth); a stack is that many
 * copies, each a share of the height.
 */
export function propPieces(b: MapBox, size: [number, number, number]): PropPiece[] {
  const p = b.prop;
  if (!p) return [];
  const n = Math.max(1, p.stack ?? 1);
  const w = b.maxX - b.minX;
  const h = (b.maxY - b.minY) / n;
  const d = b.maxZ - b.minZ;
  const quarter = ((Math.round(p.yaw / (Math.PI / 2)) % 2) + 2) % 2 === 1;
  const [tw, td] = quarter ? [d, w] : [w, d];
  const scale: [number, number, number] = p.fit === false ? [1, 1, 1] : [tw / size[0], h / size[1], td / size[2]];
  const out: PropPiece[] = [];
  for (let i = 0; i < n; i++) out.push({ x: (b.minX + b.maxX) / 2, y: b.minY + i * h, z: (b.minZ + b.maxZ) / 2, yaw: p.yaw, scale });
  return out;
}

/** B14b: a patch of the map (m) whose copies of one model are drawn together. */
const CELL = 19;

export class PropView {
  readonly group = new THREE.Group();
  /** Models drawn, and copies placed (tests). */
  readonly drawn: PropModel[] = [];
  copies = 0;

  /** `hide`: stop drawing a prop's boxes (its model is in). */
  constructor(map: GameMap, private readonly hide: (m: PropModel) => void) {
    const byModel = new Map<PropModel, MapBox[]>();
    for (const b of map.boxes) {
      if (!b.prop) continue;
      let l = byModel.get(b.prop.model);
      if (!l) byModel.set(b.prop.model, (l = []));
      l.push(b);
    }
    for (const [model, list] of byModel) void this.load(model, list);
  }

  private async load(model: PropModel, list: MapBox[]): Promise<void> {
    const src = await loadModel(model);
    if (!src) return;
    const b = boundsOf(src);
    const size: [number, number, number] = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
    const all = list.flatMap((box) => propPieces(box, size));
    const cells = new Map<string, PropPiece[]>();
    for (const p of all) {
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
      let l = cells.get(key);
      if (!l) cells.set(key, (l = []));
      l.push(p);
    }
    for (const pieces of cells.values()) this.place(model, src, pieces);
    this.hide(model);
    this.drawn.push(model);
    this.copies += all.length;
  }

  private place(model: PropModel, src: THREE.Object3D, pieces: PropPiece[]): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    src.updateMatrixWorld(true);
    src.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, pieces.length);
      inst.userData.high = mesh.material;
      inst.userData.low = this.lowOf(mesh.material as THREE.Material);
      if (this.quality === "low") inst.material = inst.userData.low as THREE.Material;
      pieces.forEach((p, i) => {
        q.setFromAxisAngle(up, p.yaw);
        m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(...p.scale)).multiply(mesh.matrixWorld);
        inst.setMatrixAt(i, m);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere(); // the copies' spread, so culling keeps them
      inst.castShadow = inst.receiveShadow = true;
      inst.name = `prop:${model}`;
      this.group.add(inst);
      this.meshes++;
    });
  }
  /** InstancedMeshes made (tests). */
  meshes = 0;
  private quality: "high" | "low" = "high";
  private readonly lows = new Map<THREE.Material, THREE.Material>();

  /** Low draws the map in plain Lambert: the props too (their colour picture only, no PBR maps). */
  private lowOf(m: THREE.Material): THREE.Material {
    let l = this.lows.get(m);
    if (!l) {
      const s = m as THREE.MeshStandardMaterial;
      l = new THREE.MeshLambertMaterial({ map: s.map, color: s.color, side: s.side });
      this.lows.set(m, l);
    }
    return l;
  }

  setQuality(q: "high" | "low"): void {
    this.quality = q;
    for (const o of this.group.children) {
      const inst = o as THREE.InstancedMesh;
      inst.material = (q === "low" ? inst.userData.low : inst.userData.high) as THREE.Material;
    }
  }
}
