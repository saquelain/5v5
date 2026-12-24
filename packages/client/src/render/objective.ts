import * as THREE from "three";
import { MATCH, consoleBoxes, type GameMap, type MatchSnap } from "@echo/shared";
import { fittedCopy, loadModel, readyModel } from "./models";
import { CORE_MAT } from "./operatives";

const AMBER = 0xffb02e;
/** B16d: the Data Core model's size on the floor (m): a tall cell, readable at 30 m by its glowing strips. */
const CORE_SIZE: [number, number, number] = [0.42, 0.66, 0.42];
const CORE_LIFT = 0.38; // floats this high (its bottom), bobbing

/**
 * BLACKSITE objectives in the world (B6a), with the user's models since B16d (boxes until they load):
 * - a core on the floor (at its site or dropped): the Data Core model, slowly turning, with a thin light beam above;
 * - each terminal: the console model on its solid console box (shared map, B16d), its screens amber and bright
 *   while active, dimmer for the next one, cold and dim otherwise; a floor ring of the extraction radius and a beam.
 * A carried core is drawn on the carrier (OperativeView), not here.
 */
export class ObjectiveView {
  private readonly cores = new Map<number, THREE.Group>();
  private readonly terminals: { ring: THREE.Mesh; beam: THREE.Mesh; mat: THREE.MeshBasicMaterial; console: THREE.Group; screens: THREE.MeshStandardMaterial[]; glow: THREE.MeshBasicMaterial }[] = [];
  private readonly coreGeo = new THREE.BoxGeometry(0.38, 0.38, 0.38);
  private readonly beamGeo = new THREE.CylinderGeometry(0.04, 0.04, 9, 6, 1, true);
  private readonly coreBeamMat = new THREE.MeshBasicMaterial({ color: 0xdff8ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  private t = 0;
  /** B16d: the terminals now drawn with the console model (for the smoke test). */
  terminalModels = 0;

  constructor(
    private readonly scene: THREE.Scene,
    map: GameMap,
  ) {
    const ringGeo = new THREE.RingGeometry(MATCH.terminalRadius - 0.12, MATCH.terminalRadius, 48);
    const boxes = consoleBoxes(map.boxes);
    const consoleMat = new THREE.MeshLambertMaterial({ color: 0x3a4048 });
    map.terminals.forEach((p, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false });
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.x, p.y + 0.03, p.z);
      const beam = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
      beam.position.set(p.x, p.y + 4.5, p.z);
      // the console: a box with a glowing screen strip until the model loads (its collider is the shared map's box)
      const b = boxes[i]!;
      const w = b.maxX - b.minX;
      const h = b.maxY - b.minY;
      const d = b.maxZ - b.minZ;
      const con = new THREE.Group();
      con.position.set((b.minX + b.maxX) / 2, b.minY, (b.minZ + b.maxZ) / 2);
      con.rotation.y = p.yaw ?? 0;
      const glow = new THREE.MeshBasicMaterial({ color: AMBER });
      const box = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, d), h, Math.min(w, d)), consoleMat);
      box.position.y = h / 2;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, d) * 0.8, 0.12, 0.02), glow);
      strip.position.set(0, h * 0.8, -Math.min(w, d) / 2 - 0.011); // on its screen side (yaw faces -Z)
      con.add(box, strip);
      scene.add(ring, beam, con);
      this.terminals.push({ ring, beam, mat, console: con, screens: [], glow });
    });
    void this.loadModels(map);
  }

  /** B16d: swap the console boxes for the terminal model; cores pick up the core model as they are made. */
  private async loadModels(map: GameMap): Promise<void> {
    const [term] = await Promise.all([loadModel("terminal"), loadModel("datacore")]);
    if (term) {
      const boxes = consoleBoxes(map.boxes);
      this.terminals.forEach((t, i) => {
        const b = boxes[i]!;
        const w = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
        const d = Math.min(b.maxX - b.minX, b.maxZ - b.minZ);
        const m = fittedCopy(term, [w, b.maxY - b.minY, d], true);
        m.rotation.y = Math.PI; // the file's screens face +Z; the console group faces -Z
        // its own screen materials (the emissive ones), so each terminal lights up on its own
        m.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const s = mesh.material as THREE.MeshStandardMaterial;
          if (s.isMeshStandardMaterial && s.emissiveMap && !s.map) {
            mesh.material = s.clone();
            t.screens.push(mesh.material as THREE.MeshStandardMaterial);
          }
        });
        for (const c of t.console.children) c.visible = false;
        t.console.add(m);
        this.terminalModels++;
      });
    }
    // cores already on the floor get the model now; later ones in sync()
    const core = readyModel("datacore");
    if (core) for (const g of this.cores.values()) this.dressCore(g, core);
  }

  private dressCore(g: THREE.Group, core: THREE.Group): void {
    const spin = g.children[0]!;
    if (spin.userData.model) return;
    for (const c of spin.children) c.visible = false;
    const m = fittedCopy(core, CORE_SIZE, true);
    m.position.y = -CORE_SIZE[1] / 2; // the spin group is at the core's middle
    spin.add(m);
    spin.userData.model = true;
  }

  sync(m: MatchSnap | null): void {
    const seen = new Set<number>();
    for (const c of m?.cores ?? []) {
      if (c.state === "carried") continue;
      seen.add(c.id);
      let g = this.cores.get(c.id);
      if (!g) {
        g = new THREE.Group();
        const spin = new THREE.Group(); // turns and bobs; holds the box, or the model once it has loaded
        spin.position.y = CORE_LIFT + CORE_SIZE[1] / 2;
        spin.add(new THREE.Mesh(this.coreGeo, CORE_MAT));
        const beam = new THREE.Mesh(this.beamGeo, this.coreBeamMat);
        beam.position.y = 5.2;
        g.add(spin, beam);
        const core = readyModel("datacore");
        if (core) this.dressCore(g, core);
        this.scene.add(g);
        this.cores.set(c.id, g);
      }
      g.position.set(c.x, c.y, c.z);
    }
    for (const [id, g] of this.cores) {
      if (seen.has(id)) continue;
      this.scene.remove(g);
      this.cores.delete(id);
    }
    this.terminals.forEach((t, i) => {
      const active = !!m && i === m.terminal;
      const next = !!m && i === m.nextTerminal;
      t.beam.visible = active || next;
      (t.beam.material as THREE.MeshBasicMaterial).opacity = active ? 0.45 : 0.15;
      t.mat.opacity = active ? 0.85 : next ? 0.4 : 0.12;
      // screens: amber and bright on the active terminal, dimmer amber on the next, cold and dim on the rest
      const k = active ? 2.2 : next ? 0.9 : 0.35;
      for (const s of t.screens) s.emissive.setHex(active || next ? AMBER : 0x6f8fb0).multiplyScalar(k);
      t.glow.color.setHex(active ? AMBER : next ? 0x8a6020 : 0x2a3a48);
    });
  }

  update(dt: number): void {
    this.t += dt;
    for (const g of this.cores.values()) {
      const spin = g.children[0]!;
      spin.rotation.y = this.t * 1.2;
      spin.position.y = CORE_LIFT + CORE_SIZE[1] / 2 + Math.sin(this.t * 2.4) * 0.06;
    }
  }

  get coresShown(): number {
    return this.cores.size;
  }

  /** B16d: cores on the floor drawn with the core model (for the smoke test). */
  get coreModels(): number {
    return [...this.cores.values()].filter((g) => g.children[0]!.userData.model).length;
  }
}
