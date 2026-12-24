import * as THREE from "three";
import type { GameMap } from "@echo/shared";
import { fittedCopy, loadModel } from "./models";

const EMERGENCY = 0xff2a1a;

/** The scene lights the Power Failure dims (main.ts owns them). */
export interface SceneLights {
  hemi: THREE.HemisphereLight;
  moon: THREE.DirectionalLight;
  points: THREE.PointLight[];
  fog: THREE.Fog;
  background: THREE.Color;
}

/**
 * Map-event visuals (B6b), PLACEHOLDER art:
 * - Power Failure: every light fades to a dim, slowly pulsing emergency red, fog closes in, and your own
 *   flashlight comes on (one real SpotLight on the camera; other players' beams are cheap cones, see OperativeView:
 *   many real spotlights cost too much on a laptop GPU, TECH.md Sources).
 * - Lockdown: a heavy slab drops into each sealed doorway.
 * The flashlight exists from the start at intensity 0, so turning it on doesn't recompile every shader mid-match.
 */
export class EventView {
  private base: { hemi: number; hemiColor: THREE.Color; ground: THREE.Color; moon: number; points: { i: number; c: THREE.Color }[]; near: number; far: number; fog: THREE.Color; bg: THREE.Color };
  /** B16d: each sealed doorway's slab: a group at the doorway's floor, holding the box (+ band), or the blast door model. */
  private readonly doors: { obj: THREE.Group; y0: number; drop: number; on: boolean }[] = [];
  /** B16d: doors drawn with the user's blast door model (for the smoke test). */
  doorModels = 0;
  /** B12 Vent Purge: an orange haze filling each vent-zone box while it runs. */
  private readonly vents: THREE.Mesh[] = [];
  private readonly ventMat = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  private vent = 0;
  private ventWant = 0;
  readonly flashlight: THREE.SpotLight;
  private dark = 0; // 0 = normal lights, 1 = full power failure
  /** B16a: the flashlight's strength for the surfaces in use (polished "high" floors reflect far more of it). */
  flashScale = 1;
  private darkWant = 0;
  private t = 0;

  /** The lights' normal values, which the Power Failure dims from and restores to. */
  private capture() {
    const lights = this.lights;
    return {
      hemi: lights.hemi.intensity,
      hemiColor: lights.hemi.color.clone(),
      ground: lights.hemi.groundColor.clone(),
      moon: lights.moon.intensity,
      points: lights.points.map((p) => ({ i: p.intensity, c: p.color.clone() })),
      near: lights.fog.near,
      far: lights.fog.far,
      fog: lights.fog.color.clone(),
      bg: lights.background.clone(),
    };
  }

