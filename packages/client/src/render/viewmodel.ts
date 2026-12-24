import * as THREE from "three";
import { WEAPONS, reloadTime, type GunState, type WeaponId } from "@echo/shared";
import { barrelHeight, boundsOf, gunFit, loadModel, type ModelName } from "./models";
import { CLIP_LENGTH, MAG_DROP_AT, clipCues, clipSpeed, droppedTrack, fireClip, reloadClip, type RifleClip, type RifleSound } from "./rifle";

/*
  First-person weapons. Rendered in their own scene with their own camera after the world, so they never clip
  into walls and keep a stable FOV. B16d: the user's gun models replace the box placeholders as each one loads
  (the boxes stay if one fails). Each model is fitted to its gun's length with its muzzle where the box gun's
  was, so flashes, tracers and casings line up with either.
  B16e: the carbine is the user's animated rifle (render/rifle.ts): placed by its own markers (Muzzle on the box
  gun's muzzle, SightEye on the eye when aiming, CaseEject for casings), its clips played on shots and reloads.
*/

/** B16d: which file is which gun (in game the guns keep our own names), and each one's length in metres. */
const GUN_MODELS: Record<Exclude<WeaponId, "carbine">, { file: ModelName; length: number }> = {
  wasp: { file: "smg", length: 0.4 },
  breacher: { file: "shotgun", length: 0.92 },
  sidewinder: { file: "pistol", length: 0.2 },
  longline: { file: "sniper", length: 1.12 },
};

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
  eject: THREE.Vector3; // local: where spent casings fly out (B16b)
  /** B16d: the user's model is in (the boxes are hidden). */
  real?: boolean;
  /** B16e: the eye when aiming down the sights (local), if the model marks it; else the sight line `sightY`. */
  adsEye?: THREE.Vector3;
  /** B16e: an animated model (the rifle). */
  rig?: Rig;
}

