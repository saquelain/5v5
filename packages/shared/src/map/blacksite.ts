import { aabb } from "../math/aabb.js";
import { placeConsoles } from "./consoles.js";
import type { GameMap, MapBox, MapDoor, MapLight, MapPoint, Material, Zone } from "./types.js";

/*
  THE BLACKSITE — greybox (B1).
  70 × 70 m, x east, z south, y up. 3×3 grid of cells split at x/z = ±12:
    corners = squad yards (open air), edges = rooms with 4.5 m ceilings
    (N Security Checkpoint, E Server Room, S Laboratory, W Medical Bay),
    centre = Reactor Chamber atrium (9 m tall) with a catwalk ring at 4.5 m.
  Maintenance tunnels run behind each edge room along the outer wall (2.6 m ceiling).
  Observation Deck sits above the Checkpoint, looking into the atrium through a window.
  The layout is 4-fold rotationally symmetric ("pinwheel") except: deck + its
  exterior stair (north/NE) and the two atrium stairs (2-fold).
  Most geometry is written once in the canonical NORTH frame and rotated with rot().
*/

const H_UP = 4.5; // upper floor surface height
const SLAB = 0.3;
const WALL_T = 0.4;
const DOOR_H = 2.8;
const TUNNEL_H = 2.6;
const FULL_H = 9;

type Opening = [u0: number, u1: number, v0: number, v1: number];

const boxes: MapBox[] = [];
const decor: MapBox[] = [];

function box(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  mat: Material,
  list: MapBox[] = boxes,
): void {
  list.push({ ...aabb(x0, y0, z0, x1, y1, z1), mat });
}

/** Rotate (x,z) by k quarter turns: (x,z) -> (-z,x). N -> E -> S -> W. */
function rotXZ(k: number, x: number, z: number): [number, number] {
  let a = x;
  let b = z;
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) [a, b] = [-b, a];
  return [a, b];
}

/** Rotated box helper: coordinates are given in the canonical north frame. */
function rbox(k: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: Material, list = boxes): void {
  const [ax, az] = rotXZ(k, x0, z0);
  const [bx, bz] = rotXZ(k, x1, z1);
  box(ax, y0, az, bx, y1, bz, mat, list);
}

function rpoint(k: number, x: number, y: number, z: number, yaw = 0, name?: string): MapPoint {
  const [rx, rz] = rotXZ(k, x, z);
  const p: MapPoint = { x: rx, y, z: rz, yaw: yaw - (k * Math.PI) / 2 };
  if (name) p.name = name;
  return p;
}

/** Split a wall rectangle [u0,u1]×[y0,y1] around rectangular openings. */
function wallPieces(u0: number, u1: number, y0: number, y1: number, ops: Opening[]): Opening[] {
  const cuts = new Set<number>([u0, u1]);
  for (const o of ops) {
    if (o[0] > u0 && o[0] < u1) cuts.add(o[0]);
    if (o[1] > u0 && o[1] < u1) cuts.add(o[1]);
  }
  const us = [...cuts].sort((a, b) => a - b);
  const out: Opening[] = [];
  for (let i = 0; i < us.length - 1; i++) {
    const a = us[i]!;
    const b = us[i + 1]!;
    const active = ops.filter((o) => o[0] <= a && o[1] >= b).sort((p, q) => p[2] - q[2]);
    let y = y0;
    for (const o of active) {
      if (o[2] > y) out.push([a, b, y, Math.min(o[2], y1)]);
      y = Math.max(y, o[3]);
    }
    if (y < y1) out.push([a, b, y, y1]);
  }
  return out;
}

/** Wall running along X at depth z (canonical frame), rotated by k. */
function wallX(k: number, z: number, x0: number, x1: number, y0: number, y1: number, ops: Opening[], mat: Material = "wall"): void {
  for (const [a, b, c, d] of wallPieces(x0, x1, y0, y1, ops)) rbox(k, a, c, z - WALL_T / 2, b, d, z + WALL_T / 2, mat);
}

/** Wall running along Z at x (canonical frame), rotated by k. */
function wallZ(k: number, x: number, z0: number, z1: number, y0: number, y1: number, ops: Opening[], mat: Material = "wall"): void {
  for (const [a, b, c, d] of wallPieces(z0, z1, y0, y1, ops)) rbox(k, x - WALL_T / 2, c, a, x + WALL_T / 2, d, b, mat);
}

