import * as THREE from "three";
import { TICK_DT, eyeHeight, hitboxes, type Target } from "@echo/shared";

/** What the view needs to draw a body: a player, or a phantom (which must look the same). */
export interface BodySnap {
  id: number;
  name: string;
  squad: number;
  alive: boolean;
  move: { x: number; y: number; z: number; yaw: number; pitch: number; crouched: boolean; carrying?: boolean };
}

/** Squad colours. Squad 0 is always the local player's squad in the offline host. */
export const SQUAD_COLORS = [0x3ff2dc, 0xff7a3a, 0xe04aff, 0xffd23f];

/** A flashlight beam: an open cone, apex at the head, 9 m along -Z (forward). Additive, so it reads in the dark. */
const BEAM_GEO = new THREE.ConeGeometry(1.5, 9, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, -4.5);
const BEAM_MAT = new THREE.MeshBasicMaterial({ color: 0xfff2dc, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

/** Data Core look (placeholder): a bright cold-white glow, so a carrier is easy to spot. */
export const CORE_MAT = new THREE.MeshBasicMaterial({ color: 0xdff8ff });

interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouched: boolean;
}

interface Op {
  group: THREE.Group;
  body: THREE.Mesh;
  head: THREE.Mesh;
  tag: THREE.Sprite | null;
  /** PLACEHOLDER Data Core on the back while carrying (the user supplies the model: docs/ASSETS.md). */
  pack: THREE.Mesh;
  /** Flashlight beam (B6b Power Failure), pivoting with the view pitch. */
  beam: THREE.Object3D;
  crouched: boolean;
  prev: Pose;
  cur: Pose;
  t: number; // when `cur` arrived (ms)
  alive: boolean;
  deadT: number; // seconds since death, for the fall
  flash: number;
  snap: BodySnap;
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

function nameTag(text: string, color: number): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 48;
  const g = c.getContext("2d")!;
  g.font = "600 26px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = 5;
  g.strokeStyle = "rgba(0,0,0,0.8)";
  g.strokeText(text, 128, 24);
  g.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
  g.fillText(text, 128, 24);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(1.4, 0.26, 1);
  s.renderOrder = 10;
  return s;
}

/**
 * Other players as PLACEHOLDER box operatives (hitbox-sized, so what you see is what you can hit).
 * The user supplies the real models (docs/ASSETS.md). Interpolated between the last two snapshots.
 * Only teammates get a name tag (a tag through walls on an enemy would be a wallhack).
 */
export class OperativeView {
  private readonly ops = new Map<number, Op>();
  /** Power Failure: everyone's flashlight is on. */
  beams = false;
  private readonly bodyMat = new THREE.MeshLambertMaterial({ color: 0x5d636d });
  private readonly headMat = new THREE.MeshLambertMaterial({ color: 0x8a9099 });

  constructor(private readonly scene: THREE.Scene) {}

  private build(p: BodySnap, mySquad: number): Op {
    const color = SQUAD_COLORS[p.squad % SQUAD_COLORS.length]!;
    const hb = hitboxes({ x: 0, y: 0, z: 0, crouched: p.move.crouched });
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(hb.body.maxX - hb.body.minX, hb.body.maxY - hb.body.minY, hb.body.maxZ - hb.body.minZ), this.bodyMat.clone());
    body.position.y = (hb.body.minY + hb.body.maxY) / 2;
    const head = new THREE.Mesh(new THREE.BoxGeometry(hb.head.maxX - hb.head.minX, hb.head.maxY - hb.head.minY, hb.head.maxZ - hb.head.minZ), this.headMat.clone());
    head.position.y = (hb.head.minY + hb.head.maxY) / 2;
    const glow = new THREE.MeshBasicMaterial({ color });
    // visor (shows facing: -Z is forward) and a chest band in the squad colour
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.04), glow);
    visor.position.set(0, head.position.y + 0.02, hb.head.minZ - 0.01);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.62), glow);
    band.position.y = hb.body.maxY * 0.7;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.6), new THREE.MeshLambertMaterial({ color: 0x23272d }));
    gun.position.set(0.22, hb.body.maxY * 0.78, -0.35);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.22), CORE_MAT);
    pack.position.set(0, hb.body.maxY * 0.62, hb.body.maxZ + 0.13);
    pack.visible = !!p.move.carrying;
    const beam = new THREE.Object3D();
    beam.position.y = head.position.y;
    beam.add(new THREE.Mesh(BEAM_GEO, BEAM_MAT));
    beam.visible = false;
    group.add(body, head, visor, band, gun, pack, beam);
    let tag: THREE.Sprite | null = null;
    if (p.squad === mySquad) {
      tag = nameTag(p.name, color);
      tag.position.y = hb.head.maxY + 0.35;
      group.add(tag);
    }
    this.scene.add(group);
    const pose: Pose = { x: p.move.x, y: p.move.y, z: p.move.z, yaw: p.move.yaw, pitch: p.move.pitch, crouched: p.move.crouched };
    return { group, body, head, tag, pack, beam, crouched: p.move.crouched, prev: { ...pose }, cur: pose, t: performance.now(), alive: p.alive, deadT: p.alive ? 0 : 99, flash: 0, snap: p };
  }

  sync(players: BodySnap[], myId: number, mySquad: number, now: number): void {
    const seen = new Set<number>();
    for (const p of players) {
      if (p.id === myId) continue;
      seen.add(p.id);
      let op = this.ops.get(p.id);
      if (op && op.crouched !== p.move.crouched) {
        this.scene.remove(op.group);
        const keep = op;
        op = this.build(p, mySquad);
        op.prev = keep.prev;
        op.cur = keep.cur;
      }
      if (!op) {
        op = this.build(p, mySquad);
        this.ops.set(p.id, op);
      }
      this.ops.set(p.id, op);
      const next: Pose = { x: p.move.x, y: p.move.y, z: p.move.z, yaw: p.move.yaw, pitch: p.move.pitch, crouched: p.move.crouched };
      const jumped = Math.hypot(next.x - op.cur.x, next.z - op.cur.z) > 3; // respawn teleport: don't slide across the map
      op.prev = jumped ? next : this.pose(op, now);
      op.cur = next;
      op.t = now;
      if (op.alive && !p.alive) op.deadT = 0;
      if (!op.alive && p.alive) op.deadT = 0;
      op.alive = p.alive;
      op.snap = p;
      op.pack.visible = !!p.move.carrying;
    }
    for (const [id, op] of this.ops) {
      if (!seen.has(id)) {
        this.scene.remove(op.group);
        this.ops.delete(id);
      }
    }
  }

  /** Interpolated pose: from the previous to the latest snapshot over one tick. */
  private pose(op: Op, now: number): Pose {
    const k = Math.min(1, Math.max(0, (now - op.t) / (TICK_DT * 1000)));
    const a = op.prev;
    const b = op.cur;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, yaw: lerpAngle(a.yaw, b.yaw, k), pitch: a.pitch + (b.pitch - a.pitch) * k, crouched: b.crouched };
  }

  /** Eye position + view of a player, for the spectator camera. */
  view(id: number, now: number): { x: number; y: number; z: number; yaw: number; pitch: number } | null {
    const op = this.ops.get(id);
    if (!op) return null;
    const p = this.pose(op, now);
    return { x: p.x, y: p.y + eyeHeight(p), z: p.z, yaw: p.yaw, pitch: p.pitch };
  }

  /** What the local shot-effect trace can hit (living enemies, as drawn). */
  targets(mySquad: number, now: number): Target[] {
    const out: Target[] = [];
    for (const op of this.ops.values()) {
      if (!op.alive || op.snap.squad === mySquad) continue;
      const p = this.pose(op, now);
      out.push({ id: op.snap.id, kind: "player", x: p.x, y: p.y, z: p.z, crouched: p.crouched, alive: true });
    }
    return out;
  }

  /**
   * Flash the hit body: by id when the event names one (teammates), else the drawn body nearest the hit
   * point (an enemy is anonymous on the wire, B7b). Nothing within 2.5 m: no flash.
   */
  flashAt(id: number, x: number, z: number, head: boolean, now: number): void {
    if (id > 0 && this.ops.has(id)) return this.flash(id, head);
    const k = this.nearest(x, z, -1, now, 2.5);
    if (k) this.flash(k, head);
  }

  /** Key of the living drawn body nearest to (x, z), not of `notSquad`; 0 if none within `max` m. */
  nearest(x: number, z: number, notSquad: number, now: number, max = Infinity): number {
    let best = 0;
    let bestD = max;
    for (const [id, op] of this.ops) {
      if (!op.alive || op.snap.squad === notSquad) continue;
      const p = this.pose(op, now);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  flash(id: number, head: boolean): void {
    const op = this.ops.get(id);
    if (!op) return;
    op.flash = 0.08;
    ((head ? op.head : op.body).material as THREE.MeshLambertMaterial).emissive.setHex(head ? 0xff2020 : 0xffffff);
  }

  get beamsShown(): number {
    let n = 0;
    for (const op of this.ops.values()) if (op.beam.visible) n++;
    return n;
  }

  update(dt: number, now: number): void {
    for (const op of this.ops.values()) {
      const p = this.pose(op, now);
      op.group.position.set(p.x, p.y, p.z);
      op.group.rotation.set(0, p.yaw, 0);
      op.beam.visible = this.beams && op.alive;
      op.beam.rotation.x = p.pitch;
      if (op.alive) {
        op.group.visible = true;
        op.group.rotation.x = 0;
      } else {
        // fall over, then disappear (no ragdolls in a greybox)
        op.deadT += dt;
        op.group.rotation.x = -Math.min(1, op.deadT / 0.35) * (Math.PI / 2) * 0.95;
        op.group.visible = op.deadT < 2.5;
      }
      if (op.flash > 0) {
        op.flash -= dt;
        if (op.flash <= 0) {
          (op.body.material as THREE.MeshLambertMaterial).emissive.setHex(0);
          (op.head.material as THREE.MeshLambertMaterial).emissive.setHex(0);
        }
      }
    }
  }
}
