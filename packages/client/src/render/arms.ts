import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { ArmClip } from "./armsAnim";

/*
  B16h: your first-person arms (the user's pack). The file's zero is the eye, so the arms sit at the viewmodel
  camera's origin, turned π (they look along +Z). Loops: a hip one and an aimed one weighted by the aim amount, and
  a crossfade when the loop changes. A move (shot, reload, draw...) takes over for its length, then hands back;
  a list of moves plays one after another (the shotgun's shells). Weights always add up to 1, so the bind pose
  never shows through.
*/

const FADE = 0.15; // README: fade 0.15 s between Idle and Aim; the same for every loop change and a move's end
const IN = 0.05; // a move comes in almost at once
const XF = 0.08; // a move that cuts in on another (a shot on a shot): the old one fades out under it

export class Arms {
  readonly root: THREE.Object3D;
  /** The gun hangs here (README: a gun with its zero in the grip needs no offset). */
  readonly hand: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private clips = new Map<string, THREE.AnimationClip>();
  private loop: { hip: THREE.AnimationAction; aim: THREE.AnimationAction; key: string } | null = null;
  private old: { hip: THREE.AnimationAction; aim: THREE.AnimationAction; key: string } | null = null;
  private mix = 1;
  private move: { a: THREE.AnimationAction; hold: boolean; name: string } | null = null;
  /** The move cut short by the one playing, fading out under it (weight share `f`). */
  private out: { a: THREE.AnimationAction; f: number } | null = null;
  /** Each clip twice: a move that restarts itself fades from its other copy. */
  private twins = new Map<string, THREE.AnimationClip>();
  private queue: { name: ArmClip; speed: number }[] = [];
  private moveW = 0;
  /** Moves started, by name (tests). */
  readonly played: Partial<Record<ArmClip, number>> = {};
  /** What plays now (tests). */
  now: { loop: string | null; move: ArmClip | null } = { loop: null, move: null };

