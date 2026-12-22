import * as THREE from "three";

const TEAL = 0x3ff2dc;
/** B16b: echo visuals glow (HDR teal: the High look blooms it; Low clamps it to plain teal). */
const GLOW = 3;

/** A soft rim-lit shell: bright where the surface turns away from you, clear where you look straight through. */
const SHELL_V = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const SHELL_F = /* glsl */ `
uniform vec3 color;
uniform float opacity;
varying vec3 vN;
varying vec3 vV;
void main() {
  float rim = pow(1.0 - abs(dot(vN, vV)), 2.5);
  gl_FragColor = vec4(color * (0.06 + rim) * opacity, 1.0);
}`;

/** Canvas sprite texture for scan marks: a red X (echo/phantom) or a white ring (real footstep). */
function markTexture(kind: "x" | "ring"): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.lineCap = "round";
  if (kind === "x") {
    g.strokeStyle = "rgba(0,0,0,0.7)";
    g.lineWidth = 14;
    g.beginPath();
    g.moveTo(14, 14);
    g.lineTo(50, 50);
    g.moveTo(50, 14);
    g.lineTo(14, 50);
    g.stroke();
    g.strokeStyle = "#ff3b30";
    g.lineWidth = 8;
    g.stroke();
  } else {
    g.strokeStyle = "rgba(0,0,0,0.6)";
    g.lineWidth = 9;
    g.beginPath();
    g.arc(32, 32, 22, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = "#ffffff";
    g.lineWidth = 5;
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Echo-system visuals (B4b), placeholder art:
 * - ripple: a teal ring where a bullet passed through a phantom (GDD §4.2 tell), seen by everyone;
 * - scan: an expanding pulse shell, red X marks on echoes/phantoms, white rings on real footsteps.
 * Scan marks are visible through walls (that is the point of the gadget) for 2 s.
 */
export class EchoFx {
  private readonly ripples: { mesh: THREE.Mesh; inner: THREE.Mesh; life: number }[] = [];
  private readonly marks: { sprite: THREE.Sprite; life: number; follow: number }[] = [];
  private readonly xMat: THREE.SpriteMaterial;
  private readonly ringMat: THREE.SpriteMaterial;
  private readonly pulse: THREE.Mesh;
  private pulseT = 0;
  ripplesShown = 0;
  marksShown = 0;

  constructor(private readonly scene: THREE.Scene) {
    const ringGeo = new THREE.RingGeometry(0.12, 0.17, 28);
    const innerGeo = new THREE.RingGeometry(0.05, 0.075, 24);
    const ringMat = (): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ color: new THREE.Color(TEAL).multiplyScalar(GLOW), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(ringGeo, ringMat());
      const inner = new THREE.Mesh(innerGeo, ringMat()); // a second, faster ring: the tell reads as a pulse
      mesh.visible = inner.visible = false;
      scene.add(mesh, inner);
      this.ripples.push({ mesh, inner, life: 0 });
    }
    this.xMat = new THREE.SpriteMaterial({ map: markTexture("x"), depthTest: false, transparent: true });
    this.ringMat = new THREE.SpriteMaterial({ map: markTexture("ring"), depthTest: false, transparent: true });
    this.pulse = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 24),
      new THREE.ShaderMaterial({
        vertexShader: SHELL_V,
        fragmentShader: SHELL_F,
        uniforms: { color: { value: new THREE.Color(TEAL).multiplyScalar(GLOW * 0.6) }, opacity: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.pulse.visible = false;
    scene.add(this.pulse);
  }

  ripple(at: THREE.Vector3): void {
    const r = this.ripples.find((x) => x.life <= 0) ?? this.ripples[0]!;
    r.mesh.position.copy(at);
    r.inner.position.copy(at);
    r.life = 0.5;
    r.mesh.visible = r.inner.visible = true;
    this.ripplesShown++;
  }

  /** Scan Pulse started at `at` (only the scanner sees this). */
  scan(at: THREE.Vector3): void {
    this.pulse.position.copy(at);
    this.pulseT = 0.6;
    this.pulse.visible = true;
  }

  /** `follow`: a phantom id to stick to (its X moves with it), else 0. */
  mark(kind: "echo" | "phantom" | "step", x: number, y: number, z: number, follow: number, life: number): void {
    const sprite = new THREE.Sprite((kind === "step" ? this.ringMat : this.xMat).clone()); // own material: each mark fades on its own
    sprite.position.set(x, y + (kind === "step" ? 0.15 : 1.0), z);
    sprite.scale.setScalar(kind === "step" ? 0.45 : 0.55);
    sprite.renderOrder = 11;
    this.scene.add(sprite);
    this.marks.push({ sprite, life, follow });
    this.marksShown++;
  }

  get activeMarks(): number {
    return this.marks.length;
  }

  /** `where(id)`: current eye position of a body (phantoms move during the scan). */
  update(dt: number, camera: THREE.Camera, where: (id: number) => { x: number; y: number; z: number } | null): void {
    for (const r of this.ripples) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const k = 1 - Math.max(0, r.life) / 0.5;
      r.mesh.scale.setScalar(1 + k * 3.5);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - k;
      r.mesh.quaternion.copy(camera.quaternion); // face the viewer
      const ki = Math.min(1, k * 1.8);
      r.inner.scale.setScalar(1 + ki * 6);
      (r.inner.material as THREE.MeshBasicMaterial).opacity = 1 - ki;
      r.inner.quaternion.copy(camera.quaternion);
      if (r.life <= 0) r.mesh.visible = r.inner.visible = false;
    }
    if (this.pulseT > 0) {
      this.pulseT -= dt;
      const k = 1 - Math.max(0, this.pulseT) / 0.6;
      this.pulse.scale.setScalar(1 + k * 19); // grows to the 20 m scan radius
      (this.pulse.material as THREE.ShaderMaterial).uniforms.opacity!.value = 0.9 * (1 - k) * (1 - k);
      if (this.pulseT <= 0) this.pulse.visible = false;
    }
    let keep = 0;
    for (const m of this.marks) {
      m.life -= dt;
      if (m.life <= 0) {
        this.scene.remove(m.sprite);
        m.sprite.material.dispose();
        continue;
      }
      if (m.follow) {
        const p = where(m.follow);
        if (p) m.sprite.position.set(p.x, p.y - 0.45, p.z); // chest height: the name tag sits above the head
      }
      m.sprite.material.opacity = Math.min(1, m.life / 0.3);
      this.marks[keep++] = m;
    }
    this.marks.length = keep;
  }
}
