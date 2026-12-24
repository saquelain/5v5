import * as THREE from "three";
import { readyModel, type ModelName } from "./models";

/*
  B16e/B16f: the old magazine falls out of your gun and lies on the floor for a while (the user's gun packs ship
  one each, "to drop on the ground"; the shotgun has none). Render only: nobody else sees it and nothing collides with it.
*/

/** How long a dropped magazine stays, and the most lying about at once (the oldest goes first). */
export const DROP_LIFE = 20;
export const MAX_DROPS = 6;
const GRAVITY = 9.8;

export interface Fall {
  y: number;
  vy: number;
  settled: boolean;
}

/**
 * One step of a falling magazine onto a floor at `floorY` (its lowest point at `y`). It lands and stays: no bounce,
 * a magazine is heavy and the floor is concrete.
 */
export function fallStep(f: Fall, floorY: number, dt: number): Fall {
  if (f.settled) return f;
  const vy = f.vy - GRAVITY * dt;
  const y = f.y + vy * dt;
  return y <= floorY ? { y: floorY, vy: 0, settled: true } : { y, vy, settled: false };
}

interface Drop {
  obj: THREE.Object3D;
  fall: Fall;
  floorY: number;
  /** from its origin down to its lowest point, lying flat */
  under: number;
  vx: number;
  vz: number;
  spin: number;
  flat: THREE.Quaternion;
  life: number;
}

export class MagDrops {
  private readonly drops: Drop[] = [];
  /** Magazines dropped so far (tests). */
  dropped = 0;

  constructor(private readonly scene: THREE.Scene) {}

  get count(): number {
    return this.drops.length;
  }

  /** Drop magazine `model` at `pos` moving at `vel`, onto the floor at `floorY`, coming to rest turned to `yaw`. */
  drop(model: ModelName, pos: THREE.Vector3, vel: THREE.Vector3, floorY: number, yaw: number): boolean {
    const src = readyModel(model);
    if (!src) return false;
    if (this.drops.length >= MAX_DROPS) this.remove(this.drops[0]!);
    const obj = src.clone();
    // lying on its side: the file stands it up along +Y, thin along Z
    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, yaw + (Math.random() - 0.5) * 1.2, "YXZ"));
    obj.quaternion.copy(flat);
    obj.position.set(0, 0, 0);
    obj.updateMatrixWorld(true);
    const under = -new THREE.Box3().setFromObject(obj, true).min.y;
    obj.position.copy(pos);
    obj.quaternion.setFromEuler(new THREE.Euler(0, yaw, 0.3));
    this.scene.add(obj);
    this.drops.push({ obj, fall: { y: pos.y - 0.1, vy: vel.y, settled: false }, floorY, under, vx: vel.x, vz: vel.z, spin: 0, flat, life: DROP_LIFE });
    this.dropped++;
    return true;
  }

  update(dt: number): void {
    for (const d of [...this.drops]) {
      d.life -= dt;
      if (d.life <= 0) {
        this.remove(d);
        continue;
      }
      if (!d.fall.settled) {
        d.fall = fallStep(d.fall, d.floorY, dt);
        d.obj.position.x += d.vx * dt;
        d.obj.position.z += d.vz * dt;
        d.vx *= 0.9;
        d.vz *= 0.9;
        d.spin = Math.min(1, d.spin + dt * 3);
        d.obj.quaternion.slerp(d.flat, d.fall.settled ? 1 : d.spin * 0.5);
      }
      d.obj.position.y = d.fall.y + (d.fall.settled ? d.under : 0.1);
      // the last half second: shrink away
      if (d.life < 0.5) d.obj.scale.setScalar(Math.max(0.01, d.life / 0.5));
    }
  }

  private remove(d: Drop): void {
    this.scene.remove(d.obj);
    this.drops.splice(this.drops.indexOf(d), 1);
  }
}
