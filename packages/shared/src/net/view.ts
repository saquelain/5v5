import type { SimEvent, World } from "../sim/world.js";
import { snapMatch, snapPhantom, snapPlayer, type ServerMsg } from "./protocol.js";

export type SnapshotMsg = Extract<ServerMsg, { t: "snapshot" }>;

/**
 * Events only their owner may get (B7a): Scan Pulse and its marks show what YOU scanned, like on your screen.
 * Everything else in `SimEvent` is what anyone present would see or hear. (B8: sounds beyond hearing range too.)
 */
export function eventVisibleTo(e: SimEvent, viewer: number): boolean {
  if (e.e === "scan" || e.e === "scanMark") return e.owner === viewer;
  return true;
}

/**
 * The snapshot one viewer gets (B7a): every player's public part, the viewer's own private part, and only the
 * events meant for them. The offline worker and the server both build snapshots here, so they can't drift.
 * `events` = this tick's drained events (drain once, then build one snapshot per viewer).
 * It references live sim state: encode / postMessage it before the next step.
 */
export function snapshotFor(world: World, viewer: number, events: readonly SimEvent[]): SnapshotMsg {
  const m = world.match;
  return {
    t: "snapshot",
    tick: world.tick,
    players: [...world.players.values()].map((p) => snapPlayer(p, m, p.id === viewer)),
    phantoms: world.phantoms.map(snapPhantom), // B7b: one anonymous body list for enemies
    targets: world.dummies.map((d) => ({ id: d.id, x: d.x, y: d.y, z: d.z, crouched: d.crouched, alive: d.alive, hp: d.hp })),
    match: m ? snapMatch(m) : null,
    events: events.filter((e) => eventVisibleTo(e, viewer)),
  };
}
