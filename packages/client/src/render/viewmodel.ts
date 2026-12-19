import * as THREE from "three";
import { WEAPONS, type GunState, type WeaponId } from "@echo/shared";

/*
  First-person weapon models, built from boxes (no downloads). Rendered in their own scene with
  their own camera after the world, so they never clip into walls and keep a stable FOV.
*/

const DARK = new THREE.MeshLambertMaterial({ color: 0x343b44 });
const MID = new THREE.MeshLambertMaterial({ color: 0x56606c });
const GRIP = new THREE.MeshLambertMaterial({ color: 0x1a1c1f });
const ACCENT = new THREE.MeshBasicMaterial({ color: 0x3ff2dc });
const WOOD = new THREE.MeshLambertMaterial({ color: 0x5a4632 });

function part(g: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material): void {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  g.add(mesh);
}

interface Model {
  group: THREE.Group;
  muzzle: THREE.Vector3; // local
  sightY: number; // local height of the sight line
}

function build(id: WeaponId): Model {
  const g = new THREE.Group();
  switch (id) {
    case "carbine":
      part(g, 0.055, 0.075, 0.42, 0, 0, -0.05, DARK); // receiver
      part(g, 0.03, 0.03, 0.26, 0, 0.012, -0.38, MID); // barrel shroud
      part(g, 0.045, 0.11, 0.06, 0, -0.08, -0.02, GRIP); // magazine
      part(g, 0.035, 0.09, 0.05, 0, -0.07, 0.11, GRIP); // pistol grip
      part(g, 0.045, 0.06, 0.18, 0, -0.005, 0.24, MID); // stock
      part(g, 0.03, 0.035, 0.07, 0, 0.055, -0.02, DARK); // optic
      part(g, 0.008, 0.008, 0.2, 0.029, 0.01, -0.1, ACCENT); // echo-tech strip
      return { group: g, muzzle: new THREE.Vector3(0, 0.012, -0.52), sightY: 0.075 };
    case "wasp":
      part(g, 0.06, 0.08, 0.3, 0, 0, -0.02, MID);
      part(g, 0.035, 0.035, 0.12, 0, 0.012, -0.22, DARK);
      part(g, 0.04, 0.16, 0.045, 0, -0.1, -0.06, GRIP); // long stick mag
      part(g, 0.035, 0.09, 0.05, 0, -0.07, 0.08, GRIP);
      part(g, 0.02, 0.02, 0.14, 0, 0.0, 0.2, DARK); // wire stock
      part(g, 0.008, 0.03, 0.02, 0, 0.05, -0.1, ACCENT); // front post
      return { group: g, muzzle: new THREE.Vector3(0, 0.012, -0.29), sightY: 0.06 };
    case "breacher":
      part(g, 0.06, 0.08, 0.34, 0, 0, 0.0, DARK);
      part(g, 0.04, 0.04, 0.4, 0, 0.018, -0.34, MID); // barrel
      part(g, 0.05, 0.045, 0.16, 0, -0.03, -0.3, WOOD); // pump
      part(g, 0.035, 0.09, 0.05, 0, -0.07, 0.12, GRIP);
      part(g, 0.05, 0.07, 0.2, 0, -0.01, 0.27, WOOD);
      part(g, 0.012, 0.012, 0.012, 0, 0.045, -0.52, ACCENT); // bead sight
      return { group: g, muzzle: new THREE.Vector3(0, 0.018, -0.55), sightY: 0.05 };
    case "sidewinder":
      part(g, 0.035, 0.045, 0.19, 0, 0.0, -0.04, MID); // slide
      part(g, 0.03, 0.1, 0.045, 0, -0.065, 0.03, GRIP); // grip
      part(g, 0.006, 0.012, 0.01, 0, 0.028, -0.12, ACCENT); // front sight
      return { group: g, muzzle: new THREE.Vector3(0, 0.005, -0.14), sightY: 0.032 };
  }
}

