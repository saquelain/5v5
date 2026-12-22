import * as THREE from "three";

/**
 * B16b: pooled particles for combat effects (sparks, embers, dust, smoke).
 * `ParticleSim` is the pure part (no WebGL, unit-tested): a fixed ring of slots, so spawning never allocates and,
 * when the pool is full, the oldest-spawned slot is reused. `Particles` draws one sim as a single `THREE.Points`
 * (one draw call) whose buffers are refreshed each frame.
 */
export interface Spawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds. */
  life: number;
  /** Metres across at birth. */
  size: number;
  /** Size at death relative to birth (smoke grows: > 1; sparks shrink: < 1). */
  grow: number;
  /** Linear colour, may exceed 1 (HDR: the High look blooms it). */
  r: number;
  g: number;
  b: number;
  /** m/s² downward (negative: rises, like smoke). */
  gravity: number;
  /** Per-second velocity damping (0 = none). */
  drag: number;
}

export class ParticleSim {
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly col: Float32Array;
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  readonly size: Float32Array;
  readonly grow: Float32Array;
  readonly gravity: Float32Array;
  readonly drag: Float32Array;
  private next = 0;
  /** Total spawned (for tests and the F3 overlay). */
  spawned = 0;

  constructor(readonly max: number) {
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.drag = new Float32Array(max);
  }

  spawn(s: Spawn): void {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const k = i * 3;
    this.pos[k] = s.x;
    this.pos[k + 1] = s.y;
    this.pos[k + 2] = s.z;
    this.vel[k] = s.vx;
    this.vel[k + 1] = s.vy;
    this.vel[k + 2] = s.vz;
    this.col[k] = s.r;
    this.col[k + 1] = s.g;
    this.col[k + 2] = s.b;
    this.life[i] = s.life;
    this.maxLife[i] = s.life;
    this.size[i] = s.size;
    this.grow[i] = s.grow;
    this.gravity[i] = s.gravity;
    this.drag[i] = s.drag;
    this.spawned++;
  }

  step(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i] = this.life[i]! - dt;
      const k = i * 3;
      const damp = Math.exp(-this.drag[i]! * dt);
      this.vel[k + 1] = this.vel[k + 1]! - this.gravity[i]! * dt;
      for (let a = 0; a < 3; a++) {
        this.vel[k + a] = this.vel[k + a]! * damp;
        this.pos[k + a] = this.pos[k + a]! + this.vel[k + a]! * dt;
      }
    }
  }

  /** 1 at birth → 0 at death; ≤ 0 = dead. */
  age(i: number): number {
    return this.maxLife[i]! > 0 ? this.life[i]! / this.maxLife[i]! : 0;
  }

  get alive(): number {
    let n = 0;
    for (let i = 0; i < this.max; i++) if (this.life[i]! > 0) n++;
    return n;
  }
}

const VERT = /* glsl */ `
attribute vec3 tint;
attribute float psize;
attribute float fade;
uniform float scale;
uniform float maxPx;
varying vec3 vTint;
varying float vFade;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = fade > 0.0 ? min(psize * scale / max(-mv.z, 0.05), maxPx) : 0.0;
  vTint = tint;
  vFade = fade * smoothstep(0.35, 1.4, -mv.z); // nothing blooms right against the lens
  gl_Position = projectionMatrix * mv;
}`;

// glow: additive, a hot core; smoke: alpha-blended soft puff
const FRAG_GLOW = /* glsl */ `
varying vec3 vTint;
varying float vFade;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  a *= a;
  gl_FragColor = vec4(vTint * a * vFade, 1.0);
}`;
const FRAG_SMOKE = /* glsl */ `
varying vec3 vTint;
varying float vFade;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.2, d) * vFade;
  gl_FragColor = vec4(vTint, a);
}`;

/** One pool drawn as glowing (additive) or smoky (alpha-blended) points. */
export class Particles {
  readonly sim: ParticleSim;
  readonly points: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;
  private readonly fadeAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly tintAttr: THREE.BufferAttribute;

  constructor(
    scene: THREE.Scene,
    max: number,
    private readonly kind: "glow" | "smoke",
    maxPx: number,
  ) {
    this.sim = new ParticleSim(max);
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.sim.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.tintAttr = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.fadeAttr = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", this.posAttr);
    g.setAttribute("tint", this.tintAttr);
    g.setAttribute("psize", this.sizeAttr);
    g.setAttribute("fade", this.fadeAttr);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: kind === "glow" ? FRAG_GLOW : FRAG_SMOKE,
      uniforms: { scale: { value: 600 }, maxPx: { value: maxPx } },
      transparent: true,
      depthWrite: false,
      blending: kind === "glow" ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false; // particles go everywhere; one draw call either way
    this.points.renderOrder = kind === "glow" ? 6 : 5;
    scene.add(this.points);
  }

  spawn(s: Spawn): void {
    this.sim.spawn(s);
  }

  /** Point size is in pixels: keep particles the same size in metres at any resolution. */
  setViewportHeight(px: number, fovDeg: number): void {
    this.mat.uniforms.scale!.value = px / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  update(dt: number): void {
    const s = this.sim;
    s.step(dt);
    const tint = this.tintAttr.array as Float32Array;
    const size = this.sizeAttr.array as Float32Array;
    const fade = this.fadeAttr.array as Float32Array;
    for (let i = 0; i < s.max; i++) {
      const a = s.age(i);
      if (a <= 0) {
        fade[i] = 0;
        continue;
      }
      // glow: bright then cooling (fade by age, a little redder at the end); smoke: thins out as it grows
      fade[i] = this.kind === "glow" ? a : a * a;
      size[i] = s.size[i]! * (s.grow[i]! + (1 - s.grow[i]!) * a);
      const k = i * 3;
      const cool = this.kind === "glow" ? 0.55 + 0.45 * a : 1;
      tint[k] = s.col[k]!;
      tint[k + 1] = s.col[k + 1]! * cool;
      tint[k + 2] = s.col[k + 2]! * cool * cool;
    }
    this.posAttr.needsUpdate = true;
    this.tintAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }
}
