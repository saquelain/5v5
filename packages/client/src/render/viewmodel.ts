import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { WEAPONS, reloadTime, type CharacterId, type GunState, type WeaponId } from "@echo/shared";
import { loadModel, readyModel } from "./models";
import { Arms } from "./arms";
import { animFile, armDry, armLoop, armReload, armShot, armsFile, gunStarts, hipTwin, shellSteps, shotSpeed, stepsSpeed, type ArmClip, type ArmsFile } from "./armsAnim";
import {
  GUN_PACKS, HIDDEN_PARTS, MAG_DROP_AT, clipCues, clipSpeed, droppedTrack, fireClip, fireSpeed, reloadClip, reloadSpeed, shellClips,
  type GunClip, type GunPack,
} from "./gunpacks";

/*
  First-person weapons. Rendered in their own scene with their own camera after the world, so they never clip
  into walls and keep a stable FOV. Box placeholders until a gun's model loads (and for good if it fails).
  B16e/B16f: every gun is one of the user's animated gun packs (render/gunpacks.ts): placed by its own markers
  (Muzzle on the box gun's muzzle, so flashes, tracers and casings line up with either; SightEye on the eye when
  aiming; CaseEject for casings), its clips played on shots, reloads and dry fire, its own flash images and cases.
  A gun's files load when it is first in your hands' loadout, not before (a match uses two guns of five).
  B16h: the user's first-person arms (render/arms.ts, armsAnim.ts): once your arms and the held gun's animation
  file are in, the gun hangs on the arms' WeaponR and the arm clips lead: they start the gun's clips (and so its
  sounds and dropped magazine) at the README's delays, and the flash and casings follow the gun's own markers.
  Without them (files loading or failed), the gun alone as before.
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
  eject: THREE.Vector3; // local: where spent casings fly out (B16b)
  /** B16d: the user's model is in (the boxes are hidden). */
  real?: boolean;
  /** B16e: the eye when aiming down the sights (local), if the model marks it; else the sight line `sightY`. */
  adsEye?: THREE.Vector3;
  /** B16e: an animated model. */
  rig?: Rig;
  /** B16f: the pack's flash images, once loaded. */
  flashTex?: { star?: THREE.Texture; flame?: THREE.Texture };
  /** B16f: its files were asked for. */
  loading?: boolean;
  /** B16h: the pack's scene, the holder it sits in when no arms hold it, and its markers. */
  scene?: THREE.Object3D;
  holder?: THREE.Group;
  marks?: { muzzle: THREE.Object3D; eject: THREE.Object3D | null };
}

