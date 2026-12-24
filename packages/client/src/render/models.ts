import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/*
  B16d: the user's models (packages/client/public/models, credits in CREDITS.md beside them).
  Each file is fetched once, on the main thread (GLTFLoader's WebP textures need the DOM), and the game keeps
  drawing its box placeholders until a model arrives, or for good if it fails. Nothing waits on a model.
*/

export type ModelName = "rifle" | "rifle-magazine" | "rifle-case" | "smg" | "shotgun" | "pistol" | "sniper" | "datacore" | "terminal" | "blastdoor";

/**
 * B16e: models drawn with their real PBR metal: the viewmodel scene now has a reflection map (Viewmodel.setEnvironment),
 * which the user's rifle pack asks for ("without an environment map it looks black").
 */
const TRUE_METAL: ReadonlySet<ModelName> = new Set(["rifle", "rifle-magazine", "rifle-case"]);

const loader = new GLTFLoader();
const cache = new Map<ModelName, Promise<THREE.Group | null>>();
const ready = new Map<ModelName, THREE.Group>();

/**
 * `?models=0`: load none and keep every box (smoke-online runs two software-rendered pages and the server in one
 * container, and tests netcode, not art: smoke-models covers the models).
 */
const OFF = typeof location !== "undefined" && new URLSearchParams(location.search).get("models") === "0";

/** For the smoke test: what was asked for, what arrived, what failed, and whether models are switched off. */
export const modelStats = { requested: [] as string[], loaded: [] as string[], failed: [] as string[], off: OFF };

/** The model's scene (one shared copy per name: clone it for a second instance). Null if it can't load. */
export function loadModel(name: ModelName): Promise<THREE.Group | null> {
  let p = cache.get(name);
  if (!p && OFF) cache.set(name, (p = Promise.resolve(null)));
  if (!p) {
    modelStats.requested.push(name);
    p = loader
      .loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`)
      .then((g) => {
        prepare(g.scene, !TRUE_METAL.has(name));
        g.scene.animations = g.animations; // B16e: the rifle's clips travel with its scene
        ready.set(name, g.scene);
        modelStats.loaded.push(name);
        return g.scene;
      })
      .catch((e: unknown) => {
        modelStats.failed.push(name);
        console.warn(`model ${name} failed to load; keeping the placeholder`, e);
        return null;
      });
    cache.set(name, p);
  }
  return p;
}

/**
 * Make the files' materials read in our lights. Several guns are fully metallic with nothing to reflect
 * (they render black without a reflection map, which Low quality and the viewmodel scene don't have):
 * cap metalness at 0.45 and give plain white untextured metal a steel grey. Logged in CREDITS.md as a change.
 */
function prepare(root: THREE.Object3D, capMetal = true): void {
  root.traverse((o) => {
    if (!capMetal) return;
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const s = m as THREE.MeshStandardMaterial;
      if (!s.isMeshStandardMaterial) continue;
      if (s.metalness > 0.45) {
        if (!s.map && s.color.r > 0.9 && s.color.g > 0.9 && s.color.b > 0.9) s.color.setHex(0x40454c);
        s.metalness = 0.45;
        s.roughness = Math.max(0.5, Math.min(s.roughness, 0.7));
      }
    }
  });
  root.updateMatrixWorld(true);
}

/** The model if it has already loaded (for meshes built later, such as a new carrier's pack), else null. */
export function readyModel(name: ModelName): THREE.Group | null {
  return ready.get(name) ?? null;
}

/**
 * A copy of a loaded model fitted into `size` (x, y, z m) with its bottom centre at the returned group's origin
 * (see propFit). Geometry and materials are shared with the original: clone a material before changing it.
 */
export function fittedCopy(src: THREE.Object3D, size: [number, number, number], uniform: boolean): THREE.Group {
  const f = propFit(boundsOf(src), size, uniform);
  const inner = src.clone(true);
  inner.position.set(...f.position);
  inner.scale.set(...f.scale);
  const holder = new THREE.Group();
  holder.add(inner);
  return holder;
}

/** An axis-aligned box as plain numbers (pure helpers below stay testable without three). */
export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * Place a gun model that lies along +X (muzzle at +X, up +Y, as all five files do) into viewmodel space,
 * where the barrel points -Z: turned 90° about Y, so (x, y, z) → s·(z, y, -x) + position.
 * `barrelY` is the model's barrel height at the muzzle. The result puts the muzzle at (0, muzzleY, muzzleZ),
 * the gun `length` long, centred left-right. `top` is the model's top in viewmodel space (the aim line).
 */
export function gunFit(b: Bounds, barrelY: number, target: { length: number; muzzleZ: number; muzzleY: number }): { scale: number; position: [number, number, number]; top: number; rearZ: number } {
  const s = target.length / (b.max[0] - b.min[0]);
  const cz = (b.min[2] + b.max[2]) / 2;
  const position: [number, number, number] = [-s * cz, target.muzzleY - s * barrelY, target.muzzleZ + s * b.max[0]];
  return { scale: s, position, top: s * b.max[1] + position[1], rearZ: -s * b.min[0] + position[2] };
}

/**
 * Fit a prop so its bounding box fills `size` (x, y, z, metres) with its bottom centre at the origin.
 * `uniform`: one scale for all axes, the largest that fits (keeps proportions). Otherwise each axis stretches.
 */
export function propFit(b: Bounds, size: [number, number, number], uniform: boolean): { scale: [number, number, number]; position: [number, number, number] } {
  const ext = [0, 1, 2].map((i) => Math.max(1e-9, b.max[i]! - b.min[i]!));
  let sc = [size[0] / ext[0]!, size[1] / ext[1]!, size[2] / ext[2]!];
  if (uniform) {
    const u = Math.min(...sc);
    sc = [u, u, u];
  }
  const position: [number, number, number] = [-sc[0]! * (b.min[0] + b.max[0]) / 2, -sc[1]! * b.min[1], -sc[2]! * (b.min[2] + b.max[2]) / 2];
  return { scale: sc as [number, number, number], position };
}

/** World-space bounds of a model as posed (skinned meshes included). */
export function boundsOf(root: THREE.Object3D): Bounds {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  return { min: box.min.toArray(), max: box.max.toArray() };
}

/** The mean height of the vertices in the front `frac` of a gun lying along +X: its barrel line at the muzzle. */
export function barrelHeight(root: THREE.Object3D, b: Bounds, frac = 0.03): number {
  const x0 = b.max[0] - (b.max[0] - b.min[0]) * frac;
  const v = new THREE.Vector3();
  let sum = 0;
  let n = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      mesh.getVertexPosition(i, v);
      v.applyMatrix4(mesh.matrixWorld);
      if (v.x >= x0) {
        sum += v.y;
        n++;
      }
    }
  });
  return n ? sum / n : (b.min[1] + b.max[1]) / 2;
}
