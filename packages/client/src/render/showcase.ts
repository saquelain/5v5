import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { CharacterId } from "@echo/shared";
import { bodyClips, loadModel, readyModel, type ModelName } from "./models";
import { lookFor, type Look } from "./operatorAnim";

/**
 * B10b: your operator on the menu (GDD §6), turning slowly beside the panel. It stands in the viewmodel's scene
 * (its own studio lights and reflection map, drawn over the world), so the drifting backdrop camera can never
 * put a wall through it or leave it in the dark. The blue outfit: yours (the user's pick: your squad wears blue).
 * B10c: the character picked on the menu, in its own pack (its file loads when picked; the last one stays till then).
 */
export class Showcase {
  private readonly group = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private t = 0;
  /** The look on show (test hook), and its model. */
  look: Look | null = null;
  private model: THREE.Object3D | null = null;
  /** Shown this frame (test hook). */
  shown = false;

  constructor(scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera) {
    this.group.visible = false;
    scene.add(this.group);
  }

  get ready(): boolean {
    return this.mixer !== null;
  }

  /** Put `want` on show once its file (and the rifle) is in; until then the last look stays. */
  private build(want: Look): void {
    const src = readyModel(want as ModelName);
    if (!src) {
      void loadModel(want as ModelName);
      return;
    }
    const clips = bodyClips(src); // B16g: the shared clips come with the blue file
    if (!clips) return;
    const op = cloneSkinned(src);
    op.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.frustumCulled = false;
    });
    const gun = readyModel("rifle-3p");
    const hand = op.getObjectByName("WeaponR");
    if (gun && hand) {
      const g = gun.clone(true);
      g.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const m = (mesh.material as THREE.MeshStandardMaterial).clone();
        m.flatShading = true;
        m.vertexColors = true;
        mesh.material = m;
      });
      hand.updateWorldMatrix(true, false);
      g.scale.setScalar(1 / (new THREE.Vector3().setFromMatrixScale(hand.matrixWorld).x || 1));
      hand.add(g);
    } else if (!gun) return; // wait for the rifle too: a showcase without its gun would pop it in later
    if (this.model) this.group.remove(this.model);
    this.model = op;
    this.look = want;
    this.mixer = new THREE.AnimationMixer(op);
    const idle = THREE.AnimationClip.findByName(clips, "RifleIdle");
    if (idle) this.mixer.clipAction(idle).play();
    this.group.add(op);
  }

  /** `on`: the menu is up; `picked`: the character picked. Wide screens only: on a narrow one the panel needs the room. */
  update(dt: number, on: boolean, picked: CharacterId = "operative"): void {
    const want = lookFor(picked, 0, 0);
    if (on && this.look !== want) this.build(want);
    this.shown = on && this.mixer !== null && this.camera.aspect >= 1.2;
    this.group.visible = this.shown;
    if (!this.shown) return;
    this.t += dt;
    // 4 m out, in the right part of the screen, the feet clear of the challenges card (bottom right)
    const d = 4;
    const halfW = d * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect;
    this.group.position.set(halfW * 0.47, -0.9, -d);
    this.group.rotation.y = -0.6 + this.t * 0.35; // a slow turn, starting three-quarters to the camera
    this.mixer!.update(dt);
  }
}