/** Straight stair of solid steps. Rises from (start) toward `dir` until height `rise`. */
function stairs(x0: number, z0: number, x1: number, z1: number, dir: "+x" | "-x" | "+z" | "-z", rise: number, mat: Material = "metal"): void {
  const steps = Math.round(rise / 0.3);
  const along = dir === "+x" || dir === "-x" ? x1 - x0 : z1 - z0;
  const tread = along / steps;
  for (let i = 0; i < steps; i++) {
    const h = ((i + 1) * rise) / steps;
    const s = dir === "+x" || dir === "+z" ? i : steps - 1 - i;
    if (dir === "+x" || dir === "-x") box(x0 + s * tread, 0, z0, x0 + (s + 1) * tread, h, z1, mat);
    else box(x0, 0, z0 + s * tread, x1, h, z0 + (s + 1) * tread, mat);
  }
}

const ROOM_NAMES = ["Security Checkpoint", "Server Room", "Laboratory", "Medical Bay"];
const YARD_NAMES = ["Yard Alpha", "Yard Bravo", "Yard Charlie", "Yard Delta"];

// ---------------------------------------------------------------- shell
box(-35, -1, -35, 35, 0, 35, "floor"); // ground
box(-36, -1, -36, -35, FULL_H + 1, 36, "concrete");
box(35, -1, -36, 36, FULL_H + 1, 36, "concrete");
box(-35, -1, -36, 35, FULL_H + 1, -35, "concrete");
box(-35, -1, 35, 35, FULL_H + 1, 36, "concrete");

const zones: Zone[] = [];
const spawns: MapPoint[][] = [];
const coreSites: MapPoint[] = [];
const terminals: MapPoint[] = [];
const lights: MapLight[] = [];
const doors: MapDoor[] = [];

/** A sealable door filling an opening (canonical frame), the wall's thickness. */
function door(k: number, x0: number, z0: number, x1: number, z1: number, name: string): void {
  const [ax, az] = rotXZ(k, x0, z0);
  const [bx, bz] = rotXZ(k, x1, z1);
  doors.push({ box: aabb(Math.min(ax, bx), 0, Math.min(az, bz), Math.max(ax, bx), DOOR_H, Math.max(az, bz)), name });
}