/** B16e: an animated gun: its clips, the pose to go back to, and what its casings look like. */
interface Rig {
  mixer: THREE.AnimationMixer;
  actions: Map<RifleClip, THREE.AnimationAction>;
  rest: { o: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[];
  caseGeo?: THREE.BufferGeometry;
  caseMat?: THREE.Material;
  playing: RifleClip | null;
}

/** B16e: something the rifle's clips do at a set time: a sound, or the old magazine leaving the gun. */
export type GunCue = RifleSound | "mag-drop";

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
      return { group: g, muzzle: new THREE.Vector3(0, 0.012, -0.52), sightY: 0.075, eject: new THREE.Vector3(0.03, 0.02, -0.06) };
    case "wasp":
      part(g, 0.06, 0.08, 0.3, 0, 0, -0.02, MID);
      part(g, 0.035, 0.035, 0.12, 0, 0.012, -0.22, DARK);
      part(g, 0.04, 0.16, 0.045, 0, -0.1, -0.06, GRIP); // long stick mag
      part(g, 0.035, 0.09, 0.05, 0, -0.07, 0.08, GRIP);
      part(g, 0.02, 0.02, 0.14, 0, 0.0, 0.2, DARK); // wire stock
      part(g, 0.008, 0.03, 0.02, 0, 0.05, -0.1, ACCENT); // front post
      return { group: g, muzzle: new THREE.Vector3(0, 0.012, -0.29), sightY: 0.06, eject: new THREE.Vector3(0.032, 0.02, -0.04) };
    case "breacher":
      part(g, 0.06, 0.08, 0.34, 0, 0, 0.0, DARK);
      part(g, 0.04, 0.04, 0.4, 0, 0.018, -0.34, MID); // barrel
      part(g, 0.05, 0.045, 0.16, 0, -0.03, -0.3, WOOD); // pump
      part(g, 0.035, 0.09, 0.05, 0, -0.07, 0.12, GRIP);
      part(g, 0.05, 0.07, 0.2, 0, -0.01, 0.27, WOOD);
      part(g, 0.012, 0.012, 0.012, 0, 0.045, -0.52, ACCENT); // bead sight
      return { group: g, muzzle: new THREE.Vector3(0, 0.018, -0.55), sightY: 0.05, eject: new THREE.Vector3(0.032, 0.015, -0.02) };
    case "sidewinder":
      part(g, 0.035, 0.045, 0.19, 0, 0.0, -0.04, MID); // slide
      part(g, 0.03, 0.1, 0.045, 0, -0.065, 0.03, GRIP); // grip
      part(g, 0.006, 0.012, 0.01, 0, 0.028, -0.12, ACCENT); // front sight
      return { group: g, muzzle: new THREE.Vector3(0, 0.005, -0.14), sightY: 0.032, eject: new THREE.Vector3(0.02, 0.02, -0.04) };
    case "longline": // B11a placeholder: long barrel, big scope, bolt handle
      part(g, 0.055, 0.075, 0.46, 0, 0, -0.02, DARK); // receiver
      part(g, 0.028, 0.028, 0.5, 0, 0.012, -0.5, MID); // barrel
      part(g, 0.045, 0.045, 0.06, 0, 0.012, -0.76, DARK); // muzzle brake
      part(g, 0.05, 0.05, 0.24, 0, 0.085, -0.04, GRIP); // scope tube
      part(g, 0.06, 0.06, 0.03, 0, 0.085, -0.17, DARK); // objective bell
      part(g, 0.045, 0.06, 0.05, 0, -0.07, -0.02, GRIP); // magazine
      part(g, 0.035, 0.09, 0.05, 0, -0.07, 0.13, GRIP); // grip
      part(g, 0.05, 0.08, 0.24, 0, -0.01, 0.3, WOOD); // stock
      part(g, 0.05, 0.012, 0.012, 0.045, 0.02, 0.06, MID); // bolt handle
      part(g, 0.008, 0.008, 0.22, 0.03, 0.01, -0.12, ACCENT); // echo-tech strip
      return { group: g, muzzle: new THREE.Vector3(0, 0.012, -0.8), sightY: 0.085, eject: new THREE.Vector3(0.035, 0.03, -0.02) };
  }
}

const HIP = new THREE.Vector3(0.16, -0.155, -0.38);

