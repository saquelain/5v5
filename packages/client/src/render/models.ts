import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/*
  B16d: the user's models (packages/client/public/models, credits in CREDITS.md beside them).
  Each file is fetched once, on the main thread (GLTFLoader's WebP textures need the DOM), and the game keeps
  drawing its box placeholders until a model arrives, or for good if it fails. Nothing waits on a model.
*/

/** B16e/B16f: the five guns are the user's gun packs, each with its spent case and (not the shotgun) its magazine. */
const GUN_FILES = [
  "rifle", "rifle-magazine", "rifle-case", "smg", "smg-magazine", "smg-case", "pistol", "pistol-magazine", "pistol-case",
  "sniper", "sniper-magazine", "sniper-case", "shotgun", "shotgun-shell",
] as const;
/** B10b: the user's operator pack, friends blue and enemies tan, and a light copy of the rifle for their hands. */
export const OPERATOR_FILES = ["operator-blue", "operator-tan", "rifle-3p"] as const;
/** B10c: the user's character packs (same skeleton and clips as the operator); each loads once a body wears it. */
export const CHARACTER_FILES = ["ghost", "spectre", "wraith"] as const;
/** B16h: the user's first-person arms (yours: your character's) and one animation file per gun type. */
export const ARMS_FILES = ["arms-operator-blue", "arms-ghost", "arms-spectre", "arms-wraith"] as const;
export const ARM_ANIM_FILES = ["anim-ar", "anim-smg", "anim-sniper", "anim-shotgun", "anim-pistol"] as const;
/** B14b: the user's DEAD CITY props (loaded only on that map). */
export const PROP_FILES = ["prop-stall", "prop-counter-long", "prop-kiosk", "prop-wagon", "prop-handcart", "prop-crates-tall", "prop-crates-plaza", "prop-crate", "prop-barrels", "prop-well", "prop-palm", "prop-watertank", "prop-sandbags"] as const;
export type ModelName = (typeof PROP_FILES)[number] | (typeof GUN_FILES)[number] | (typeof OPERATOR_FILES)[number] | (typeof CHARACTER_FILES)[number] | (typeof ARMS_FILES)[number] | (typeof ARM_ANIM_FILES)[number] | "datacore" | "terminal" | "blastdoor";

/**
 * B16e: models drawn with their real PBR metal: the viewmodel scene has a reflection map (Viewmodel.setEnvironment),
 * which the user's gun packs ask for ("without an environment map it looks black").
 */
const TRUE_METAL: ReadonlySet<ModelName> = new Set(GUN_FILES);

/** B16f: the gun packs' meshes are meshopt-compressed (EXT_meshopt_compression, about 40% smaller). */
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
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
        g.scene.animations = g.animations; // B16e: a gun's clips travel with its scene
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

/**
 * B16g: the body clips ship once, in `operator-blue.glb` (every match loads it). The other operator and character
 * files carry only their own tracks (GHOST's coat, WRAITH's scarf, a few hip moves that differ): each clip is the
 * blue one with those laid over it, matched by track name (the same 52 bone names in every pack). Null until the
 * blue file is in.
 */
const withShared = new WeakMap<THREE.Object3D, THREE.AnimationClip[]>();
export function bodyClips(src: THREE.Object3D): THREE.AnimationClip[] | null {
  const base = ready.get("operator-blue");
  if (!base) return null;
  if (src === base) return base.animations;
  let out = withShared.get(src);
  if (!out) {
    out = mergeClips(base.animations, src.animations);
    withShared.set(src, out);
  }
  return out;
}
/** Each shared clip with a file's own tracks of the same clip laid over it (by track name). Tested. */
export function mergeClips(shared: THREE.AnimationClip[], own: THREE.AnimationClip[]): THREE.AnimationClip[] {
  return shared.map((c) => {
    const o = own.find((a) => a.name === c.name);
    if (!o) return c;
    const mine = new Set(o.tracks.map((t) => t.name));
    return new THREE.AnimationClip(c.name, c.duration, [...c.tracks.filter((t) => !mine.has(t.name)), ...o.tracks]);
  });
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