// ---------------------------------------------------------------- per-quadrant geometry
for (let k = 0; k < 4; k++) {
  const isNorth = k === 0;

  // (a) atrium wall between this room and the reactor: pinwheel door at +x half.
  const atriumOps: Opening[] = [[2, 5, 0, DOOR_H]];
  if (isNorth) {
    atriumOps.push([-1.5, 1.5, H_UP, H_UP + DOOR_H]); // deck door onto north catwalk
    atriumOps.push([-9, -3, H_UP + 1.0, H_UP + 2.3]); // observation window
  }
  wallX(k, -12, -12.2, 12.2, 0, FULL_H, atriumOps, "concrete");

  // (b) room / tunnel wall with a low maintenance hatch.
  wallX(k, -31, -12, 12, 0, H_UP - SLAB, [[-1.5, 1.5, 0, 2.4]]);
  // (c) tunnel ceiling (north: solid mass up to the deck ceiling, forming the deck's back wall)
  rbox(k, -12, TUNNEL_H, -35, 12, isNorth ? 7.8 : H_UP, -31.2, "concrete");
  // tunnel floor grate (decor; the sound material comes from the zone)
  rbox(k, -12, 0, -35, 12, 0.02, -31.2, "grate", decor);
  // (d) room ceiling / north: Observation Deck floor
  rbox(k, -12, H_UP - SLAB, -31, 12, H_UP, -12, isNorth ? "grate" : "concrete");

  // (e) wall to the "left" yard (canonical x = -12), tunnel mouth + door
  wallZ(k, -12, -35, -12.2, 0, FULL_H, [
    [-35, -31.2, 0, TUNNEL_H],
    [-24, -21, 0, DOOR_H],
  ]);
  // (f) wall to the "right" yard (canonical x = +12), tunnel mouth + door (+ deck door on north)
  const rightOps: Opening[] = [
    [-35, -31.2, 0, TUNNEL_H],
    [-28, -25, 0, DOOR_H],
  ];
  if (isNorth) rightOps.push([-21, -18, H_UP, H_UP + DOOR_H]);
  wallZ(k, 12, -35, -12.2, 0, FULL_H, rightOps);
  // the room's 3 ground doors can be sealed by a Lockdown (B6b); hatches and tunnel mouths never are
  door(k, 2, -12 - WALL_T / 2, 5, -12 + WALL_T / 2, `${ROOM_NAMES[k]} / Reactor`);
  door(k, -12 - WALL_T / 2, -24, -12 + WALL_T / 2, -21, `${ROOM_NAMES[k]} / ${YARD_NAMES[k]}`);
  door(k, 12 - WALL_T / 2, -28, 12 + WALL_T / 2, -25, `${ROOM_NAMES[k]} / ${YARD_NAMES[(k + 1) % 4]}`);

  // ---- yard props (yard k is the one at canonical x<-12, z<-12)
  rbox(k, -18.6, 0, -30.6, -17.4, 1.2, -29.4, "crate");
  rbox(k, -30.6, 0, -18.6, -29.4, 1.2, -17.4, "crate");
  rbox(k, -23.2, 0, -22.6, -20.8, 1.0, -21.4, "concrete"); // low cover wall
  rbox(k, -29, 0, -29, -27.8, 2.4, -27.8, "crate"); // stacked crate near spawn
  rbox(k, -16, 0, -16, -14.8, 1.2, -14.8, "hazard");

  // spawns face the reactor
  spawns.push([rpoint(k, -25.5, 0, -24, (-3 * Math.PI) / 4), rpoint(k, -24, 0, -25.5, (-3 * Math.PI) / 4)]);
  zones.push(zoneRect(k, YARD_NAMES[k]!, -35, -35, -12, -12, -1, FULL_H + 1));
  zones.push(zoneRect(k, "Maintenance Tunnels", -12, -35, 12, -31, -1, TUNNEL_H));
  zones.push(zoneRect(k, ROOM_NAMES[k]!, -12, -31, 12, -12, -1, H_UP - SLAB));

  const roomLight = rpoint(k, 0, 3.9, -21.5);
  lights.push({ x: roomLight.x, y: roomLight.y, z: roomLight.z, color: [0xdfe8ff, 0x9fd8ff, 0xf2f6ff, 0xffe2c4][k]!, intensity: 14, distance: 22 });
  // ceiling light strips (decor)
  rbox(k, -6, H_UP - SLAB - 0.04, -22, 6, H_UP - SLAB, -21.6, "accent", decor);
}

function zoneRect(k: number, name: string, x0: number, z0: number, x1: number, z1: number, minY: number, maxY: number): Zone {
  const [ax, az] = rotXZ(k, x0, z0);
  const [bx, bz] = rotXZ(k, x1, z1);
  return { name, minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz), minY, maxY };
}

// ---------------------------------------------------------------- room props (each room has its own identity)
// N — Security Checkpoint: scanner counters and pillars
box(-8, 0, -22.5, -2.5, 1.1, -21.5, "metal");
box(2.5, 0, -22.5, 8, 1.1, -21.5, "metal");
for (const [x, z] of [[-8, -27], [8, -27], [-8, -16], [8, -16]] as const) box(x - 0.5, 0, z - 0.5, x + 0.5, H_UP - SLAB, z + 0.5, "concrete");
// E — Server Room: rows of racks (x 15..28 is the room, z -12..12)
for (const z of [-8, -3, 3, 8]) {
  box(16, 0, z - 0.5, 21, 2.2, z + 0.5, "metal");
  box(23, 0, z - 0.5, 28, 2.2, z + 0.5, "metal");
}
// S — Laboratory: work benches and a specimen tank
for (const [x, z] of [[-7, 17], [-7, 24], [7, 17], [7, 24]] as const) box(x - 2, 0, z - 1, x + 2, 0.95, z + 1, "metal");
box(-1.5, 0, 19.5, 1.5, 3, 22.5, "glass");
// W — Medical Bay: beds and privacy partitions
for (const z of [-7, -2.5, 2.5, 7]) box(-27, 0, z - 0.6, -24.8, 0.7, z + 0.6, "metal");
box(-20, 0, -6, -19.8, 2.4, 6, "wall");
box(-17, 0, -10, -15, 1.0, -8, "crate");
box(-17, 0, 8, -15, 1.0, 10, "crate");