  /** B16a: the quality switch just set new normal values: dim from those from now on. */
  rebase(): void {
    this.base = this.capture();
  }

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    map: GameMap,
    private readonly lights: SceneLights,
  ) {
    this.base = this.capture();
    this.flashlight = new THREE.SpotLight(0xfff2dc, 0, 30, 0.42, 0.45, 1.1);
    this.flashlight.position.set(0.15, -0.12, 0);
    const aim = new THREE.Object3D();
    aim.position.set(0, -0.05, -1);
    camera.add(this.flashlight, aim);
    this.flashlight.target = aim;

    const mat = new THREE.MeshLambertMaterial({ color: 0x5a2420, emissive: 0x3a0804 });
    const stripe = new THREE.MeshBasicMaterial({ color: 0xffb02e });
    for (const d of map.doors) {
      const b = d.box;
      const w = b.maxX - b.minX;
      const h = b.maxY - b.minY;
      const dz = b.maxZ - b.minZ;
      const obj = new THREE.Group();
      obj.position.set((b.minX + b.maxX) / 2, b.minY, (b.minZ + b.maxZ) / 2);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w - 0.02, h, dz + 0.04), mat);
      mesh.position.y = h / 2;
      // an amber band across the middle, on both faces, so a sealed door reads at a glance (kept on the model too)
      const band = new THREE.Mesh(new THREE.BoxGeometry(w > dz ? w : w + 0.06, 0.18, w > dz ? dz + 0.06 : dz), stripe);
      band.position.y = h / 2 + 0.2;
      obj.add(mesh, band);
      obj.visible = false;
      scene.add(obj);
      this.doors.push({ obj, y0: b.minY, drop: 0, on: false });
    }
    void this.loadDoor(map);
    for (const zn of map.zones) {
      if (!map.ventZone || zn.name !== map.ventZone) continue;
      // inset from the walls, floor and ceiling (the zone box is the tunnel's shell: faces there hide behind it)
      const IN = 0.35;
      const y0 = Math.max(zn.minY, 0) + 0.04;
      const h = Math.min(zn.maxY, 3) - 0.1 - y0;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(zn.maxX - zn.minX - 2 * IN, h, zn.maxZ - zn.minZ - 2 * IN), this.ventMat);
      mesh.position.set((zn.minX + zn.maxX) / 2, y0 + h / 2, (zn.minZ + zn.maxZ) / 2);
      mesh.renderOrder = 2;
      mesh.visible = false;
      scene.add(mesh);
      this.vents.push(mesh);
    }
  }

  /** B16d: the user's blast door, stretched to fill each doorway (its box hides; the amber band stays). */
  private async loadDoor(map: GameMap): Promise<void> {
    const src = await loadModel("blastdoor");
    if (!src) return;
    map.doors.forEach((door, i) => {
      const b = door.box;
      const w = b.maxX - b.minX;
      const dz = b.maxZ - b.minZ;
      const across = w > dz; // the doorway runs along X
      const m = fittedCopy(src, [Math.max(w, dz) - 0.02, b.maxY - b.minY, Math.min(w, dz) + 0.02], false);
      if (!across) m.rotation.y = Math.PI / 2; // the file's door spans X
      const d = this.doors[i]!;
      d.obj.children[0]!.visible = false;
      d.obj.add(m);
      this.doorModels++;
    });
  }

  /** B12: the vent haze is on (for the smoke test). */
  get ventShown(): boolean {
    return this.vents.some((m) => m.visible);
  }

  setVent(on: boolean): void {
    this.ventWant = on ? 1 : 0;
  }

  /** Which doors are sealed (from the snapshot). */
  setDoors(sealed: readonly number[]): void {
    this.doors.forEach((d, i) => {
      const on = sealed.includes(i);
      if (on && !d.on) d.drop = 1; // slam down from above
      d.on = on;
    });
  }

  setPower(off: boolean): void {
    this.darkWant = off ? 1 : 0;
  }

  update(dt: number): void {
    this.t += dt;
    // the vent haze rolls in over a second and clears over two, breathing a little while it lasts
    this.vent = this.ventWant ? Math.min(1, this.vent + dt) : Math.max(0, this.vent - dt / 2);
    this.ventMat.opacity = this.vent * (0.16 + 0.04 * Math.sin(this.t * 3));
    for (const m of this.vents) m.visible = this.vent > 0;
    for (const d of this.doors) {
      d.obj.visible = d.on;
      if (d.drop > 0) d.drop = Math.max(0, d.drop - dt / 0.3);
      d.obj.position.y = d.y0 + d.drop * d.drop * 2.6;
    }
    // lights die fast with a flicker, and come back over a second
    const prev = this.dark;
    // (B16a fix: compare with the target, not the level: at full dark ">" sent it down the fade-back branch each frame)
    this.dark = this.darkWant ? Math.min(1, this.dark + dt / 0.35) : Math.max(0, this.dark - dt / 1.0);
    if (this.dark === 0 && prev === 0) return;
    const L = this.lights;
    const b = this.base;
    const k = this.dark;
    const flicker = this.darkWant && k < 1 ? (Math.sin(this.t * 90) > 0 ? 1 : 0.4) : 1;
    const pulse = 0.75 + 0.25 * Math.sin(this.t * 2.2);
    const red = new THREE.Color(EMERGENCY);
    L.hemi.intensity = THREE.MathUtils.lerp(b.hemi, 0.22, k) * flicker;
    L.hemi.color.copy(b.hemiColor).lerp(new THREE.Color(0x6a3030), k);
    L.hemi.groundColor.copy(b.ground).lerp(new THREE.Color(0x140404), k);
    L.moon.intensity = THREE.MathUtils.lerp(b.moon, 0.05, k);
    L.points.forEach((p, i) => {
      p.intensity = THREE.MathUtils.lerp(b.points[i]!.i, b.points[i]!.i * 0.45 * pulse, k) * flicker;
      p.color.copy(b.points[i]!.c).lerp(red, k);
    });
    L.fog.near = THREE.MathUtils.lerp(b.near, 6, k);
    L.fog.far = THREE.MathUtils.lerp(b.far, 34, k);
    L.fog.color.copy(b.fog).lerp(new THREE.Color(0x050102), k);
    L.background.copy(b.bg).lerp(new THREE.Color(0x030102), k);
    this.flashlight.intensity = k * 60 * this.flashScale;
  }

  get darkness(): number {
    return this.dark;
  }

  get doorsShown(): number {
    return this.doors.filter((d) => d.on).length;
  }
}
