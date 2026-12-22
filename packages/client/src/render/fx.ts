import * as THREE from "three";
import { hitboxes, type TargetSnap } from "@echo/shared";
import { Particles } from "./particles";

/**
 * B16b tuning. Colours are linear and may exceed 1: the High look's bloom makes them glow; Low clamps them.
 * Tracers travel at TRACER.speed for readability only: hits are hitscan and resolved before any of this is drawn.
 */
export const FX = {
  tracer: { speed: 400, length: 6, width: 0.022, widthPerM: 0.0016, color: [3.2, 2.4, 1.2] as const, life: 0.25 },
  spark: { wall: 10, body: 8, head: 14, kill: 36, speed: [2.5, 7] as const, life: [0.18, 0.45] as const, size: 0.022 },
  ember: { life: 1.1, size: 0.075 },
  dust: { puffs: 3, life: 0.9, size: 0.22, grow: 3.2 },
  muzzle: { remoteSize: 0.42, light: 6 },
  kill: { flashSize: 1.1, smoke: 6 },
};

const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** A soft dark scorch mark with a ragged edge (drawn once). */
function scorchTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grad.addColorStop(0, "rgba(0,0,0,1)");
  grad.addColorStop(0.25, "rgba(8,8,10,0.95)");
  grad.addColorStop(0.6, "rgba(20,20,22,0.45)");
  grad.addColorStop(1, "rgba(30,30,30,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = "rgba(0,0,0,0.6)";
  g.lineWidth = 1.5;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
    g.beginPath();
    g.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6);
    g.lineTo(32 + Math.cos(a) * rnd(14, 24), 32 + Math.sin(a) * rnd(14, 24));
    g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

const TRACER_V = /* glsl */ `
attribute float across;
attribute float glow;
varying float vAcross;
varying float vGlow;
void main() {
  vAcross = across;
  vGlow = glow;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const TRACER_F = /* glsl */ `