/** B16e: an animated gun: its clips, the pose to go back to, and what its casings look like. */
interface Rig {
  pack: GunPack;
  mixer: THREE.AnimationMixer;
  actions: Map<GunClip, THREE.AnimationAction>;
  rest: { o: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[];
  caseGeo?: THREE.BufferGeometry;
  caseMat?: THREE.Material[];
  playing: GunClip | null;
}

/** B16e: something a gun's clips do at a set time: one of its sounds, or the old magazine leaving the gun. */
export interface GunCue {
  gun: WeaponId;
  /** a sound of the gun's pack (`sounds/<dir>/<sound>.wav`), or "mag-drop" */
  what: string;
}

/** A cue waiting to come due; "eject" (a casing, B16f: when the pump or bolt goes back) and "clip" stay inside. */
interface Pending {
  gun: WeaponId;
  what: string;
  t: number;
  clip?: GunClip;
  speed?: number;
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
/** B16h: the light total under which the arms' pictures show their own colour (judged in screenshots). */
const ARMS_LIGHT = 2.8;
const FLAME_Q = new THREE.Quaternion();
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const ROLL = new THREE.Quaternion();
const Z_AXIS = new THREE.Vector3(0, 0, 1);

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

/** Spent casings (B16b): brass for bullets, red for shotgun shells (until a pack's own case loads). */
const BRASS = new THREE.MeshLambertMaterial({ color: 0xc9a043, emissive: 0x2a1e06 });
const SHELL = new THREE.MeshLambertMaterial({ color: 0xa8281e, emissive: 0x200404 });

/**
 * B16f: a pack's spent case as one geometry (the shotgun shell is two meshes, hull and head), in plain floats with
 * each mesh's node transform baked in (meshopt-quantized files keep their size on the node), centred to spin.
 */
function bakeCase(root: THREE.Object3D): { geo: THREE.BufferGeometry; mats: THREE.Material[] } | null {
  root.updateMatrixWorld(true);
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = new THREE.BufferGeometry();
    for (const name of ["position", "normal"]) {
      const a = mesh.geometry.getAttribute(name);
      if (!a) continue;
      const arr = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) arr.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
      g.setAttribute(name, new THREE.BufferAttribute(arr, 3));
    }
    const idx = mesh.geometry.index;
    if (idx) g.setIndex(Array.from(idx.array as ArrayLike<number>));
    g.applyMatrix4(mesh.matrixWorld);
    geos.push(g);
    mats.push(mesh.material as THREE.Material);
  });
  if (!geos.length) return null;
  const geo = geos.length === 1 ? geos[0]! : mergeGeometries(geos, true);
  if (!geo) return null;
  if (geos.length === 1) geo.addGroup(0, geo.index ? geo.index.count : geo.attributes.position!.count, 0);
  geo.center();
  return { geo, mats };
}

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  private readonly models = new Map<WeaponId, Model>();
  private readonly rig = new THREE.Group();
  /** B10b: the guns off (the menu draws the operator showcase in this scene instead). */
  set gunsShown(on: boolean) {
    this.rig.visible = on;
  }
  private current: Model | null = null;
  private currentId: WeaponId | null = null;
  private readonly flash: THREE.Mesh;
  private readonly flame: THREE.Group;
  private readonly starMat: THREE.MeshBasicMaterial;
  private readonly flameMat: THREE.MeshBasicMaterial;
  private readonly drawnStar: THREE.Texture;
  private readonly drawnFlame: THREE.Texture;
  /** B16e: flash images from the gun packs in use (tests). */
  flashImages = 0;
  /** B16e: the guns' timed sounds, casings and magazine drops, in seconds from now; cleared when the gun is put away. */
  private cues: Pending[] = [];
  private caseSoundT = 0;
  /** B16e: called when a cue comes due (main plays the sound or drops the magazine). */
  onCue: ((cue: GunCue) => void) | null = null;
  /** B16f: called when a gun's files are first needed (main loads its sounds). */
  onNeed: ((id: WeaponId) => void) | null = null;
  /** B16e: clips started, by gun and name (tests). */
  readonly clipsPlayed: Partial<Record<WeaponId, Partial<Record<GunClip, number>>>> = {};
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
  private flameRoll = 0;
  private readonly armsTint: number;
  private wasOnGround = true;
  /** B16i: sliding last frame, and the eased amount (the gun alone dips and rolls by it). */
  private wasSliding = false;
  private slideK = 0;
  /** B16h: your character (whose arms you wear), set each frame by main. */
  character: CharacterId = "operative";
  private arms: Arms | null = null;
  private armsOf: ArmsFile | null = null;
  /** The gun the arms hold now. */
  private armedId: WeaponId | null = null;
  private adsNow = 0;
  /** The shotgun: a shell reload is under way on the arms (the next shell needs no ReloadStart; its end, ReloadEnd). */
  private shellOn = false;

  /** `daylight`: brighter fill and key, so a dark gun shows its detail against a lit yard. */
  constructor(daylight = false) {
    const fill = daylight ? 3.6 : 2.2;
    const keyI = daylight ? 2.6 : 1.4;
    // B16h: these lights are strong for the dark metal guns; cloth under them would wash out, so the arms' colour is
    // turned down by the light total (0.45 in daylight, 0.78 at night: they look like their pictures)
    this.armsTint = ARMS_LIGHT / (fill + keyI);
    this.scene.add(new THREE.HemisphereLight(0xc8d6ea, daylight ? 0x4a4640 : 0x22201c, fill));
    const key = new THREE.DirectionalLight(0xffffff, keyI);
    key.position.set(0.5, 1, 0.3);
    this.scene.add(key);
    this.scene.add(this.rig);
    for (const id of Object.keys(WEAPONS) as WeaponId[]) {
      const m = build(id);
      m.group.visible = false;
      this.rig.add(m.group);
      this.models.set(id, m);
    }
    // B16b: a star facing the camera plus a long flame seen from the side; HDR colour so the High look blooms it
    const flashMat = (tex: THREE.Texture): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(3, 2.6, 2.1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.drawnStar = flashTexture(false);
    this.drawnFlame = flashTexture(true);
    this.starMat = flashMat(this.drawnStar);
    this.flameMat = flashMat(this.drawnFlame);
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), this.starMat);
    this.flash.visible = false;
    this.scene.add(this.flash);
    // B16e: three flame planes in a star round the barrel (the packs' advice), base at the muzzle
    this.flame = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const arm = new THREE.Group();
      arm.rotation.z = (k * Math.PI) / 3;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.15), this.flameMat);
      plane.rotation.y = Math.PI / 2; // edge-on to the barrel: the texture's left edge (its base) toward the camera
      plane.position.z = -0.15;
      arm.add(plane);
      this.flame.add(arm);
    }
    this.flame.visible = false;
    this.scene.add(this.flame);
    this.scene.add(this.flashLight);
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(this.casingGeo, BRASS);
      mesh.visible = false;
      this.scene.add(mesh);
      this.casings.push({ mesh, v: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
  }

  /** B16f: start loading a gun's files (model, case, magazine, flash images; main its sounds), once. */
  need(id: WeaponId): void {
    const m = this.models.get(id);
    if (!m || m.loading) return;
    m.loading = true;
    this.onNeed?.(id);
    void this.loadPack(id, m);
    const dir = GUN_PACKS[id].dir;
    void loadModel(animFile(dir)); // B16h: the arms' clips for this gun
    const tl = new THREE.TextureLoader();
    m.flashTex = {};
    for (const [key, file] of [["star", "muzzle-star.png"], ["flame", "muzzle-flash.png"]] as const) {
      tl.load(`${import.meta.env.BASE_URL}fx/${dir}/${file}`, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        m.flashTex![key] = t;
        this.flashImages++;
      });
    }
  }

  /**
   * B16e: a gun pack. The file is in metres along +Z (zero at the grip): turn it to face -Z and put its Muzzle marker
   * on the box gun's muzzle, so flashes, tracers and casings come from the same place. Its clips lose the tracks
   * the game does itself (render/gunpacks.ts) and play in place.
   */
  private async loadPack(id: WeaponId, m: Model): Promise<void> {
    const pack = GUN_PACKS[id];
    // the magazine is for the one that falls out on a reload (render/drops.ts reads it when it's needed)
    const [scene, kase] = await Promise.all([loadModel(pack.model), loadModel(pack.caseModel), pack.magModel ? loadModel(pack.magModel) : null]);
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
    m.scene = scene;
    m.holder = holder;
    m.marks = { muzzle: scene.getObjectByName("Muzzle")!, eject: scene.getObjectByName("CaseEject") ?? null };
    if (!muzzle) {
      m.group.remove(holder);
      console.warn(`${pack.model} model has no Muzzle marker; keeping the placeholder`);
      return;
    }
    holder.position.copy(m.muzzle).sub(muzzle);
    m.eject = at("CaseEject") ?? m.eject;
    m.adsEye = at("SightEye") ?? undefined;
    scene.traverse((o) => {
      o.frustumCulled = false;
      if (HIDDEN_PARTS.includes(o.name)) o.visible = false; // the game throws its own case
    });
    const mixer = new THREE.AnimationMixer(scene);
    const actions = new Map<GunClip, THREE.AnimationAction>();
    const animated = new Set<string>();
    for (const name of Object.keys(pack.clips) as GunClip[]) {
      const src = THREE.AnimationClip.findByName(scene.animations, name);
      if (!src) continue;
      const tracks = src.tracks.filter((t) => !droppedTrack(t.name));
      for (const t of tracks) animated.add(t.name.slice(0, t.name.lastIndexOf(".")));
      const a = mixer.clipAction(new THREE.AnimationClip(name, src.duration, tracks));
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true; // the READMEs: play once and keep the last frame
      actions.set(name, a);
    }
    const rest = [...animated].flatMap((n) => {
      const o = scene.getObjectByName(n);
      return o ? [{ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }] : [];
    });
    const baked = kase ? bakeCase(kase) : null;
    m.rig = { pack, mixer, actions, rest, caseGeo: baked?.geo, caseMat: baked?.mats, playing: null };
    for (const c of m.group.children) if (c !== holder) c.visible = false;
    m.real = true;
  }

  /** B16e: a reflection map for the guns' metal (real PBR metal: without one it renders black). */
  setEnvironment(t: THREE.Texture): void {
    this.scene.environment = t;
    this.scene.environmentIntensity = 0.45; // a white studio room at full strength turns the sight into chrome
  }

  /** B16e: play one of a gun's clips at `speed`, with its sounds. */
  private play(id: WeaponId, m: Model, clip: GunClip, speed: number): void {
    const rig = m.rig;
    const a = rig?.actions.get(clip);
    if (!rig || !a) return;
    rig.mixer.stopAllAction();
    a.reset();
    a.timeScale = speed;
    a.play();
    rig.playing = clip;
    const n = (this.clipsPlayed[id] ??= {});
    n[clip] = (n[clip] ?? 0) + 1;
    for (const c of clipCues(rig.pack, clip, speed)) this.cues.push({ gun: id, what: c.sound, t: c.at });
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

  /** B16h: fetch a character's arms ahead of play (the menu: loading them on the first frames of play stalls). */
  needArms(c: CharacterId): void {
    void loadModel(armsFile(c));
  }

  /** B16h: your arms (your character's) once their file is in; a new character swaps them. */
  private ensureArms(): void {
    const file = armsFile(this.character);
    if (this.armsOf === file) return;
    const src = readyModel(file);
    if (!src) {
      void loadModel(file);
      return;
    }
    if (this.arms) {
      this.unhang();
      this.rig.remove(this.arms.root);
    }
    this.arms = new Arms(src, this.armsTint);
    this.armsOf = file;
    this.rig.add(this.arms.root);
  }

  /** B16h: the held gun back in its own holder (no arms hold it). */
  private unhang(): void {
    const id = this.armedId;
    if (!id) return;
    const m = this.models.get(id)!;
    if (m.scene && m.holder) {
      m.holder.add(m.scene);
      m.scene.position.set(0, 0, 0);
      m.scene.quaternion.identity();
      m.scene.scale.setScalar(1);
    }
    this.armedId = null;
  }

  /** B16h: hang the held gun on the arms once its clips are in; true while the arms hold it. */
  private hang(id: WeaponId, m: Model): boolean {
    if (this.armedId === id) return true;
    const arms = this.arms;
    const clips = readyModel(animFile(GUN_PACKS[id].dir))?.animations;
    if (this.armedId) this.unhang();
    if (!arms || !m.rig || !m.scene || !clips?.length) return false;
    arms.hand.add(m.scene); // README: the gun's zero is its grip: no offset
    m.scene.position.set(0, 0, 0);
    m.scene.quaternion.identity();
    arms.hand.updateWorldMatrix(true, false);
    m.scene.scale.setScalar(1 / (new THREE.Vector3().setFromMatrixScale(arms.hand.matrixWorld).x || 1));
    arms.setClips(clips);
    this.armedId = id;
    this.shellOn = false;
    const draw = WEAPONS[id].draw;
    arms.play(["Draw"], draw > 0 ? Math.max(1, arms.length("Draw") / draw) : 1);
    return true;
  }

  /** B16h: what the arms do (tests). */
  armsInfo(): { file: string | null; armed: WeaponId | null; loop: string | null; move: string | null; played: Partial<Record<ArmClip, number>>; swaps: number; lastSwap: ArmClip | null } {
    const a = this.arms;
    return { file: this.armsOf, armed: this.armedId, loop: a?.now.loop ?? null, move: a?.now.move ?? null, played: a ? { ...a.played } : {}, swaps: a?.swaps ?? 0, lastSwap: a?.lastSwap ?? null };
  }

  /** B16e: the gun is animated (its own reload and dry-fire sounds play from cues, not the drawn ones). */
  animated(id: WeaponId): boolean {
    return !!this.models.get(id)?.rig;
  }

  /** The held gun's model, if `id` is held and animated. */
  private held(id: WeaponId): Model | null {
    const m = this.models.get(id);
    return m?.rig && m === this.current ? m : null;
  }

  /** B16h: the arms hold this gun now (else it plays alone). */
  private armedWith(id: WeaponId): Arms | null {
    return this.arms && this.armedId === id ? this.arms : null;
  }

  /** B16h: arm moves, and the gun's own clips started inside them at the README's delays (sounds and all). */
  private armMoves(id: WeaponId, m: Model, arms: Arms, steps: ArmClip[], speed: number, hold = false): { at: number }[] {
    arms.play(steps, speed, hold);
    const starts = gunStarts(steps, (c) => arms.length(c), speed);
    for (const g of starts) {
      if (g.at <= 0) this.play(id, m, g.clip, speed);
      else this.cues.push({ gun: id, what: "clip", clip: g.clip, speed, t: g.at });
    }
    return starts;
  }

  /** B16e: a reload started with `magLeft` rounds in, lasting `seconds` (the game's time for it, or its first shell). */
  reloadStart(id: WeaponId, magLeft: number, seconds: number): void {
    const m = this.held(id);
    if (!m) return;
    if (WEAPONS[id].shellReload) return this.shellIn(id, magLeft, seconds);
    const arms = this.armedWith(id);
    if (arms) {
      const steps = [armReload(magLeft)];
      const speed = stepsSpeed(steps, (c) => arms.length(c), seconds);
      const [g] = this.armMoves(id, m, arms, steps, speed);
      if (m.rig!.pack.magModel) this.cues.push({ gun: id, what: "mag-drop", t: (g?.at ?? 0) + MAG_DROP_AT / speed });
      return;
    }
    const clip = reloadClip(magLeft);
    const speed = reloadSpeed(m.rig!.pack, clip, seconds);
    this.play(id, m, clip, speed);
    if (m.rig!.pack.magModel) this.cues.push({ gun: id, what: "mag-drop", t: MAG_DROP_AT / speed });
  }

  /**
   * B16f: the shotgun loads a shell lasting `seconds`, with `magLeft` in the gun: one LoadShell, or into an empty
   * gun LoadShellOpen then PumpClose (the shell goes into the chamber). Called for each shell of a reload.
   */
  shellIn(id: WeaponId, magLeft: number, seconds: number): void {
    const m = this.held(id);
    if (!m) return;
    const arms = this.armedWith(id);
    if (arms) {
      // B16h: the first shell brings the hand to the port; from empty the pump closes after it (and the next shell
      // starts from the port again)
      const steps = shellSteps(!this.shellOn, magLeft);
      this.armMoves(id, m, arms, steps, stepsSpeed(steps, (c) => arms.length(c), seconds), true);
      this.shellOn = steps[steps.length - 1] !== "PumpClose";
      return;
    }
    const pack = m.rig!.pack;
    const clips = shellClips(magLeft);
    const speed = clipSpeed(pack, clips, seconds);
    this.play(id, m, clips[0]!, speed);
    if (clips[1]) this.cues.push({ gun: id, what: "clip", clip: clips[1], speed, t: (pack.clips[clips[0]!] ?? 0) / speed });
  }

  /** B16e: the trigger on an empty gun. With rounds in reserve a reload starts on the same tick and takes over. */
  dryFire(id: WeaponId): void {
    const m = this.held(id);
    const arms = this.armedWith(id);
    if (!m) return;
    this.play(id, m, "DryFire", 1);
    this.armedWith(id)?.play([armDry(this.adsNow)], 1);
  }

  /** B16d: the guns now drawn with the user's models (for the smoke test). */
  get realGuns(): WeaponId[] {
    return [...this.models].filter(([, m]) => m.real).map(([id]) => id);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** A shot from the held gun; `magLeft` is what is left in the magazine after it (B16e: the last round). */
  fire(id: WeaponId, magLeft = 1): void {
    const m = this.held(id);
    let caseDelay = 0;
    if (m) {
      const pack = m.rig!.pack;
      const clip = fireClip(magLeft);
      const speed = fireSpeed(pack, clip, WEAPONS[id].interval);
      this.play(id, m, clip, speed); // the gun's shot (the README: it starts with the arms' one)
      const arms = this.armedWith(id);
      if (arms) {
        this.shellOn = false; // a shot cuts a shell reload short
        const shot = armShot(magLeft, this.adsNow, WEAPONS[id].auto);
        arms.play([shot], shotSpeed(shot, arms.length(shot), WEAPONS[id].interval, !!pack.cycleFire));
      }
      caseDelay = pack.caseAt / speed;
    }
    this.kickVel += id === "breacher" ? 9 : id === "sidewinder" ? 5 : 3.2;
    this.flashT = 0.045;
    // B16f: the held gun's own flash images once loaded, else the drawn ones
    const tex = this.models.get(id)?.flashTex;
    this.setMap(this.starMat, tex?.star ?? this.drawnStar);
    this.setMap(this.flameMat, tex?.flame ?? this.drawnFlame);
    this.flash.rotation.z = Math.random() * Math.PI;
    const s = id === "breacher" ? 1.8 : id === "wasp" ? 0.8 : 1;
    this.flash.scale.setScalar(s * (0.8 + Math.random() * 0.4));
    this.flame.scale.set(s, s, s * (0.8 + Math.random() * 0.5)); // longer or shorter along the barrel
    this.flameRoll = Math.random() * Math.PI;
    this.flame.rotation.set(0, 0, this.flameRoll);
    this.flashLight.intensity = 0.6 * s;
    this.firedSinceUpdate = true;
    // B16f: a pump or bolt gun throws its case when the pump or bolt goes back, not on the shot
    if (caseDelay > 0) this.cues.push({ gun: id, what: "eject", t: caseDelay });
    else this.ejectCasing(id);
  }

  private setMap(mat: THREE.MeshBasicMaterial, t: THREE.Texture): void {
    if (mat.map === t) return;
    mat.map = t;
    mat.needsUpdate = true;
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
    // B16e: a pack's cases are heard landing, a moment later (at most one every 0.2 s, or full auto is a rattle)
    if (rig && this.caseSoundT <= 0) {
      this.cues.push({ gun: id, what: rig.pack.landSound, t: 0.45 + Math.random() * 0.15 });
      this.caseSoundT = 0.2;
    }
    if (this.armedId === id && m.marks?.eject) m.marks.eject.getWorldPosition(c.mesh.position); // B16h: where the arms hold it
    else c.mesh.position.copy(m.eject).applyMatrix4(m.group.matrixWorld);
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
    // B16h: the viewmodel camera sits at the origin, so world here is camera space
    if (this.armedId === this.currentId && this.current.marks) return this.current.marks.muzzle.getWorldPosition(out);
    return out.copy(this.current.muzzle).applyMatrix4(this.current.group.matrixWorld);
  }

  update(dt: number, gun: GunState, opts: { lookDX: number; lookDY: number; speed: number; sprinting: boolean; onGround: boolean; bob: number; sliding?: boolean }): void {
    for (const g of gun.loadout) this.need(g); // B16f: load the guns in your hands' loadout
    const id = gun.loadout[gun.slot];
    const model = this.models.get(id)!;
    if (model !== this.current) {
      if (this.current) {
        this.putAway(this.current);
        this.current.group.visible = false;
      }
      model.group.visible = true;
      this.current = model;
      this.currentId = id;
    }
    const def = WEAPONS[id];
    const ads = gun.ads * gun.ads * (3 - 2 * gun.ads); // smoothstep
    this.adsNow = ads;
    // B16h: your arms hold the gun once their files are in
    this.ensureArms();
    const armed = this.hang(id, model) ? this.arms : null;
    if (this.arms) this.arms.root.visible = !!armed;
    if (armed) {
      if (gun.reload === 0) {
        if (this.shellOn) {
          armed.play(["ReloadEnd"], 1); // the shotgun's reload is over: the hand comes back from the port
          this.shellOn = false;
        } else armed.release();
      }
      // a jump and a landing, unless the hands are busy (a shot, a reload, a draw)
      const free = !armed.now.move || armed.now.move === "Jump" || armed.now.move === "Land" || armed.now.move === "Slide";
      // B16i: a slide lowers the gun (the sim holds fire for its 1.2 s, the clip's own length); a reload keeps the hands
      if (opts.sliding && !this.wasSliding && gun.reload === 0) armed.play(["Slide"], 1);
      else if (free && this.wasOnGround && !opts.onGround) armed.play(["Jump"], 1, true);
      else if (opts.onGround && !this.wasOnGround && armed.now.move === "Jump") armed.play(["Land"], 1);
      // an aimed shot whose aim was let go: the hip twin from the same point (no bolt worked mid-screen)
      const twin = hipTwin(armed.now.move, gun.ads, def.zoom > 2); // the raw aim, as main's `scoped` reads it
      if (twin && armed.has(twin)) armed.swap(twin);
      armed.update(dt, armLoop({ speed: opts.speed, sprinting: opts.sprinting, pumpBack: id === "breacher" && gun.mag[gun.slot] === 0 }), ads);
    }
    this.wasOnGround = opts.onGround;
    this.wasSliding = !!opts.sliding;
    this.slideK += ((opts.sliding ? 1 : 0) - this.slideK) * Math.min(1, dt * 10);
    // B16e: the clips and their timed cues
    if (model.rig) {
      // a reload that ended or was cut short by the authority (ammo in, or a correction): stop holding its pose
      const p = model.rig.playing;
      if ((p === "Reload" || p === "ReloadEmpty") && gun.reload === 0 && !this.cues.some((c) => c.gun === id && c.what !== "eject")) model.rig.playing = null;
      model.rig.mixer.update(dt);
    }
    this.caseSoundT -= dt;
    if (this.cues.length) {
      for (const c of this.cues) c.t -= dt;
      const due = this.cues.filter((c) => c.t <= 0);
      this.cues = this.cues.filter((c) => c.t > 0);
      for (const c of due) {
        if (c.gun !== this.currentId) continue;
        if (c.what === "eject") this.ejectCasing(c.gun);
        else if (c.what === "clip") this.play(c.gun, model, c.clip!, c.speed ?? 1);
        else this.onCue?.({ gun: c.gun, what: c.what });
      }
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

    if (armed) {
      // B16h: the arms' clips aim, walk, sprint, draw and reload; the game adds only look sway and its recoil spring
      this.rig.position.set(this.swayX * (1 - ads * 0.7), this.swayY * (1 - ads * 0.7), this.kick * 0.03);
      this.rig.rotation.set(this.kick * 0.25, 0, 0);
      this.rig.updateMatrixWorld(true);
    } else this.placeAlone(model, def, gun, ads, opts);
    this.drawFx(dt);
    if (this.trace && this.trace.length < 2000) {
      const h = new THREE.Vector3();
      (armed ? armed.hand : model.group).getWorldPosition(h);
      this.trace.push({ dt, ads: gun.ads, speed: opts.speed, loop: armed?.now.loop ?? null, move: armed?.now.move ?? null, x: h.x, y: h.y, z: h.z });
    }
  }
  /** Test hook: when set, each update adds the aim amount, speed, clips and the hand's place (render checks). */
  trace: { dt: number; ads: number; speed: number; loop: string | null; move: string | null; x: number; y: number; z: number }[] | null = null;

  /** The gun alone (no arms): placed by its markers, with bob, sprint, raise and reload dip. */
  private placeAlone(model: Model, def: (typeof WEAPONS)[WeaponId], gun: GunState, ads: number, opts: { speed: number; bob: number }): void {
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
    pos.y += this.swayY * (1 - ads * 0.7) - raise * 0.25 - reloadDip * 0.08 + Math.abs(Math.sin(opts.bob)) * 0.008 * bobAmt - this.sprint * 0.04 - this.slideK * 0.07;
    pos.z += this.kick * 0.06;

    this.rig.position.copy(pos);
    this.rig.rotation.set(this.kick * 0.5 - raise * 0.6 - reloadDip * 0.5 - this.sprint * 0.25, this.sprint * 0.6, reloadDip * 0.4 + this.sprint * 0.2 + this.slideK * 0.5);
    this.rig.updateMatrixWorld(true);
  }

  /** The muzzle flash and the flying casings. */
  private drawFx(dt: number): void {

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
      // B16h: in the arms' hands the barrel points where the clip has it (the marker looks along the gun's +Z)
      const mk = this.armedId === this.currentId ? this.current?.marks?.muzzle : null;
      if (mk) this.flame.quaternion.copy(mk.getWorldQuaternion(FLAME_Q)).multiply(TURN).multiply(ROLL.setFromAxisAngle(Z_AXIS, this.flameRoll));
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