  /** `tint`: the colour factor of the arms' material (the viewmodel's lights are set for dark metal guns). */
  constructor(src: THREE.Object3D, tint = 1) {
    this.root = cloneSkinned(src);
    this.root.rotation.y = Math.PI;
    this.root.traverse((o) => {
      o.frustumCulled = false; // skinned: the bounds are the bind pose's
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        const m = (mesh.material as THREE.MeshStandardMaterial).clone();
        m.color.setScalar(tint);
        mesh.material = m;
      }
    });
    this.hand = this.root.getObjectByName("WeaponR") ?? this.root;
    this.mixer = new THREE.AnimationMixer(this.root);
  }

  /** The held gun's animation file (a new gun: everything starts again). */
  setClips(clips: THREE.AnimationClip[]): void {
    this.mixer.stopAllAction();
    this.clips = new Map(clips.map((c) => [c.name, c]));
    this.twins = new Map(clips.map((c) => [c.name, c.clone()]));
    this.loop = this.old = this.move = this.out = null;
    this.queue = [];
    this.moveW = 0;
    this.mix = 1;
  }

  has(name: ArmClip): boolean {
    return this.clips.has(name);
  }

  /** A clip's length at speed 1 (0 if the file has none). */
  length(name: ArmClip): number {
    return this.clips.get(name)?.duration ?? 0;
  }

  private action(name: string): THREE.AnimationAction | null {
    const c = this.clips.get(name);
    return c ? this.mixer.clipAction(c) : null;
  }

  /** Moves one after another at `speed`; `hold` keeps the last one's final pose until the next move. */
  play(names: ArmClip[], speed: number, hold = false): void {
    this.queue = names.map((name) => ({ name, speed }));
    this.holdLast = hold;
    this.next();
  }
  private holdLast = false;

  private next(): void {
    const n = this.queue.shift();
    if (!n) return;
    const clip = this.clips.get(n.name);
    if (!clip) return this.next();
    const cur = this.move;
    const same = cur?.name === n.name && cur.a.getClip() === clip;
    const a = this.mixer.clipAction(same ? this.twins.get(n.name)! : clip);
    this.out?.a.stop();
    this.out = null;
    if (cur && cur.a !== a) {
      if (this.moveW > 0) this.out = { a: cur.a, f: 1 };
      else cur.a.stop();
    }
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.timeScale = n.speed;
    a.play();
    this.move = { a, hold: this.holdLast || this.queue.length > 0, name: n.name };
    if (!this.loop) this.moveW = 1; // the first move of a new gun (Draw): no loop pose to come in from
    this.played[n.name] = (this.played[n.name] ?? 0) + 1;
    this.now.move = n.name;
  }

  /**
   * The move goes on as another clip from the same point (its share of the length), fading over from the old one: an
   * aimed shot turning into its hip twin when the aim drops (2026-12-24).
   */
  swap(name: ArmClip): void {
    const cur = this.move;
    const clip = this.clips.get(name);
    if (!cur || !clip || cur.name === name) return;
    const a = this.mixer.clipAction(clip);
    const k = cur.a.time / Math.max(1e-6, cur.a.getClip().duration);
    this.out?.a.stop();
    this.out = this.moveW > 0 ? { a: cur.a, f: 1 } : null;
    if (!this.out) cur.a.stop();
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.timeScale = cur.a.timeScale;
    a.play();
    a.time = k * clip.duration;
    this.move = { a, hold: cur.hold, name };
    this.swaps++;
    this.lastSwap = name;
    this.now.move = name;
  }
  /** Moves handed over by `swap` (tests). */
  swaps = 0;
  lastSwap: ArmClip | null = null;

  /** Let a held move go (a reload ended): it hands back to the loops. */
  release(): void {
    this.holdLast = false;
    if (this.move && !this.queue.length) this.move.hold = false;
  }

  /** The loops for this frame, the aim amount (0–1), and time. */
  update(dt: number, loop: { hip: ArmClip; aim: ArmClip; hipRate: number; aimRate: number }, ads: number): void {
    const key = `${loop.hip}|${loop.aim}`;
    if (!this.loop || this.loop.key !== key) {
      const hip = this.action(loop.hip);
      const aim = this.action(loop.aim);
      if (hip && aim && this.old?.key === key) {
        // back to the loop it was leaving (speed on a threshold): turn the fade round, no jump
        [this.loop, this.old] = [{ ...this.old }, this.loop];
        this.mix = 1 - this.mix;
        this.now.loop = loop.hip;
      } else if (hip && aim) {
        const keep = new Set([hip, aim]);
        if (this.old) for (const o of [this.old.hip, this.old.aim]) if (!keep.has(o)) o.stop(); // a fade cut short
        this.old = this.loop ? { ...this.loop } : null;
        for (const a of [hip, aim]) if (!a.isRunning()) a.reset().play();
        this.loop = { hip, aim, key };
        this.mix = this.old ? 0 : 1;
        this.now.loop = loop.hip;
      }
    }
    if (this.loop) {
      this.loop.hip.timeScale = loop.hipRate;
      this.loop.aim.timeScale = loop.aimRate;
    }
    // a finished move hands back unless it holds; the next of a list starts at once (its first pose is the last's last)
    if (this.move) {
      const a = this.move.a;
      const done = a.time >= a.getClip().duration - 1e-3;
      if (done && this.queue.length) this.next();
      else if (done && !this.move.hold) {
        this.moveW = Math.max(0, this.moveW - dt / FADE);
        if (this.moveW === 0) {
          a.stop();
          this.out?.a.stop();
          this.move = this.out = null;
          this.now.move = null;
        }
      } else this.moveW = Math.min(1, this.moveW + dt / IN);
    }
    this.mix = Math.min(1, this.mix + dt / FADE);
    const rest = 1 - (this.move ? this.moveW : 0);
    if (this.out) {
      this.out.f = Math.max(0, this.out.f - dt / XF);
      this.out.a.setEffectiveWeight(this.moveW * this.out.f);
      if (this.out.f === 0) {
        this.out.a.stop();
        this.out = null;
      }
    }
    if (this.move) this.move.a.setEffectiveWeight(this.moveW * (1 - (this.out?.f ?? 0)));
    // an action in both the old and the new loops (Walk and Run share AimWalk) gets both shares
    const w = new Map<THREE.AnimationAction, number>();
    const add = (a: THREE.AnimationAction, v: number): void => void w.set(a, (w.get(a) ?? 0) + v);
    if (this.loop) {
      add(this.loop.hip, rest * this.mix * (1 - ads));
      add(this.loop.aim, rest * this.mix * ads);
    }
    if (this.old) {
      add(this.old.hip, rest * (1 - this.mix) * (1 - ads));
      add(this.old.aim, rest * (1 - this.mix) * ads);
    }
    for (const [a, v] of w) a.setEffectiveWeight(v);
    if (this.old && this.mix >= 1) {
      for (const o of [this.old.hip, this.old.aim]) if (o !== this.loop?.hip && o !== this.loop?.aim) o.stop();
      this.old = null;
    }
    this.mixer.update(dt);
  }
}
