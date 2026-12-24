import * as THREE from "three";
import { InterpBuffer, TICK_DT, eyeHeight, hitboxes, type CharacterId, type InterpPose, type Target } from "@echo/shared";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { bodyClips, fittedCopy, loadModel, readyModel, type ModelName } from "./models";
import { ONCE, UPPER, localVelocity, lookFor, operatorLook, pickClip, type Look, type OperatorClip } from "./operatorAnim";

/** What the view needs to draw a body: a player, or a phantom (which must look the same). */
export interface BodySnap {
  id: number;
  name: string;
  squad: number;
  alive: boolean;
  move: { x: number; y: number; z: number; yaw: number; pitch: number; crouched: boolean; carrying?: boolean; slide?: number; sliding?: boolean };
  /** B10c: the character it wears (a phantom: its owner's). */
  ch?: CharacterId;
}

/** Squad colours. Squad 0 is always the local player's squad in the offline host. */
export const SQUAD_COLORS = [0x3ff2dc, 0xff7a3a, 0xe04aff, 0xffd23f];

/** A flashlight beam: an open cone, apex at the head, 9 m along -Z (forward). Additive, so it reads in the dark. */
const BEAM_GEO = new THREE.ConeGeometry(1.5, 9, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, -4.5);
const BEAM_MAT = new THREE.MeshBasicMaterial({ color: 0xfff2dc, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

/** Data Core look (placeholder): a bright cold-white glow, so a carrier is easy to spot. */
export const CORE_MAT = new THREE.MeshBasicMaterial({ color: 0xdff8ff });


/**
 * B10b: the user's operator model on a body. Two halves of every clip (legs and hips; spine up), each with its own
 * weights, so a shot plays on the arms while the legs keep walking (the pack README's split).
 */
interface Rig {
  root: THREE.Object3D;
  outfit: Outfit;
  mixer: THREE.AnimationMixer;
  lower: Map<OperatorClip, THREE.AnimationAction>;
  upper: Map<OperatorClip, THREE.AnimationAction>;
  /** Target weight per action (each eases toward it: a crossfade of FADE s). */
  goal: Map<THREE.AnimationAction, number>;
  base: OperatorClip | null;
  rate: number;
  /** Seconds left of the upper-body shot. */
  fireT: number;
  mats: THREE.MeshStandardMaterial[];
  gun: boolean;
  /** Last drawn position (at render tick `t`) and the smoothed velocity from it. */
  last: { x: number; y: number; z: number; t: number } | null;
  vel: { x: number; y: number; z: number };
}

/** B10b/B10c: the file a body wears (see lookFor in operatorAnim.ts). */
type Outfit = Look;
const FADE = 0.18;
/** How long a dead operator stays (the Death clip is 3.1 s and holds its last frame). */
const DEAD_SHOWN = 4;

/** The pack's clips cut into the two halves, once per outfit file. */
const halves = new Map<Outfit, { lower: Map<OperatorClip, THREE.AnimationClip>; upper: Map<OperatorClip, THREE.AnimationClip> }>();
function clipHalves(outfit: Outfit, clips: THREE.AnimationClip[]): { lower: Map<OperatorClip, THREE.AnimationClip>; upper: Map<OperatorClip, THREE.AnimationClip> } {
  let h = halves.get(outfit);
  if (h) return h;
  h = { lower: new Map(), upper: new Map() };
  for (const c of clips) {
    const name = c.name as OperatorClip;
    const up = (t: THREE.KeyframeTrack): boolean => UPPER.test(t.name.split(".")[0]!);
    h.lower.set(name, new THREE.AnimationClip(`${name}:lower`, c.duration, c.tracks.filter((t) => !up(t))));
    h.upper.set(name, new THREE.AnimationClip(`${name}:upper`, c.duration, c.tracks.filter(up)));
  }
  halves.set(outfit, h);
  return h;
}

/** World scale of a node (the pack's skeleton may be scaled: things hung on a bone undo it). */
function worldScale(o: THREE.Object3D): number {
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixScale(o.matrixWorld).x || 1;
}

interface Op {
  group: THREE.Group;
  /** The placeholder box parts (hidden once the operator model is on the body). */
  boxes: THREE.Group;
  rig: Rig | null;
  body: THREE.Mesh;
  head: THREE.Mesh;
  tag: THREE.Sprite | null;
  /** The Data Core on the back while carrying: the user's model once loaded (B16d), a glowing box before. */
  pack: THREE.Object3D;
  /** Flashlight beam (B6b Power Failure), pivoting with the view pitch. */
  beam: THREE.Object3D;
  crouched: boolean;
  /** Snapshot history (B7c): drawn at the render tick, ~100 ms behind the server. */
  buf: InterpBuffer;
  /** First tick this body was in a snapshot: not drawn before the render time gets there. */
  born: number;
  /** Tick it left the snapshots (Infinity = still in): removed when the render time gets there. */
  goneAt: number;
  alive: boolean;
  deadT: number; // seconds since death, for the fall
  flash: number;
  snap: BodySnap;
  /** B10c: the look it should wear (the operator stands in until that file loads). Test hook. */
  want?: Outfit;
}


function nameTag(text: string, color: number): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 48;
  const g = c.getContext("2d")!;
  // B16c: the HUD's typeface (bundled Saira). A tag made before the font has loaded is drawn again once it has.
  const font = `600 26px "Saira Variable", system-ui, sans-serif`;
  const draw = (): void => {
    g.clearRect(0, 0, c.width, c.height);
    g.font = font;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 5;
    g.strokeStyle = "rgba(0,0,0,0.8)";
    g.strokeText(text, 128, 24);
    g.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
    g.fillText(text, 128, 24);
  };
  draw();
  const tex = new THREE.CanvasTexture(c);
  if (document.fonts && !document.fonts.check(font, text)) {
    void document.fonts.load(font, text).then(() => {
      draw();
      tex.needsUpdate = true;
    });
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(1.4, 0.26, 1);
  s.renderOrder = 10;
  return s;
}

/**
 * Other players as PLACEHOLDER box operatives (hitbox-sized, so what you see is what you can hit).
 * The user supplies the real models (docs/ASSETS.md). Drawn ~100 ms in the past from a snapshot buffer (B7c).
 * Only teammates get a name tag (a tag through walls on an enemy would be a wallhack).
 */
export class OperativeView {
  private readonly ops = new Map<number, Op>();

  /** Bodies drawn now (test hook). */
  get count(): number {
    return this.ops.size;
  }
  /** Power Failure: everyone's flashlight is on. */
  beams = false;
  /** Render tick for a frame time (B7c): set by main.ts from the snapshot clock. */
  clock: (now: number) => number = () => 0;
  /** Frames × bodies drawn, and how many of those had no newer snapshot (the buffer ran dry: a hold). */
  framesDrawn = 0;
  framesHeld = 0;
  private readonly bodyMat = new THREE.MeshLambertMaterial({ color: 0x5d636d });
  private readonly headMat = new THREE.MeshLambertMaterial({ color: 0x8a9099 });

  constructor(private readonly scene: THREE.Scene) {}

  /** The meshes of one body (the placeholder model). `crouched` picks the hitbox size. */
  private meshes(p: BodySnap, mySquad: number, crouched: boolean): Pick<Op, "group" | "boxes" | "body" | "head" | "tag" | "pack" | "beam"> {
    const color = SQUAD_COLORS[p.squad % SQUAD_COLORS.length]!;
    const hb = hitboxes({ x: 0, y: 0, z: 0, crouched });
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(hb.body.maxX - hb.body.minX, hb.body.maxY - hb.body.minY, hb.body.maxZ - hb.body.minZ), this.bodyMat.clone());
    body.position.y = (hb.body.minY + hb.body.maxY) / 2;
    const head = new THREE.Mesh(new THREE.BoxGeometry(hb.head.maxX - hb.head.minX, hb.head.maxY - hb.head.minY, hb.head.maxZ - hb.head.minZ), this.headMat.clone());
    head.position.y = (hb.head.minY + hb.head.maxY) / 2;
    const glow = new THREE.MeshBasicMaterial({ color });
    // visor (shows facing: -Z is forward) and a chest band in the squad colour
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.04), glow);
    visor.position.set(0, head.position.y + 0.02, hb.head.minZ - 0.01);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.62), glow);
    band.position.y = hb.body.maxY * 0.7;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.6), new THREE.MeshLambertMaterial({ color: 0x23272d }));
    gun.position.set(0.22, hb.body.maxY * 0.78, -0.35);
    const pack = new THREE.Group();
    const core = readyModel("datacore");
    if (core) {
      const m = fittedCopy(core, [0.26, 0.42, 0.26], true);
      m.position.set(0, -0.21, 0.02); // centred where the box was, a little further off the back (it is deeper)
      pack.add(m);
      pack.userData.model = true;
    } else pack.add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.22), CORE_MAT));
    pack.position.set(0, hb.body.maxY * 0.62, hb.body.maxZ + 0.13);
    pack.visible = false;
    const beam = new THREE.Object3D();
    beam.position.y = head.position.y;
    beam.add(new THREE.Mesh(BEAM_GEO, BEAM_MAT));
    beam.visible = false;
    const boxes = new THREE.Group();
    boxes.add(body, head, visor, band, gun);
    group.add(boxes, pack, beam);
    let tag: THREE.Sprite | null = null;
    if (p.squad === mySquad) {
      tag = nameTag(p.name, color);
      tag.position.y = hb.head.maxY + 0.35;
      group.add(tag);
    }
    group.visible = false;
    this.scene.add(group);
    return { group, boxes, body, head, tag, pack, beam };
  }

  private mySquad = 0;

  /**
   * One snapshot's bodies (B7c): each gets a sample at `tick`. A body that is no longer in the snapshot stays
   * until the render time reaches the tick it left, so a phantom's appearance (its owner re-keyed: one body
   * goes, two come) swaps in the same frame, 100 ms later, like everything else.
   */
  sync(players: BodySnap[], myId: number, mySquad: number, tick: number): void {
    this.mySquad = mySquad;
    const seen = new Set<number>();
    for (const p of players) {
      if (p.id === myId) continue;
      seen.add(p.id);
      let op = this.ops.get(p.id);
      if (!op) {
        op = { ...this.meshes(p, mySquad, p.move.crouched), rig: null, crouched: p.move.crouched, buf: new InterpBuffer(), born: tick, goneAt: Infinity, alive: p.alive, deadT: p.alive ? 0 : 99, flash: 0, snap: p };
        this.ops.set(p.id, op);
      }
      const m = p.move;
      // B16i: a teammate's full move has `slide` (seconds left), a body's pose `sliding`
      const sl = !!m.sliding || (m.slide ?? 0) > 0;
      op.buf.push(tick, { x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch, crouched: m.crouched, carrying: !!m.carrying, alive: p.alive, ...(sl ? { sliding: true } : {}) });
      op.goneAt = Infinity;
      op.snap = p;
    }
    for (const [id, op] of this.ops) if (!seen.has(id) && op.goneAt === Infinity) op.goneAt = tick;
  }

  /** Forget every body at once (a new match: ticks start again). */
  clear(): void {
    for (const op of this.ops.values()) this.scene.remove(op.group);
    this.ops.clear();
  }

  /** Is this body in the world at render tick `rt`? */
  private present(op: Op, rt: number): boolean {
    return rt >= op.born && rt < op.goneAt;
  }

  /** The drawn pose at render tick `rt`. */
  private pose(op: Op, rt: number): InterpPose {
    return op.buf.at(rt)!;
  }

  /** Eye position + view of a player as drawn, for the spectator camera. */
  view(id: number, now: number): { x: number; y: number; z: number; yaw: number; pitch: number } | null {
    const op = this.ops.get(id);
    const rt = this.clock(now);
    if (!op || !this.present(op, rt)) return null;
    const p = this.pose(op, rt);
    return { x: p.x, y: p.y + eyeHeight(p), z: p.z, yaw: p.yaw, pitch: p.pitch };
  }

  /** Where bodies are drawn now (tests: the online smoke checks what Bob sees of Alice). */
  drawn(now: number): { id: number; squad: number; alive: boolean; x: number; z: number }[] {
    const rt = this.clock(now);
    const out: { id: number; squad: number; alive: boolean; x: number; z: number }[] = [];
    for (const [id, op] of this.ops) {
      if (!this.present(op, rt)) continue;
      const p = this.pose(op, rt);
      out.push({ id, squad: op.snap.squad, alive: p.alive, x: p.x, z: p.z });
    }
    return out;
  }

  /** What the local shot-effect trace can hit (living enemies, as drawn). */
  targets(mySquad: number, now: number): Target[] {
    const rt = this.clock(now);
    const out: Target[] = [];
    for (const op of this.ops.values()) {
      if (op.snap.squad === mySquad || !this.present(op, rt)) continue;
      const p = this.pose(op, rt);
      if (p.alive) out.push({ id: op.snap.id, kind: "player", x: p.x, y: p.y, z: p.z, crouched: p.crouched, alive: true });
    }
    return out;
  }

  /**
   * Flash the hit body: by id when the event names one (teammates), else the drawn body nearest the hit
   * point (an enemy is anonymous on the wire, B7b). Nothing within 2.5 m: no flash.
   */
  flashAt(id: number, x: number, z: number, head: boolean, now: number): void {
    if (id > 0 && this.ops.has(id)) return this.flash(id, head);
    const k = this.nearest(x, z, -1, now, 2.5);
    if (k) this.flash(k, head);
  }

  /** Key of the living drawn body nearest to (x, z), not of `notSquad`; 0 if none within `max` m. */
  nearest(x: number, z: number, notSquad: number, now: number, max = Infinity): number {
    const rt = this.clock(now);
    let best = 0;
    let bestD = max;
    for (const [id, op] of this.ops) {
      if (op.snap.squad === notSquad || !this.present(op, rt)) continue;
      const p = this.pose(op, rt);
      if (!p.alive) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  flash(id: number, head: boolean): void {
    const op = this.ops.get(id);
    if (!op) return;
    op.flash = 0.08;
    ((head ? op.head : op.body).material as THREE.MeshLambertMaterial).emissive.setHex(head ? 0xff2020 : 0xffffff);
    if (op.rig) for (const m of op.rig.mats) m.emissive.setHex(head ? 0x801010 : 0x606060);
  }

  /**
   * B10b: a shot was fired from (x, z): the drawn body nearest it, within 1.5 m, plays the fire clip on its upper
   * body. By position, since an enemy shooter is anonymous on the wire (B7b).
   */
  firedAt(x: number, z: number, now: number): void {
    const k = this.nearest(x, z, -1, now, 1.5);
    const rig = k ? this.ops.get(k)?.rig : null;
    if (rig) rig.fireT = 0.33;
  }

  /** What each body's model is doing (smoke tests). */
  rigs(): { id: number; outfit: string; want: string; ch: string; clip: string | null; rate: number; firing: boolean; gun: boolean; squad: number; speed: number }[] {
    const out: { id: number; outfit: string; want: string; ch: string; clip: string | null; rate: number; firing: boolean; gun: boolean; squad: number; speed: number }[] = [];
    for (const [id, op] of this.ops) if (op.rig) out.push({ id, outfit: op.rig.outfit, want: op.want ?? "", ch: op.snap.ch ?? "", clip: op.rig.base, rate: +op.rig.rate.toFixed(2), firing: op.rig.fireT > 0, gun: op.rig.gun, squad: op.snap.squad, speed: +Math.hypot(op.rig.vel.x, op.rig.vel.z).toFixed(2) });
    return out;
  }

  /** B10b: put the operator model on a body once its outfit file has loaded (boxes until then, or for good). */
  private dress(op: Op): void {
    let outfit: Outfit = lookFor(op.snap.ch, op.snap.squad, this.mySquad);
    op.want = outfit;
    if (!readyModel(outfit as ModelName)) {
      void loadModel(outfit as ModelName); // B10c: a character's file loads once a body wears it; the operator until then
      outfit = operatorLook(op.snap.squad, this.mySquad);
    }
    if (op.rig?.outfit === outfit) {
      if (!op.rig.gun) this.arm(op.rig);
      return;
    }
    const src = readyModel(outfit as ModelName);
    const clips = src && bodyClips(src); // B16g: the shared clips are in the blue file
    if (!src || !clips) return;
    if (op.rig) op.group.remove(op.rig.root); // a squad or character change, or its own file arrived
    const root = cloneSkinned(src);
    root.rotation.y = Math.PI; // the pack looks along +Z; a body faces -Z
    const mats: THREE.MeshStandardMaterial[] = [];
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // skinned: its bounds are the bind pose's
      mesh.castShadow = true;
      // own materials, so one body's hit flash doesn't light the others (the textures stay shared)
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => m.clone()) : mesh.material.clone();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) mats.push(m as THREE.MeshStandardMaterial);
    });
    // the squad colour as an armband on the left upper arm: three enemy squads must still be told apart
    const arm = root.getObjectByName("mixamorigLeftArm");
    if (arm) {
      const k = 1 / worldScale(arm);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.07, 12, 1, true), new THREE.MeshBasicMaterial({ color: SQUAD_COLORS[op.snap.squad % SQUAD_COLORS.length]!, side: THREE.DoubleSide }));
      band.scale.setScalar(k);
      band.position.y = 0.13 * k;
      arm.add(band);
    }
    const mixer = new THREE.AnimationMixer(root);
    const h = clipHalves(outfit, clips);
    const lower = new Map<OperatorClip, THREE.AnimationAction>();
    const upper = new Map<OperatorClip, THREE.AnimationAction>();
    for (const [name, clip] of h.lower) lower.set(name, mixer.clipAction(clip));
    for (const [name, clip] of h.upper) upper.set(name, mixer.clipAction(clip));
    for (const a of [...lower.entries(), ...upper.entries()]) {
      const once = ONCE.has(a[0]);
      a[1].setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a[1].clampWhenFinished = once;
    }
    op.rig = { root, outfit, mixer, lower, upper, goal: new Map(), base: null, rate: 1, fireT: 0, mats, gun: false, last: null, vel: { x: 0, y: 0, z: 0 } };
    this.arm(op.rig);
    op.group.add(root);
    op.boxes.visible = false;
  }

  /** The carbine in the right hand ("WeaponR": the gun packs' zero is the grip, so no offset). */
  private arm(rig: Rig): void {
    const src = readyModel("rifle-3p");
    const hand = rig.root.getObjectByName("WeaponR");
    if (!src || !hand) return;
    const gun = src.clone(true);
    gun.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // the light rifle has no normals (dropped so it could be simplified): shaded flat, by its baked colours
      const m = (mesh.material as THREE.MeshStandardMaterial).clone();
      m.flatShading = true;
      m.vertexColors = true;
      mesh.material = m;
      mesh.castShadow = true;
    });
    gun.scale.setScalar(1 / worldScale(hand));
    hand.add(gun);
    rig.gun = true;
  }

  /** Ease every action toward its goal weight; drop the ones that have faded out. */
  private blend(rig: Rig, dt: number): void {
    const k = Math.min(1, dt / FADE);
    for (const [a, g] of rig.goal) {
      const w = a.getEffectiveWeight() + (g - a.getEffectiveWeight()) * k;
      if (g === 0 && w < 0.01) {
        a.stop();
        rig.goal.delete(a);
      } else a.setEffectiveWeight(Math.abs(g - w) < 0.01 ? g : w);
    }
  }

  private start(rig: Rig, a: THREE.AnimationAction, goal: number, fromZero = true): void {
    if (!rig.goal.has(a) || !a.isRunning()) {
      a.reset();
      a.setEffectiveWeight(fromZero ? 0 : goal);
      a.play();
    }
    rig.goal.set(a, goal);
  }

  /** Pick and blend the clips for this frame's motion (B10b). */
  private animate(op: Op, rig: Rig, p: InterpPose, dt: number, rt: number): void {
    // the drawn velocity, smoothed. Over render-clock time, not frame time: the frame step is capped and the render
    // clock slews, so on a slow page frame time made bots look 30% faster than they run. A respawn's jump is no speed.
    const span = rig.last ? (rt - rig.last.t) * TICK_DT : 0;
    if (rig.last && span > 1e-4) {
      const vx = (p.x - rig.last.x) / span;
      const vy = (p.y - rig.last.y) / span;
      const vz = (p.z - rig.last.z) / span;
      if (Math.hypot(vx, vz) > 15) rig.vel = { x: 0, y: 0, z: 0 };
      else {
        const a = 1 - Math.exp(-dt / 0.12);
        rig.vel.x += (vx - rig.vel.x) * a;
        rig.vel.y += (vy - rig.vel.y) * a;
        rig.vel.z += (vz - rig.vel.z) * a;
      }
    }
    if (!rig.last || span > 1e-4) rig.last = { x: p.x, y: p.y, z: p.z, t: rt };
    const local = localVelocity(rig.vel.x, rig.vel.z, p.yaw);
    const pick = pickClip({ ...local, up: rig.vel.y, crouched: p.crouched, alive: op.alive, sliding: !!p.sliding });
    if (pick.clip !== rig.base) {
      for (const half of [rig.lower, rig.upper]) {
        const old = rig.base ? half.get(rig.base) : undefined;
        if (old) rig.goal.set(old, 0);
      }
      const lo = rig.lower.get(pick.clip);
      const up = rig.upper.get(pick.clip);
      if (lo) this.start(rig, lo, 1, rig.base !== null);
      if (up) this.start(rig, up, rig.fireT > 0 && pick.clip !== "Death" ? 0 : 1, rig.base !== null);
      if (pick.clip === "Death") rig.fireT = 0;
      rig.base = pick.clip;
    }
    rig.rate = pick.rate;
    rig.lower.get(pick.clip)!.timeScale = pick.rate;
    const upBase = rig.upper.get(pick.clip);
    if (upBase) upBase.timeScale = pick.rate;
    // the shot: on the upper body, over the legs; back to the base clip's upper half after it
    const fire = rig.upper.get("RifleFire");
    if (fire && upBase) {
      if (rig.fireT > 0) {
        if (rig.goal.get(fire) !== 1) {
          fire.reset();
          fire.setEffectiveWeight(upBase.getEffectiveWeight() > 0.5 ? 0 : fire.getEffectiveWeight());
          fire.play();
        }
        rig.goal.set(fire, 1);
        rig.goal.set(upBase, 0);
        rig.fireT -= dt;
      } else if (rig.goal.get(fire) === 1) {
        rig.goal.set(fire, 0);
        this.start(rig, upBase, 1, false);
        upBase.time = rig.lower.get(pick.clip)!.time; // in step with the legs
        upBase.setEffectiveWeight(0);
      }
    }
    this.blend(rig, dt);
    rig.mixer.update(dt);
  }

  get beamsShown(): number {
    let n = 0;
    for (const op of this.ops.values()) if (op.beam.visible && op.group.visible) n++;
    return n;
  }

  update(dt: number, now: number): void {
    const rt = this.clock(now);
    for (const [id, op] of this.ops) {
      if (rt >= op.goneAt) {
        this.scene.remove(op.group);
        this.ops.delete(id);
        continue;
      }
      if (rt < op.born) {
        op.group.visible = false;
        continue;
      }
      this.framesDrawn++;
      if (rt > op.buf.newest) this.framesHeld++;
      const p = this.pose(op, rt);
      this.dress(op);
      if (p.crouched !== op.crouched && op.rig) op.crouched = p.crouched; // the model crouches by its clip
      if (p.crouched !== op.crouched) {
        // the hitbox height changed: new meshes (placeholder boxes are cheap)
        this.scene.remove(op.group);
        Object.assign(op, this.meshes(op.snap, this.mySquad, p.crouched));
        op.crouched = p.crouched;
      }
      if (p.alive !== op.alive) op.deadT = 0;
      op.alive = p.alive;
      op.pack.visible = p.carrying;
      op.group.position.set(p.x, p.y, p.z);
      op.group.rotation.set(0, p.yaw, 0);
      op.beam.visible = this.beams && op.alive;
      op.beam.rotation.x = p.pitch;
      if (op.rig) {
        // the Death clip falls; the body stays a while, then goes
        if (!op.alive) op.deadT += dt;
        op.group.visible = op.alive || op.deadT < DEAD_SHOWN;
        op.group.rotation.x = 0;
        if (op.group.visible) this.animate(op, op.rig, p, dt, rt);
      } else if (op.alive) {
        op.group.visible = true;
        op.group.rotation.x = 0;
      } else {
        // fall over, then disappear (no ragdolls in a greybox)
        op.deadT += dt;
        op.group.rotation.x = -Math.min(1, op.deadT / 0.35) * (Math.PI / 2) * 0.95;
        op.group.visible = op.deadT < 2.5;
      }
      if (op.flash > 0) {
        op.flash -= dt;
        if (op.flash <= 0) {
          (op.body.material as THREE.MeshLambertMaterial).emissive.setHex(0);
          (op.head.material as THREE.MeshLambertMaterial).emissive.setHex(0);
          if (op.rig) for (const m of op.rig.mats) m.emissive.setHex(0);
        }
      }
    }
  }
}
