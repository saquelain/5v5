import * as THREE from "three";
import { MATCH, type GameMap, type MatchSnap } from "@echo/shared";
import { CORE_MAT } from "./operatives";

const AMBER = 0xffb02e;

/**
 * BLACKSITE objectives in the world (B6a), PLACEHOLDER art until the user's Data Core model arrives (docs/ASSETS.md):
 * - a core on the floor (at its site or dropped): a slowly turning glowing box with a thin light beam above it;
 * - each terminal: a floor ring of the extraction radius, bright amber + beam while active, dim otherwise.
 * A carried core is drawn on the carrier (OperativeView), not here.
 */
export class ObjectiveView {
  private readonly cores = new Map<number, THREE.Group>();
  private readonly terminals: { ring: THREE.Mesh; beam: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly coreGeo = new THREE.BoxGeometry(0.38, 0.38, 0.38);
  private readonly beamGeo = new THREE.CylinderGeometry(0.04, 0.04, 9, 6, 1, true);
  private readonly coreBeamMat = new THREE.MeshBasicMaterial({ color: 0xdff8ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  private t = 0;

  constructor(
    private readonly scene: THREE.Scene,
    map: GameMap,
  ) {
    const ringGeo = new THREE.RingGeometry(MATCH.terminalRadius - 0.12, MATCH.terminalRadius, 48);
    for (const p of map.terminals) {
      const mat = new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false });
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.x, p.y + 0.03, p.z);
      const beam = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
      beam.position.set(p.x, p.y + 4.5, p.z);
      scene.add(ring, beam);
      this.terminals.push({ ring, beam, mat });
    }
  }

  sync(m: MatchSnap | null): void {
    const seen = new Set<number>();
    for (const c of m?.cores ?? []) {
      if (c.state === "carried") continue;
      seen.add(c.id);
      let g = this.cores.get(c.id);
      if (!g) {
        g = new THREE.Group();
        const box = new THREE.Mesh(this.coreGeo, CORE_MAT);
        box.position.y = 0.7;
        const beam = new THREE.Mesh(this.beamGeo, this.coreBeamMat);
        beam.position.y = 5.2;
        g.add(box, beam);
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
    });
  }

  update(dt: number): void {
    this.t += dt;
    for (const g of this.cores.values()) {
      const box = g.children[0]!;
      box.rotation.y = this.t * 1.2;
      box.position.y = 0.7 + Math.sin(this.t * 2.4) * 0.06;
    }
  }

  get coresShown(): number {
    return this.cores.size;
  }
}