const HIP = new THREE.Vector3(0.16, -0.155, -0.38);

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  private readonly models = new Map<WeaponId, Model>();
  private readonly rig = new THREE.Group();
  private current: Model | null = null;
  private readonly flash: THREE.Mesh;
  private flashT = 0;
  private kick = 0;
  private kickVel = 0;
  private swayX = 0;
  private swayY = 0;
  private sprint = 0;

  constructor() {
    this.scene.add(new THREE.HemisphereLight(0xc8d6ea, 0x22201c, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(0.5, 1, 0.3);
    this.scene.add(key);
    this.scene.add(this.rig);
    for (const id of Object.keys(WEAPONS) as WeaponId[]) {
      const m = build(id);
      m.group.visible = false;
      this.rig.add(m.group);
      this.models.set(id, m);
    }
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), flashMat);
    this.flash.visible = false;
    this.scene.add(this.flash);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  fire(id: WeaponId): void {
    this.kickVel += id === "breacher" ? 9 : id === "sidewinder" ? 5 : 3.2;
    this.flashT = 0.045;
    this.flash.rotation.z = Math.random() * Math.PI;
    const s = id === "breacher" ? 1.8 : id === "wasp" ? 0.8 : 1;
    this.flash.scale.setScalar(s * (0.8 + Math.random() * 0.4));
  }

  /** Muzzle position in camera space (for tracers). */
  muzzleCameraSpace(out: THREE.Vector3): THREE.Vector3 {
    if (!this.current) return out.set(0.15, -0.12, -0.6);
    return out.copy(this.current.muzzle).applyMatrix4(this.current.group.matrixWorld);
  }

  update(dt: number, gun: GunState, opts: { lookDX: number; lookDY: number; speed: number; sprinting: boolean; onGround: boolean; bob: number }): void {
    const id = gun.loadout[gun.slot];
    const model = this.models.get(id)!;
    if (model !== this.current) {
      if (this.current) this.current.group.visible = false;
      model.group.visible = true;
      this.current = model;
    }
    const def = WEAPONS[id];

    // Recoil kick spring: semi-implicit Euler in small substeps, so it stays stable even at very low FPS.
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let k = 0; k < n; k++) {
      this.kickVel += (-this.kick * 220 - this.kickVel * 22) * h;
      this.kick += this.kickVel * h;
    }

    this.swayX += (-opts.lookDX * 0.0009 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (opts.lookDY * 0.0009 - this.swayY) * Math.min(1, dt * 10);
    this.sprint += ((opts.sprinting ? 1 : 0) - this.sprint) * Math.min(1, dt * 10);

    const ads = gun.ads * gun.ads * (3 - 2 * gun.ads); // smoothstep
    const adsPos = new THREE.Vector3(0, -model.sightY, -0.26);
    const pos = HIP.clone().lerp(adsPos, ads);

    // switching: raise from below. Reloading: dip and roll.
    const raise = def.draw > 0 ? gun.switchT / def.draw : 0;
    let reloadDip = 0;
    if (gun.reload > 0) {
      const p = def.shellReload ? 0.5 : 1 - gun.reload / def.reload;
      reloadDip = def.shellReload ? 0.35 : Math.sin(Math.min(1, Math.max(0, p)) * Math.PI);
    }
    const bobAmt = (1 - ads * 0.85) * Math.min(1, opts.speed / 5);
    pos.x += this.swayX * (1 - ads * 0.7) + Math.cos(opts.bob) * 0.006 * bobAmt;
    pos.y += this.swayY * (1 - ads * 0.7) - raise * 0.25 - reloadDip * 0.08 + Math.abs(Math.sin(opts.bob)) * 0.008 * bobAmt - this.sprint * 0.04;
    pos.z += this.kick * 0.06;

    this.rig.position.copy(pos);
    this.rig.rotation.set(this.kick * 0.5 - raise * 0.6 - reloadDip * 0.5 - this.sprint * 0.25, this.sprint * 0.6, reloadDip * 0.4 + this.sprint * 0.2);
    this.rig.updateMatrixWorld(true);

    // muzzle flash
    this.flashT -= dt;
    this.flash.visible = this.flashT > 0;
    if (this.flash.visible) {
      const mz = this.muzzleCameraSpace(new THREE.Vector3());
      this.flash.position.copy(mz);
      this.flash.position.z -= 0.03;
    }
  }
}
