// B16a: air you can see (TECH.md "Look B16a"): a night sky over the open yards, glowing lamp fixtures, soft light
// shafts under the ceiling lamps, and dust drifting through the light. All shader-animated: no per-frame CPU work
// beyond a few uniforms. The shafts and dust fade with their lamp (the Power Failure dims the lamps).
import * as THREE from "three";
import type { GameMap, MapLight } from "@echo/shared";

/** Tuning (B16a). */
export const AIR = {
  shaftStrength: 0.22,
  dustPerShaft: 260,
  dustLoose: 500,
  dustSize: 0.045,
  lampGlow: 7,
  /** Fake yard lamps (no real light: a glow painted on the wall and the floor): colour, pool size (m), height. */
  sconce: { color: 0xffa64a, glow: 0.7, wall: 8, floor: 9, y: 3.4 },
};

/**
 * Light thrown by a wall lamp (drawn once): bright just under the lamp at the top centre, spreading down and out
 * in a fan, gone by the edges. `round` instead gives a plain soft disc (the floor pool).
 */
function glowTexture(round: boolean): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  // an ellipse that fits inside the texture (a gradient that reaches the edges shows the quad's rectangle)
  const sy = round ? 1 : 1.85;
  const cy = round ? 64 : 6;
  g.setTransform(1, 0, 0, sy, 0, 0);
  const grad = g.createRadialGradient(64, cy / sy, 0, 64, cy / sy, 62);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.3, "rgba(255,255,255,0.42)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128 / sy);
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (!round) {
    // fade the top edge so the fan starts at the lamp, not above it
    const top = g.createLinearGradient(0, 0, 0, 16);
    top.addColorStop(0, "rgba(0,0,0,1)");
    top.addColorStop(1, "rgba(0,0,0,0)");
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = top;
    g.fillRect(0, 0, 128, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Distance from (x, y, z) along a horizontal direction to the first solid box face, or Infinity. */
function wallAlong(map: GameMap, x: number, y: number, z: number, dx: number, dz: number): number {
  let best = Infinity;
  for (const b of map.boxes) {
    if (y < b.minY || y > b.maxY) continue;
    if (dx !== 0) {
      const t = ((dx > 0 ? b.minX : b.maxX) - x) / dx;
      if (t > 0 && t < best && z >= b.minZ && z <= b.maxZ) best = t;
    } else {
      const t = ((dz > 0 ? b.minZ : b.maxZ) - z) / dz;
      if (t > 0 && t < best && x >= b.minX && x <= b.maxX) best = t;
    }
  }
  return best;
}

/** B14a: where the desert sun stands (toward it, from the town): the sky draws it and main.ts aims the sunlight. */
export const SUN_DIR: [number, number, number] = [0.45, 0.8, -0.4];

const SKY_V = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane
}`;
const SKY_F = /* glsl */ `
varying vec3 vDir;
uniform float time;
uniform float day;
uniform vec3 sunDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);
  if (day > 0.5) {
    // B14a DEAD CITY: a hazy desert noon: pale blue overhead, dusty sand-gold at the horizon, a hot sun
    vec3 c = mix(vec3(0.86, 0.74, 0.55), vec3(0.36, 0.56, 0.80), smoothstep(-0.02, 0.6, h));
    float sd = max(0.0, dot(d, normalize(sunDir)));
    c += vec3(1.0, 0.85, 0.6) * (pow(sd, 900.0) * 6.0 + pow(sd, 12.0) * 0.25);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  vec3 zenith = vec3(0.004, 0.007, 0.016);
  vec3 horizon = vec3(0.030, 0.050, 0.065);
  vec3 c = mix(horizon, zenith, smoothstep(0.0, 0.55, h));
  // a warm glow low on one side: a far-off city / the rest of the complex
  float glow = pow(max(0.0, dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(0.6, 0.0, -0.8)))), 6.0);
  c += vec3(0.07, 0.035, 0.012) * glow * (1.0 - smoothstep(0.0, 0.25, h));
  // stars: a hashed grid on the sphere, twinkling slowly
  vec3 g = floor(d * 220.0);
  float s = hash(g);
  float star = step(0.9965, s) * smoothstep(0.05, 0.3, h);
  star *= 0.6 + 0.4 * sin(time * (0.5 + s * 2.0) + s * 40.0);
  c += vec3(0.75, 0.82, 1.0) * star * 0.9;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SHAFT_V = /* glsl */ `
varying float vY;
varying vec3 vN;
varying vec3 vV;
void main() {
  vY = uv.y; // 1 at the lamp, 0 at the floor
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const SHAFT_F = /* glsl */ `
varying float vY;
varying vec3 vN;
varying vec3 vV;
uniform vec3 color;
uniform float strength;
uniform float time;
void main() {
  float edge = pow(abs(dot(vN, vV)), 2.2);           // soft at the silhouette
  float fall = pow(vY, 1.3) * smoothstep(0.0, 0.25, vY); // bright near the lamp, gone at the floor
  float shimmer = 0.88 + 0.12 * sin(time * 0.7 + vY * 6.0);
  gl_FragColor = vec4(color * strength * edge * fall * shimmer, 1.0);
}`;

const DUST_V = /* glsl */ `
attribute vec3 seed;
attribute vec3 tint;
uniform float time;
uniform float size;
uniform float scale;
varying vec3 vTint;
varying float vAlpha;
void main() {
  vec3 p = position;
  p.x += sin(time * (0.11 + seed.x * 0.1) + seed.y * 6.28) * 0.35;
  p.z += cos(time * (0.09 + seed.z * 0.1) + seed.x * 6.28) * 0.35;
  p.y += sin(time * (0.05 + seed.y * 0.06) + seed.z * 6.28) * 0.25;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = min(size * scale / -mv.z, 7.0); // never a blob right in front of the lens
  vTint = tint;
  vAlpha = smoothstep(1.5, 3.5, -mv.z) * (0.55 + 0.45 * sin(time * 0.6 + seed.y * 20.0));
  gl_Position = projectionMatrix * mv;
}`;
const DUST_F = /* glsl */ `
varying vec3 vTint;
varying float vAlpha;
uniform float level;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(q));
  gl_FragColor = vec4(vTint * a * vAlpha * level, 1.0);
}`;

/** The highest solid top under (x, z) below y, or 0. */
function floorBelow(map: GameMap, x: number, y: number, z: number): number {
  let top = 0;
  for (const b of map.boxes) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && b.maxY <= y && b.maxY > top) top = b.maxY;
  return top;
}

/** A lamp under a ceiling (a solid box within 1.2 m above it) gets a shaft; open-air or mid-room lights don't. */
function underCeiling(map: GameMap, l: MapLight): boolean {
  return map.boxes.some((b) => l.x >= b.minX && l.x <= b.maxX && l.z >= b.minZ && l.z <= b.maxZ && b.minY >= l.y && b.minY - l.y < 1.2);
}

export class Atmosphere {
  readonly group = new THREE.Group();
  private readonly timed: THREE.ShaderMaterial[] = [];
  private readonly shafts: { mat: THREE.ShaderMaterial; light: number; base: number }[] = [];
  private readonly lamps: { mat: THREE.MeshBasicMaterial; light: number }[] = [];
  private readonly dust: THREE.ShaderMaterial;
  private time = 0;
  /** How many shafts and yard lamps were built (tests, F3). */
  readonly shaftCount: number;
  readonly sconceCount: number;
  private readonly pools: THREE.MeshBasicMaterial[] = [];

  constructor(map: GameMap, scene: THREE.Scene, daylight = map.theme === "desert") {
    // --- sky
    const skyMat = new THREE.ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, uniforms: { time: { value: 0 }, day: { value: daylight ? 1 : 0 }, sunDir: { value: new THREE.Vector3(...SUN_DIR) } }, side: THREE.BackSide, depthWrite: false, fog: false });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 16), skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.group.add(sky);
    this.timed.push(skyMat);

    // --- lamps, shafts, dust
    const pos: number[] = [];
    const seed: number[] = [];
    const tint: number[] = [];
    let r = 12345;
    const rnd = (): number => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
    map.lights.forEach((l, i) => {
      const col = new THREE.Color(l.color);
      if (!underCeiling(map, l)) return;
      // the fixture: a glowing panel just under the ceiling, bright enough to bloom
      const lampMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(AIR.lampGlow) });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.5), lampMat);
      lamp.position.set(l.x, l.y + 0.3, l.z);
      this.group.add(lamp);
      this.lamps.push({ mat: lampMat, light: i });
      // the shaft: an open cone from the lamp to the floor
      const bottom = floorBelow(map, l.x, l.y, l.z);
      const h = l.y + 0.25 - bottom;
      const geo = new THREE.CylinderGeometry(0.55, Math.max(1.4, h * 0.62), h, 28, 1, true);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SHAFT_V,
        fragmentShader: SHAFT_F,
        uniforms: { color: { value: col }, strength: { value: AIR.shaftStrength }, time: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const shaft = new THREE.Mesh(geo, mat);
      shaft.position.set(l.x, bottom + h / 2, l.z);
      shaft.renderOrder = 2;
      this.group.add(shaft);
      this.shafts.push({ mat, light: i, base: AIR.shaftStrength });
      this.timed.push(mat);
      // dust inside the cone, lit by its lamp
      for (let k = 0; k < AIR.dustPerShaft; k++) {
        const y = bottom + 0.2 + rnd() * (h - 0.4);
        const rad = Math.sqrt(rnd()) * (0.55 + (Math.max(1.4, h * 0.62) - 0.55) * (1 - (y - bottom) / h)) * 0.9;
        const a = rnd() * Math.PI * 2;
        pos.push(l.x + Math.cos(a) * rad, y, l.z + Math.sin(a) * rad);
        seed.push(rnd(), rnd(), rnd());
        const b = 0.25 + rnd() * 0.25; // stays under the bloom threshold: a mote, not a glowing ball
        tint.push(col.r * b, col.g * b, col.b * b);
      }
    });
    // loose dust around every light (dimmer), so rooms without a shaft still have air in them
    for (const l of map.lights) {
      const col = new THREE.Color(l.color);
      for (let k = 0; k < AIR.dustLoose / map.lights.length; k++) {
        const a = rnd() * Math.PI * 2;
        const rad = 1 + rnd() * l.distance * 0.45;
        const x = l.x + Math.cos(a) * rad;
        const z = l.z + Math.sin(a) * rad;
        const bottom = floorBelow(map, x, l.y, z);
        pos.push(x, bottom + 0.3 + rnd() * Math.max(0.5, l.y - bottom - 0.4), z);
        seed.push(rnd(), rnd(), rnd());
        const b = 0.08 + rnd() * 0.12;
        tint.push(col.r * b, col.g * b, col.b * b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("seed", new THREE.Float32BufferAttribute(seed, 3));
    g.setAttribute("tint", new THREE.Float32BufferAttribute(tint, 3));
    this.dust = new THREE.ShaderMaterial({
      vertexShader: DUST_V,
      fragmentShader: DUST_F,
      uniforms: { time: { value: 0 }, size: { value: AIR.dustSize }, scale: { value: 800 }, level: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(g, this.dust);
    points.frustumCulled = false;
    points.renderOrder = 3;
    this.group.add(points);
    this.timed.push(this.dust);
    this.shaftCount = this.shafts.length;
    this.sconceCount = this.addSconces(map);
    scene.add(this.group);
  }

  /**
   * Yard lamps (B16a): the open yards have no real lights, so each gets a warm lamp on each of its walls (found by a
   * ray from the yard's centre): a glowing head plus soft light painted on the wall and the floor.
   */
  private addSconces(map: GameMap): number {
    const fan = glowTexture(false);
    const disc = glowTexture(true);
    const S = AIR.sconce;
    const col = new THREE.Color(S.color);
    let n = 0;
    for (const z of map.zones.filter((z) => /^Yard /.test(z.name))) {
      const cx = (z.minX + z.maxX) / 2;
      const cz = (z.minZ + z.maxZ) / 2;
      const dirs: [number, number][] = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      for (const [dx, dz] of dirs) {
        const t = wallAlong(map, cx, S.y, cz, dx, dz);
        if (!Number.isFinite(t) || t > 40) continue;
        const wx = cx + dx * (t - 0.02);
        const wz = cz + dz * (t - 0.02);
        const yaw = Math.atan2(-dx, -dz); // facing back into the yard
        // the lamp head
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.22), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(6) }));
        head.position.set(wx - dx * 0.11, S.y, wz - dz * 0.11);
        head.rotation.y = yaw;
        this.group.add(head);
        // light on the wall: a glow centred a little below the lamp
        const wallMat = new THREE.MeshBasicMaterial({ map: fan, color: col.clone().multiplyScalar(S.glow), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
        const wall = new THREE.Mesh(new THREE.PlaneGeometry(S.wall, S.wall * 0.8), wallMat);
        wall.position.set(wx, S.y + 0.15 - (S.wall * 0.8) / 2, wz); // the fan's top at the lamp
        wall.rotation.y = yaw;
        this.group.add(wall);
        // the pool on the floor in front of it
        const floorY = floorBelow(map, wx - dx * 2, S.y, wz - dz * 2);
        const floorMat = wallMat.clone();
        floorMat.map = disc;
        floorMat.color = col.clone().multiplyScalar(S.glow * 0.8);
        const pool = new THREE.Mesh(new THREE.PlaneGeometry(S.floor, S.floor * 0.7), floorMat);
        pool.rotation.x = -Math.PI / 2;
        pool.rotation.z = yaw;
        pool.position.set(wx - dx * 2.2, floorY + 0.015, wz - dz * 2.2);
        this.group.add(pool);
        this.pools.push(wallMat, floorMat);
        n++;
      }
    }
    return n;
  }

  /** Point size is in pixels: keep the motes the same size in metres at any resolution. */
  setViewportHeight(px: number, fovDeg: number): void {
    this.dust.uniforms.scale!.value = px / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  /**
   * Per frame: animate, and follow the lamps (the Power Failure dims and reddens them): `level(i)` is lamp i's
   * brightness relative to normal, `color(i)` its current colour.
   */
  update(dt: number, level: (i: number) => number, color: (i: number) => THREE.Color): void {
    this.time += dt;
    for (const m of this.timed) m.uniforms.time!.value = this.time;
    let sum = 0;
    for (const s of this.shafts) {
      const k = level(s.light);
      s.mat.uniforms.strength!.value = s.base * k;
      (s.mat.uniforms.color!.value as THREE.Color).copy(color(s.light));
      sum += k;
    }
    for (const l of this.lamps) l.mat.color.copy(color(l.light)).multiplyScalar(AIR.lampGlow * level(l.light));
    const avg = this.shafts.length ? sum / this.shafts.length : 1;
    this.dust.uniforms.level!.value = avg;
    for (const m of this.pools) m.opacity = Math.min(1, avg); // the yard lamps go dark in a Power Failure too
  }
}