/** B16b: a muzzle-flash star (white-hot core, uneven spikes), drawn once; `long` stretches it into a side flame. */
function flashTexture(long: boolean): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.translate(64, 64);
  if (long) g.scale(1, 0.35);
  const spikes = long ? 3 : 7;
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2 + (long ? 0 : Math.random() * 0.4);
    const len = long ? 62 : 34 + Math.random() * 28;
    const grad = g.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    grad.addColorStop(0, "rgba(255,240,200,0.9)");
    grad.addColorStop(1, "rgba(255,150,40,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(Math.cos(a + 0.22) * 8, Math.sin(a + 0.22) * 8);
    g.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    g.lineTo(Math.cos(a - 0.22) * 8, Math.sin(a - 0.22) * 8);
    g.fill();
  }
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 26);
  core.addColorStop(0, "rgba(255,255,255,1)");
  core.addColorStop(0.4, "rgba(255,220,150,0.8)");
  core.addColorStop(1, "rgba(255,140,40,0)");
  g.fillStyle = core;
  g.beginPath();
  g.arc(0, 0, 26, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Spent casings (B16b): brass for bullets, red for shotgun shells. */
const BRASS = new THREE.MeshLambertMaterial({ color: 0xc9a043, emissive: 0x2a1e06 });
const SHELL = new THREE.MeshLambertMaterial({ color: 0xa8281e, emissive: 0x200404 });

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  private readonly models = new Map<WeaponId, Model>();
  private readonly rig = new THREE.Group();
  private current: Model | null = null;
  private readonly flash: THREE.Mesh;
  private readonly flame: THREE.Group;
  /** B16e: flash images from the rifle pack in use (tests). */
  flashImages = 0;
  /** B16e: the rifle's timed sounds and magazine drop, in seconds from now; cleared when the gun is put away. */
  private cues: { cue: GunCue; t: number }[] = [];
  private caseSoundT = 0;
  /** B16e: called when a cue comes due (main plays the sound or drops the magazine). */
  onCue: ((cue: GunCue) => void) | null = null;
  /** B16e: clips started, by name (tests). */
  readonly clipsPlayed: Partial<Record<RifleClip, number>> = {};
  private readonly flashLight = new THREE.PointLight(0xffb060, 0, 1.2, 1.5);
  private flashT = 0;
  private readonly casings: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; life: number }[] = [];
  private casingNext = 0;
  private readonly casingGeo = new THREE.BoxGeometry(0.006, 0.006, 0.018);
  private readonly shellGeo = new THREE.BoxGeometry(0.012, 0.012, 0.032);
  casingsOut = 0;
  /** Frames that had a shot, and how many of them drew the flash (tests: every one must). */
  shotFrames = 0;
  flashFrames = 0;
  private firedSinceUpdate = false;
  private kick = 0;
  private kickVel = 0;
  private swayX = 0;
  private swayY = 0;
  private sprint = 0;

  /** `daylight`: brighter fill and key, so a dark gun shows its detail against a lit yard. */
  constructor(daylight = false) {
    this.scene.add(new THREE.HemisphereLight(0xc8d6ea, daylight ? 0x4a4640 : 0x22201c, daylight ? 3.6 : 2.2));
    const key = new THREE.DirectionalLight(0xffffff, daylight ? 2.6 : 1.4);
    key.position.set(0.5, 1, 0.3);
    this.scene.add(key);
    this.scene.add(this.rig);
    for (const id of Object.keys(WEAPONS) as WeaponId[]) {
      const m = build(id);
      m.group.visible = false;
      this.rig.add(m.group);
      this.models.set(id, m);
      if (id === "carbine") void this.loadRifle(m);
      else void this.loadGun(id, m);
    }
    // B16b: a star facing the camera plus a long flame seen from the side; HDR colour so the High look blooms it
    const flashMat = (long: boolean): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ map: flashTexture(long), color: new THREE.Color(3, 2.6, 2.1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), flashMat(false));
    this.flash.visible = false;
    this.scene.add(this.flash);
    // B16e: three flame planes in a star round the barrel (the rifle pack's advice), base at the muzzle
    const flameMat = flashMat(true);
    this.flame = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const arm = new THREE.Group();
      arm.rotation.z = (k * Math.PI) / 3;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.15), flameMat);
      plane.rotation.y = Math.PI / 2; // edge-on to the barrel: the texture's left edge (its base) toward the camera
      plane.position.z = -0.15;
      arm.add(plane);
      this.flame.add(arm);
    }
    this.flame.visible = false;
    this.scene.add(this.flame);
    // B16e: the pack's flash images replace the drawn ones once they load (the drawn ones stay if they fail)
    const tl = new THREE.TextureLoader();
    const swap = (file: string, mat: THREE.MeshBasicMaterial): void => {
      tl.load(`${import.meta.env.BASE_URL}fx/${file}`, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        mat.map = t;
        mat.needsUpdate = true;
        this.flashImages++;
      });
    };
    swap("muzzle-star.png", this.flash.material as THREE.MeshBasicMaterial);
    swap("muzzle-flash.png", flameMat);
    this.scene.add(this.flashLight);
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(this.casingGeo, BRASS);
      mesh.visible = false;
      this.scene.add(mesh);
      this.casings.push({ mesh, v: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
  }

  /** B16d: swap a gun's boxes for the user's model once it loads. */
  private async loadGun(id: Exclude<WeaponId, "carbine">, m: Model): Promise<void> {
    const spec = GUN_MODELS[id];
    const scene = await loadModel(spec.file);
    if (!scene) return;
    const b = boundsOf(scene);
    const fit = gunFit(b, barrelHeight(scene, b), { length: spec.length, muzzleZ: m.muzzle.z, muzzleY: m.muzzle.y });
    const holder = new THREE.Group();
    holder.position.set(...fit.position);
    holder.rotation.y = Math.PI / 2;
    holder.scale.setScalar(fit.scale);
    holder.add(scene);
    scene.traverse((o) => {
      o.frustumCulled = false; // skinned parts keep their file-scale bounds: never cull them in this tiny scene
    });
    for (const c of m.group.children) c.visible = false;
    m.group.add(holder);
    m.sightY = fit.top;
    m.real = true;
  }

  /**
   * B16e: the rifle. The file is in metres along +Z (zero at the grip): turn it to face -Z and put its Muzzle marker
   * on the box gun's muzzle, so flashes, tracers and casings come from the same place. Its clips lose the tracks
   * the game does itself (render/rifle.ts) and play in place.
   */
  private async loadRifle(m: Model): Promise<void> {
    // the magazine is for the one that falls out on a reload (render/drops.ts reads it when it's needed)
    const [scene, kase] = await Promise.all([loadModel("rifle"), loadModel("rifle-case"), loadModel("rifle-magazine")]);
    if (!scene) return;
    const holder = new THREE.Group();
    holder.rotation.y = Math.PI;
    holder.add(scene);
    m.group.add(holder);
    const at = (name: string): THREE.Vector3 | null => {
      const o = scene.getObjectByName(name);
      if (!o) return null;
      m.group.updateMatrixWorld(true);
      return m.group.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
    };
    const muzzle = at("Muzzle");
    if (!muzzle) {
      m.group.remove(holder);
      console.warn("rifle model has no Muzzle marker; keeping the placeholder");
      return;
    }
    holder.position.copy(m.muzzle).sub(muzzle);
    m.eject = at("CaseEject") ?? m.eject;
    m.adsEye = at("SightEye") ?? undefined;
    scene.traverse((o) => {
      o.frustumCulled = false;
    });
    const mixer = new THREE.AnimationMixer(scene);
    const actions = new Map<RifleClip, THREE.AnimationAction>();
    const animated = new Set<string>();
    for (const name of Object.keys(CLIP_LENGTH) as RifleClip[]) {
      const src = THREE.AnimationClip.findByName(scene.animations, name);
      if (!src) continue;
      const tracks = src.tracks.filter((t) => !droppedTrack(t.name));
      for (const t of tracks) animated.add(t.name.slice(0, t.name.lastIndexOf(".")));
      const a = mixer.clipAction(new THREE.AnimationClip(name, src.duration, tracks));
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true; // the README: play once and keep the last frame
      actions.set(name, a);
    }
    const rest = [...animated].flatMap((n) => {
      const o = scene.getObjectByName(n);
      return o ? [{ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }] : [];
    });
    let caseGeo: THREE.BufferGeometry | undefined;
    let caseMat: THREE.Material | undefined;
    kase?.updateMatrixWorld(true);
    kase?.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !caseGeo) {
        // the compressed file keeps its size on the node (quantized vertices): bake it in, and spin round the middle
        caseGeo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).center();
        caseMat = mesh.material as THREE.Material;
      }
    });
    m.rig = { mixer, actions, rest, caseGeo, caseMat, playing: null };
    for (const c of m.group.children) if (c !== holder) c.visible = false;
    m.real = true;
  }

  /** B16e: a reflection map for the guns' metal (the rifle is real PBR metal: without one it renders black). */
  setEnvironment(t: THREE.Texture): void {
    this.scene.environment = t;
    this.scene.environmentIntensity = 0.45; // a white studio room at full strength turns the sight into chrome
  }

  /** B16e: play one of the rifle's clips at `speed`, with its sounds. */
  private play(m: Model, clip: RifleClip, speed: number): void {
    const rig = m.rig;
    const a = rig?.actions.get(clip);
    if (!rig || !a) return;
    rig.mixer.stopAllAction();
    a.reset();
    a.timeScale = speed;
    a.play();
    rig.playing = clip;
    this.clipsPlayed[clip] = (this.clipsPlayed[clip] ?? 0) + 1;
    for (const c of clipCues(clip, speed)) this.cues.push({ cue: c.sound, t: c.at });
  }

  /** B16e: back to the file's pose (bolt forward, magazine in), and no pending cues: the gun was put away. */
  private putAway(m: Model): void {
    this.cues = [];
    const rig = m.rig;
    if (!rig) return;
    rig.mixer.stopAllAction();
    for (const r of rig.rest) {
      r.o.position.copy(r.p);
      r.o.quaternion.copy(r.q);
      r.o.scale.copy(r.s);
    }
    rig.playing = null;
  }

  /** B16e: the held gun is animated (its own reload and dry-fire sounds play from cues, not the drawn ones). */
  animated(id: WeaponId): boolean {
    return !!this.models.get(id)?.rig;
  }

  /** B16e: a reload started with `magLeft` rounds in, lasting `seconds` (the game's time for it). */
  reloadStart(id: WeaponId, magLeft: number, seconds: number): void {
    const m = this.models.get(id);
    if (!m?.rig || m !== this.current) return;
    const clip = reloadClip(magLeft);
    const speed = clipSpeed(clip, seconds);
    this.play(m, clip, speed);
    this.cues.push({ cue: "mag-drop", t: MAG_DROP_AT / speed });
  }

  /** B16e: the trigger on an empty gun. With rounds in reserve a reload starts on the same tick and takes over. */
  dryFire(id: WeaponId): void {
    const m = this.models.get(id);
    if (m?.rig && m === this.current) this.play(m, "DryFire", 1);
  }

  /** B16d: the guns now drawn with the user's models (for the smoke test). */
  get realGuns(): WeaponId[] {
    return [...this.models].filter(([, m]) => m.real).map(([id]) => id);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** A shot from the held gun; `magLeft` is what is left in the magazine after it (B16e: the rifle's last round). */
  fire(id: WeaponId, magLeft = 1): void {
    const m = this.models.get(id);
    if (m?.rig && m === this.current) this.play(m, fireClip(magLeft), 1);
    this.kickVel += id === "breacher" ? 9 : id === "sidewinder" ? 5 : 3.2;
    this.flashT = 0.045;
    this.flash.rotation.z = Math.random() * Math.PI;
    const s = id === "breacher" ? 1.8 : id === "wasp" ? 0.8 : 1;
    this.flash.scale.setScalar(s * (0.8 + Math.random() * 0.4));
    this.flame.scale.set(s, s, s * (0.8 + Math.random() * 0.5)); // longer or shorter along the barrel
    this.flame.rotation.z = Math.random() * Math.PI;
    this.flashLight.intensity = 0.6 * s;
    this.firedSinceUpdate = true;
    this.ejectCasing(id);
  }

  /** A spent casing flies out to the right and up, spinning, and falls out of view. */
  private ejectCasing(id: WeaponId): void {
    const m = this.current;
    if (!m) return;
    const c = this.casings[this.casingNext]!;
    this.casingNext = (this.casingNext + 1) % this.casings.length;
    const shell = id === "breacher";
    const rig = m.rig;
    c.mesh.geometry = rig?.caseGeo ?? (shell ? this.shellGeo : this.casingGeo);
    c.mesh.material = rig?.caseMat ?? (shell ? SHELL : BRASS);
    // B16e: the rifle's cases are heard landing, a moment later (at most one every 0.2 s, or full auto is a rattle)
    if (rig && this.caseSoundT <= 0) {
      this.cues.push({ cue: "case-hits-ground", t: 0.45 + Math.random() * 0.15 });
      this.caseSoundT = 0.2;
    }
    c.mesh.position.copy(m.eject).applyMatrix4(m.group.matrixWorld);
    c.mesh.rotation.set(0, Math.random(), 0);
    c.v.set(0.9 + Math.random() * 0.5, 0.8 + Math.random() * 0.5, 0.15 + Math.random() * 0.2);
    c.spin.set(Math.random() * 30, Math.random() * 20, Math.random() * 30);
    c.life = 0.7;
    c.mesh.visible = true;
    this.casingsOut++;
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
      if (this.current) {
        this.putAway(this.current);
        this.current.group.visible = false;
      }
      model.group.visible = true;
      this.current = model;
    }
    const def = WEAPONS[id];
    // B16e: the rifle's clips and their timed cues
    if (model.rig) {
      // a reload that ended or was cut short by the authority (ammo in, or a correction): stop holding its pose
      const reloading = model.rig.playing === "Reload" || model.rig.playing === "ReloadEmpty";
      if (reloading && gun.reload === 0 && !this.cues.some((c) => c.cue === "magazine-in" || c.cue === "bolt-release")) model.rig.playing = null;
      model.rig.mixer.update(dt);
    }
    this.caseSoundT -= dt;
    if (this.cues.length) {
      for (const c of this.cues) c.t -= dt;
      const due = this.cues.filter((c) => c.t <= 0);
      this.cues = this.cues.filter((c) => c.t > 0);
      for (const c of due) this.onCue?.(c.cue);
    }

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
    const adsPos = model.adsEye ? model.adsEye.clone().negate() : new THREE.Vector3(0, -model.sightY, -0.26);
    const pos = HIP.clone().lerp(adsPos, ads);

    // switching: raise from below. Reloading: dip and roll.
    const raise = def.draw > 0 ? gun.switchT / def.draw : 0;
    let reloadDip = 0;
    if (gun.reload > 0) {
      const p = def.shellReload ? 0.5 : 1 - gun.reload / reloadTime(def, gun.mag[gun.slot]!);
      // B16e: an animated gun shows its own magazine change: only half the dip and roll
      reloadDip = (def.shellReload ? 0.35 : Math.sin(Math.min(1, Math.max(0, p)) * Math.PI)) * (model.rig ? 0.5 : 1);
    }
    const bobAmt = (1 - ads * 0.85) * Math.min(1, opts.speed / 5);
    pos.x += this.swayX * (1 - ads * 0.7) + Math.cos(opts.bob) * 0.006 * bobAmt;
    pos.y += this.swayY * (1 - ads * 0.7) - raise * 0.25 - reloadDip * 0.08 + Math.abs(Math.sin(opts.bob)) * 0.008 * bobAmt - this.sprint * 0.04;
    pos.z += this.kick * 0.06;

    this.rig.position.copy(pos);
    this.rig.rotation.set(this.kick * 0.5 - raise * 0.6 - reloadDip * 0.5 - this.sprint * 0.25, this.sprint * 0.6, reloadDip * 0.4 + this.sprint * 0.2);
    this.rig.updateMatrixWorld(true);

    // muzzle flash: a star at the muzzle, a flame along the barrel line, a flicker of light on the gun
    // decided before the countdown: every shot is drawn at least one frame, however slow the frames are
    this.flash.visible = this.flame.visible = this.flashT > 0;
    this.flashT -= dt;
    if (this.firedSinceUpdate) {
      this.shotFrames++;
      if (this.flash.visible) this.flashFrames++;
      this.firedSinceUpdate = false;
    }
    if (this.flash.visible) {
      const mz = this.muzzleCameraSpace(new THREE.Vector3());
      this.flash.position.copy(mz);
      this.flash.position.z -= 0.03;
      this.flame.position.copy(mz);
      this.flashLight.position.copy(mz);
    } else this.flashLight.intensity = 0;
    // casings: simple ballistic arcs in camera space (they leave the view within ~0.4 s)
    for (const c of this.casings) {
      if (c.life <= 0) continue;
      c.life -= dt;
      c.v.y -= 6 * dt;
      c.mesh.position.addScaledVector(c.v, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      if (c.life <= 0) c.mesh.visible = false;
    }
  }
}
