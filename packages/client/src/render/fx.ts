import * as THREE from "three";
import { hitboxes, type TargetSnap } from "@echo/shared";

/** World-space combat effects: tracers, impact marks, sparks, a muzzle light. Pooled: no per-shot allocation. */
export class WorldFx {
  private readonly tracers: { line: THREE.Line; life: number }[] = [];
  private readonly decals: THREE.Mesh[] = [];
  private decalNext = 0;
  private readonly sparks: { mesh: THREE.Mesh; life: number }[] = [];
  private readonly light = new THREE.PointLight(0xffd9a0, 0, 9, 2);
  private lightT = 0;

  constructor(private readonly scene: THREE.Scene) {
    const tracerMat = new THREE.LineBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 48; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(g, tracerMat.clone());
      line.visible = false;
      line.frustumCulled = false;
      scene.add(line);
      this.tracers.push({ line, life: 0 });
    }
    const decalGeo = new THREE.CircleGeometry(0.045, 8);
    const decalMat = new THREE.MeshBasicMaterial({ color: 0x0b0c0e, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    for (let i = 0; i < 96; i++) {
      const m = new THREE.Mesh(decalGeo, decalMat);
      m.visible = false;
      scene.add(m);
      this.decals.push(m);
    }
    const sparkGeo = new THREE.PlaneGeometry(0.14, 0.14);
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      mesh.visible = false;
      scene.add(mesh);
      this.sparks.push({ mesh, life: 0 });
    }
    scene.add(this.light);
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3): void {
    const t = this.tracers.find((x) => x.life <= 0) ?? this.tracers[0]!;
    const pos = t.line.geometry.getAttribute("position") as THREE.BufferAttribute;
    // start a little ahead of the muzzle so the line reads as a streak, not a laser
    const dir = to.clone().sub(from);
    const len = dir.length();
    const start = from.clone().addScaledVector(dir.normalize(), Math.min(1.5, len * 0.1));
    pos.setXYZ(0, start.x, start.y, start.z);
    pos.setXYZ(1, to.x, to.y, to.z);
    pos.needsUpdate = true;
    t.life = 0.07;
    t.line.visible = true;
  }

  impact(p: THREE.Vector3, n: THREE.Vector3, onTarget: boolean): void {
    if (!onTarget) {
      const d = this.decals[this.decalNext]!;
      this.decalNext = (this.decalNext + 1) % this.decals.length;
      d.position.copy(p).addScaledVector(n, 0.005);
      d.lookAt(p.clone().add(n));
      d.visible = true;
    }
    const s = this.sparks.find((x) => x.life <= 0) ?? this.sparks[0]!;
    s.mesh.position.copy(p).addScaledVector(n, 0.03);
    (s.mesh.material as THREE.MeshBasicMaterial).color.setHex(onTarget ? 0xff6b4a : 0xffd27a);
    s.life = 0.06;
    s.mesh.visible = true;
  }

  muzzleLight(at: THREE.Vector3): void {
    this.light.position.copy(at);
    this.light.intensity = 6;
    this.lightT = 0.05;
  }

  update(dt: number, camera: THREE.Camera): void {
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      (t.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, t.life / 0.07) * 0.85;
      if (t.life <= 0) t.line.visible = false;
    }
    for (const s of this.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.mesh.quaternion.copy(camera.quaternion);
      s.mesh.scale.setScalar(1 + (0.06 - s.life) * 12);
      if (s.life <= 0) s.mesh.visible = false;
    }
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