uniform vec3 color;
varying float vAcross;
varying float vGlow;
void main() {
  float a = 1.0 - abs(vAcross);
  a = a * a;
  gl_FragColor = vec4(color * a * vGlow, 1.0);
}`;

/**
 * Glowing tracer streaks, all in one mesh (one draw call): each is a camera-facing ribbon from its tail to its
 * head, its head travelling from the muzzle to the hit point and its tail following; brighter at the head.
 */
class Tracers {
  private readonly max = 48;
  private readonly items: { from: THREE.Vector3; dir: THREE.Vector3; dist: number; t: number; on: boolean }[] = [];
  private readonly pos: THREE.BufferAttribute;
  private readonly glow: THREE.BufferAttribute;
  readonly mesh: THREE.Mesh;
  private readonly head = new THREE.Vector3();
  private readonly tail = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly view = new THREE.Vector3();
  shown = 0;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(this.max * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.glow = new THREE.BufferAttribute(new Float32Array(this.max * 4), 1).setUsage(THREE.DynamicDrawUsage);
    const across = new Float32Array(this.max * 4);
    const idx: number[] = [];
    for (let i = 0; i < this.max; i++) {
      across.set([-1, 1, -1, 1], i * 4); // tail-left, tail-right, head-left, head-right
      const q = i * 4;
      idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      this.items.push({ from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, t: 0, on: false });
    }
    g.setAttribute("position", this.pos);
    g.setAttribute("glow", this.glow);
    g.setAttribute("across", new THREE.BufferAttribute(across, 1));
    g.setIndex(idx);
    const c = FX.tracer.color;
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        vertexShader: TRACER_V,
        fragmentShader: TRACER_F,
        uniforms: { color: { value: new THREE.Vector3(c[0], c[1], c[2]) } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    scene.add(this.mesh);
  }

  add(from: THREE.Vector3, to: THREE.Vector3): void {
    const it = this.items.find((x) => !x.on) ?? this.items[0]!;
    it.from.copy(from);
    it.dir.copy(to).sub(from);
    it.dist = it.dir.length();
    if (it.dist < 0.05) return;
    it.dir.divideScalar(it.dist);
    it.t = 0;
    it.on = true;
    this.shown++;
  }

  get active(): number {
    return this.items.filter((x) => x.on).length;
  }

  update(dt: number, camera: THREE.Camera): void {
    const T = FX.tracer;
    const p = this.pos.array as Float32Array;
    const gl = this.glow.array as Float32Array;
    this.items.forEach((it, i) => {
      const q = i * 4;
      if (!it.on) {
        gl.fill(0, q, q + 4);
        return;
      }
      it.t += dt;
      const travelled = it.t * T.speed;
      const headD = Math.min(it.dist, travelled);
      const tailD = Math.max(0, Math.min(it.dist, travelled - Math.min(T.length, it.dist * 0.6)));
      if (tailD >= it.dist || it.t > T.life) {
        it.on = false;
        gl.fill(0, q, q + 4);
        return;
      }
      this.head.copy(it.from).addScaledVector(it.dir, headD);
      this.tail.copy(it.from).addScaledVector(it.dir, tailD);
      // ribbon width across the line of sight, wider far away so it never thins below a pixel or so
      this.view.copy(this.head).sub(camera.position);
      const far = this.view.length();
      this.side.crossVectors(it.dir, this.view).normalize();
      const wHead = T.width + far * T.widthPerM;
      const wTail = T.width + this.tail.distanceTo(camera.position) * T.widthPerM;
      const set = (v: number, at: THREE.Vector3, w: number, sign: number): void => {
        p[(q + v) * 3] = at.x + this.side.x * w * sign;
        p[(q + v) * 3 + 1] = at.y + this.side.y * w * sign;
        p[(q + v) * 3 + 2] = at.z + this.side.z * w * sign;
      };
      set(0, this.tail, wTail, -1);
      set(1, this.tail, wTail, 1);
      set(2, this.head, wHead, -1);
      set(3, this.head, wHead, 1);
      const fade = headD >= it.dist ? Math.max(0, 1 - (travelled - it.dist) / T.length) : 1; // the tail runs in
      gl[q] = gl[q + 1] = 0.08 * fade;
      gl[q + 2] = gl[q + 3] = fade;
    });
    this.pos.needsUpdate = true;
    this.glow.needsUpdate = true;
  }
}

/**
 * World-space combat effects (B16b): travelling tracers, sparks, hot embers, dust, scorch marks, muzzle flashes
 * and light, hit and kill bursts. Pooled: nothing is allocated per shot.
 */
export class WorldFx {
  private readonly tracers: Tracers;
  readonly glow: Particles;
  readonly smoke: Particles;
  private readonly decals: THREE.Mesh[] = [];
  private decalNext = 0;
  private readonly light = new THREE.PointLight(0xffc27a, 0, 9, 2);
  private lightT = 0;
  private readonly tmp = new THREE.Vector3();
  private readonly t1 = new THREE.Vector3();
  private readonly t2 = new THREE.Vector3();
  bursts = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.tracers = new Tracers(scene);
    this.glow = new Particles(scene, 640, "glow", 48);
    this.smoke = new Particles(scene, 160, "smoke", 220);
    const decalGeo = new THREE.PlaneGeometry(0.13, 0.13);
    const decalMat = new THREE.MeshBasicMaterial({ map: scorchTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    for (let i = 0; i < 96; i++) {
      const m = new THREE.Mesh(decalGeo, decalMat);
      m.visible = false;
      m.matrixAutoUpdate = false;
      scene.add(m);
      this.decals.push(m);
    }
    scene.add(this.light);
  }

  setViewportHeight(px: number, fovDeg: number): void {
    this.glow.setViewportHeight(px, fovDeg);
    this.smoke.setViewportHeight(px, fovDeg);
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3): void {
    this.tracers.add(from, to);
  }

  /** Sparks thrown off a surface: around the normal, with gravity. */
  private sparks(p: THREE.Vector3, n: THREE.Vector3, count: number, r: number, g: number, b: number, speed = 1): void {
    const S = FX.spark;
    for (let i = 0; i < count; i++) {
      // a random direction in the hemisphere around n, biased toward it
      this.tmp.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().addScaledVector(n, 1.2).normalize();
      const v = rnd(S.speed[0], S.speed[1]) * speed;
      this.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: this.tmp.x * v, vy: this.tmp.y * v, vz: this.tmp.z * v, life: rnd(S.life[0], S.life[1]), size: S.size * rnd(0.7, 1.3), grow: 0.3, r, g, b, gravity: 9.8, drag: 1.5 });
    }
  }

  private puffs(p: THREE.Vector3, n: THREE.Vector3, count: number, shade: number, size = FX.dust.size, life = FX.dust.life): void {
    for (let i = 0; i < count; i++) {
      const v = rnd(0.5, 1.4);
      this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: (n.x + rnd(-0.4, 0.4)) * v, vy: (n.y + rnd(-0.2, 0.5)) * v, vz: (n.z + rnd(-0.4, 0.4)) * v, life: life * rnd(0.7, 1.2), size: size * rnd(0.7, 1.2), grow: FX.dust.grow, r: shade, g: shade * 0.97, b: shade * 0.94, gravity: -0.25, drag: 3 });
    }
  }

  impact(p: THREE.Vector3, n: THREE.Vector3, onTarget: boolean): void {
    this.t1.copy(p).addScaledVector(n, 0.02);
    if (onTarget) {
      // predicted hit on a body: a small flash; the authority's hit event adds the real burst (hitBurst)
      this.sparks(this.t1, n, 4, 3, 0.9, 0.35, 0.7);
      return;
    }
    const d = this.decals[this.decalNext]!;
    this.decalNext = (this.decalNext + 1) % this.decals.length;
    d.position.copy(p).addScaledVector(n, 0.004);
    d.lookAt(this.t2.copy(p).add(n));
    d.rotateZ(Math.random() * Math.PI * 2);
    d.scale.setScalar(rnd(0.8, 1.25));
    d.updateMatrix();
    d.visible = true;
    this.sparks(this.t1, n, FX.spark.wall, 4, 2.4, 0.9);
    // the hot hole cools from orange to nothing
    this.glow.spawn({ x: this.t1.x, y: this.t1.y, z: this.t1.z, vx: 0, vy: 0, vz: 0, life: FX.ember.life, size: FX.ember.size, grow: 0.6, r: 2.6, g: 0.9, b: 0.25, gravity: 0, drag: 0 });
    this.puffs(this.t1, n, FX.dust.puffs, 0.42);
  }

  /** The authority confirmed a hit at p (everyone who sees it gets this): a burst, bigger for heads and kills. */
  hitBurst(p: THREE.Vector3, from: THREE.Vector3, head: boolean, kill: boolean): void {
    this.bursts++;
    this.t2.copy(from).sub(p).setY(0).normalize(); // sparks fly back toward the shooter's side
    if (kill) {
      this.sparks(p, this.t2.set(0, 1, 0), FX.spark.kill, 4.5, 2.6, 1.2, 1.4);
      this.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, life: 0.14, size: FX.kill.flashSize, grow: 1.6, r: 3, g: 2.2, b: 1.4, gravity: 0, drag: 0 });
      this.puffs(p, this.t2, FX.kill.smoke, 0.3, 0.45, 1.4);
    } else if (head) this.sparks(p, this.t2, FX.spark.head, 4.5, 3.6, 1.6, 1.1);
    else this.sparks(p, this.t2, FX.spark.body, 3.4, 1.1, 0.45);
  }

  /** Another player's gun fires at `at` (pointing along `dir`): a flash and a flicker of light. */
  muzzleFlash(at: THREE.Vector3, dir: THREE.Vector3): void {
    this.t1.copy(at).addScaledVector(dir, 0.15);
    this.glow.spawn({ x: this.t1.x, y: this.t1.y, z: this.t1.z, vx: 0, vy: 0, vz: 0, life: 0.05, size: FX.muzzle.remoteSize, grow: 0.5, r: 4, g: 2.8, b: 1.3, gravity: 0, drag: 0 });
    this.muzzleLight(at);
  }

  /** A wisp of gun smoke drifting off the muzzle (own shots). */
  muzzleSmoke(at: THREE.Vector3, dir: THREE.Vector3): void {
    // starts ahead of the barrel (the drawn gun is in its own pass) and drifts off: a wisp, not a cloud
    this.t1.copy(at).addScaledVector(dir, 0.9);
    this.smoke.spawn({ x: this.t1.x, y: this.t1.y, z: this.t1.z, vx: dir.x * 0.8, vy: 0.3, vz: dir.z * 0.8, life: 0.6, size: 0.05, grow: 4, r: 0.22, g: 0.22, b: 0.23, gravity: -0.4, drag: 2.5 });
  }

  muzzleLight(at: THREE.Vector3): void {
    this.light.position.copy(at);
    this.light.intensity = FX.muzzle.light;
    this.lightT = 0.05;
  }

  /** For the F3 overlay and tests. */
  get stats(): { tracers: number; tracersShown: number; glow: number; smoke: number; spawned: number; bursts: number } {
    return { tracers: this.tracers.active, tracersShown: this.tracers.shown, glow: this.glow.sim.alive, smoke: this.smoke.sim.alive, spawned: this.glow.sim.spawned + this.smoke.sim.spawned, bursts: this.bursts };
  }

  update(dt: number, camera: THREE.Camera): void {
    this.tracers.update(dt, camera);
    this.glow.update(dt);
    this.smoke.update(dt);
    this.lightT -= dt;
    if (this.lightT <= 0) this.light.intensity = 0;
  }
}

/** Practice dummies: readable silhouettes that flash on hit and drop on kill. */
export class DummyView {
  private readonly items = new Map<number, { group: THREE.Group; body: THREE.Mesh; head: THREE.Mesh; flash: number; crouched: boolean }>();
  private readonly bodyMat = new THREE.MeshLambertMaterial({ color: 0xc8733a });
  private readonly headMat = new THREE.MeshLambertMaterial({ color: 0xe0a070 });

  constructor(private readonly scene: THREE.Scene) {}

  sync(targets: TargetSnap[]): void {
    for (const t of targets) {
      let it = this.items.get(t.id);
      if (!it || it.crouched !== t.crouched) {
        if (it) this.scene.remove(it.group);
        const hb = hitboxes({ x: 0, y: 0, z: 0, crouched: t.crouched });
        const group = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(hb.body.maxX - hb.body.minX, hb.body.maxY - hb.body.minY, hb.body.maxZ - hb.body.minZ), this.bodyMat.clone());
        body.position.y = (hb.body.minY + hb.body.maxY) / 2;
        const head = new THREE.Mesh(new THREE.BoxGeometry(hb.head.maxX - hb.head.minX, hb.head.maxY - hb.head.minY, hb.head.maxZ - hb.head.minZ), this.headMat.clone());
        head.position.y = (hb.head.minY + hb.head.maxY) / 2;
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.62), new THREE.MeshBasicMaterial({ color: 0x3ff2dc }));
        stripe.position.y = hb.body.maxY * 0.62;
        group.add(body, head, stripe);
        this.scene.add(group);
        it = { group, body, head, flash: 0, crouched: t.crouched };
        this.items.set(t.id, it);
      }
      it.group.position.set(t.x, t.y, t.z);
      it.group.visible = t.alive;
    }
  }

  flash(id: number, head: boolean): void {
    const it = this.items.get(id);
    if (!it) return;
    it.flash = 0.08;
    ((head ? it.head : it.body).material as THREE.MeshLambertMaterial).emissive.setHex(head ? 0xff2020 : 0xffffff);
  }

  update(dt: number): void {
    for (const it of this.items.values()) {
      if (it.flash <= 0) continue;
      it.flash -= dt;
      if (it.flash <= 0) {
        (it.body.material as THREE.MeshLambertMaterial).emissive.setHex(0);
        (it.head.material as THREE.MeshLambertMaterial).emissive.setHex(0);
      }
    }
  }
}