// ---------------------------------------------------------------- Reactor Chamber (atrium)
box(-2, 0, -2, 2, 7, 2, "accent"); // reactor core column
box(-2.6, 0, -2.6, 2.6, 0.6, 2.6, "metal"); // base plinth
box(-1.5, 0, -5.3, 1.5, 1.1, -4.7, "concrete");
box(-1.5, 0, 4.7, 1.5, 1.1, 5.3, "concrete");
box(-5.3, 0, -1.5, -4.7, 1.1, 1.5, "concrete");
box(4.7, 0, -1.5, 5.3, 1.1, 1.5, "concrete");
box(5.5, 0, -7, 6.7, 1.2, -5.8, "crate");
box(-6.7, 0, 5.8, -5.5, 1.2, 7, "crate");

// catwalk ring (top at H_UP)
box(-12, H_UP - SLAB, -12, 12, H_UP, -9, "grate");
box(-12, H_UP - SLAB, 9, 12, H_UP, 12, "grate");
box(-12, H_UP - SLAB, -9, -9, H_UP, 9, "grate");
box(9, H_UP - SLAB, -9, 12, H_UP, 9, "grate");
// railings (0.9 m: jumpable), gaps where the stairs arrive
const RAIL = 0.9;
box(-6.5, H_UP, -9.15, 9, H_UP + RAIL, -9, "metal"); // N
box(-9, H_UP, 9, 6.5, H_UP + RAIL, 9.15, "metal"); // S
box(-9.15, H_UP, -7, -9, H_UP + RAIL, 9, "metal"); // W
box(9, H_UP, -9, 9.15, H_UP + RAIL, 7, "metal"); // E
// atrium stairs: run along the catwalk's inner edge so no ground door is blocked
stairs(-9, -9, -2.7, -7, "-x", H_UP); // top at the NW corner
stairs(2.7, 7, 9, 9, "+x", H_UP); // top at the SE corner
// exterior stair in Yard Bravo (NE) up to the Observation Deck's side door
stairs(12.2, -21, 18.5, -18, "-x", H_UP, "concrete");

// Observation Deck ceiling + its glass railing toward the window
box(-12, 7.8, -31, 12, 8.1, -12.2, "concrete");

zones.push({ name: "Observation Deck", minX: -12, maxX: 12, minZ: -31, maxZ: -12, minY: H_UP - 0.5, maxY: 7.8 });
zones.push({ name: "Reactor Catwalk", minX: -12, maxX: 12, minZ: -12, maxZ: 12, minY: H_UP - 0.5, maxY: FULL_H + 1 });
zones.push({ name: "Reactor Chamber", minX: -12, maxX: 12, minZ: -12, maxZ: 12, minY: -1, maxY: H_UP - 0.5 });

// atrium light strips + reactor glow
box(-0.3, 7, -0.3, 0.3, FULL_H, 0.3, "accent", decor);
lights.push({ x: 0, y: 5.5, z: 0, color: 0x2fe6d0, intensity: 40, distance: 26 });
lights.push({ x: 0, y: 6.6, z: -21.5, color: 0xffb36b, intensity: 10, distance: 16 });

// ---------------------------------------------------------------- objectives (used from B6)
coreSites.push(
  { x: 0, y: 0, z: -17, name: "Checkpoint" },
  { x: 25.5, y: 0, z: 0, name: "Server Room" },
  { x: 0, y: 0, z: 28, name: "Laboratory" },
  { x: -22, y: 0, z: 0, name: "Medical Bay" },
  { x: -6, y: 0, z: -33, name: "North Tunnel" },
  { x: -10.5, y: H_UP, z: 0, name: "West Catwalk" },
);
terminals.push(
  { x: -6, y: H_UP, z: -26, name: "Observation Deck" },
  { x: 6.5, y: 0, z: 0, name: "Reactor Floor" },
  { x: 33, y: 0, z: 6, name: "East Tunnel" },
);

placeConsoles(boxes, terminals); // B16d: solid terminal consoles (after every other box, so they see the walls)

export const BLACKSITE: GameMap = {
  name: "THE BLACKSITE",
  boxes,
  decor,
  zones,
  spawns,
  coreSites,
  terminals,
  surgeSite: { x: -6.5, y: 0, z: 0, name: "Reactor Floor West" },
  ventZone: "Maintenance Tunnels",
  lights,
  doors,
  bounds: aabb(-35, -1, -35, 35, FULL_H + 1, 35),
};

/** Name of the zone containing a point (first match wins, so specific zones are listed first). */
export function zoneAt(map: GameMap, x: number, y: number, z: number): string {
  for (const zn of map.zones) {
    if (x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ && y >= zn.minY && y <= zn.maxY) return zn.name;
  }
  return "";
}
