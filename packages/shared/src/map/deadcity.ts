import { aabb } from "../math/aabb.js";
import { placeConsoles } from "./consoles.js";
import type { GameMap, MapBox, MapDoor, MapLight, MapPoint, MapProp, Material, PropModel, Zone } from "./types.js";

/*
  DEAD CITY — greybox (B14a). An original, abandoned, sun-baked desert town (the user's pick, 2026-12-23).
  76 × 76 m, x east, z south, y up; 3 levels: the Cisterns under the plaza (floor -3.4), the streets (0), the roofs (4).
  Split at x/z = ±13 and ±16:
    corners    = the four squad courtyards (open air, 25 × 25 m), where each squad spawns;
    edges      = four buildings, x -13..13 × z -32..-16 in the north frame (Covered Bazaar N, Old Hotel E,
                 Bathhouse S, Water Works W): one tall ground floor, a walkable roof behind a 1 m parapet;
    behind     = a 6 m back alley along the outer wall, joining two courtyards (the flank);
    centre     = the Market Ring (open street, 32 × 32 m) around the Clock Plaza; the Cisterns lie under the plaza,
                 4 stairwells down, the Vent Purge's zone.
  Routes out of a courtyard: the corner gate to the ring (mid), the two back alleys, a ground door into each
  neighbouring building, and an outside stair up to one roof. Every building has 5 ground doors (4 can seal) and a
  roof reached by two stairs (one outside, one inside up a hatch); the Cisterns have 4 stairwells. Longest sightline: roof to far roof, about 60 m.
  Pinwheel-symmetric: each quarter is written once in the NORTH frame and rotated with rot(), like the Blacksite.
*/

const ROOF = 4; // roof surface
const SLAB = 0.3;
const WALL_T = 0.4;
const DOOR_H = 2.8;
const PARAPET = 1.0;
const OUTER = 38; // inner face of the town wall
const WALL_TOP = 10;
const CIS = -3.4; // the Cisterns' floor
const CIS_TOP = -0.4; // underside of the plaza slab
const R = 10; // the Cisterns under the plaza: x, z in [-R, R]

type Opening = [u0: number, u1: number, v0: number, v1: number];

const boxes: MapBox[] = [];
const decor: MapBox[] = [];
const zones: Zone[] = [];
const spawns: MapPoint[][] = [];
const coreSites: MapPoint[] = [];
const terminals: MapPoint[] = [];
const lights: MapLight[] = [];
const doors: MapDoor[] = [];

/** B14b `look`: render only: the prop this box is drawn as, or the prop that already shows this decor box. */
type Look = { prop?: MapProp; partOf?: PropModel };
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: Material, list: MapBox[] = boxes, look?: Look): void {
  list.push({ ...aabb(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1)), mat, ...look });
}

/** B14b: a prop, as written in the north frame (yaw 0 = its front looks north, along -z). */
const prop = (model: PropModel, yaw = 0, more?: Omit<MapProp, "model" | "yaw">): Look => ({ prop: { model, yaw, ...more } });
const partOf = (model: PropModel): Look => ({ partOf: model });

/** Rotate (x,z) by k quarter turns: (x,z) -> (-z,x). N -> E -> S -> W. */
function rot(k: number, x: number, z: number): [number, number] {
  let a = x;
  let b = z;
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) [a, b] = [-b, a];
  return [a, b];
}

function rbox(k: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: Material, list = boxes, look?: Look): void {
  const [ax, az] = rot(k, x0, z0);
  const [bx, bz] = rot(k, x1, z1);
  // a quarter turn of the frame turns a prop the other way about Y (rot takes +z to -x: a yaw of -π/2)
  const turned = look?.prop ? { ...look, prop: { ...look.prop, yaw: look.prop.yaw - (k * Math.PI) / 2 } } : look;
  box(ax, y0, az, bx, y1, bz, mat, list, turned);
}

function rpoint(k: number, x: number, y: number, z: number, name?: string, yaw = 0): MapPoint {
  const [rx, rz] = rot(k, x, z);
  const p: MapPoint = { x: rx, y, z: rz, yaw: yaw - (k * Math.PI) / 2 };
  if (name) p.name = name;
  return p;
}

function rzone(k: number, name: string, x0: number, z0: number, x1: number, z1: number, minY: number, maxY: number): Zone {
  const [ax, az] = rot(k, x0, z0);
  const [bx, bz] = rot(k, x1, z1);
  return { name, minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz), minY, maxY };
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

/** Wall along X at depth z (north frame), rotated by k. */
function wallX(k: number, z: number, x0: number, x1: number, y0: number, y1: number, ops: Opening[], mat: Material = "wall"): void {
  for (const [a, b, c, d] of wallPieces(x0, x1, y0, y1, ops)) rbox(k, a, c, z - WALL_T / 2, b, d, z + WALL_T / 2, mat);
}

/** Wall along Z at x (north frame), rotated by k. */
function wallZ(k: number, x: number, z0: number, z1: number, y0: number, y1: number, ops: Opening[], mat: Material = "wall"): void {
  for (const [a, b, c, d] of wallPieces(z0, z1, y0, y1, ops)) rbox(k, x - WALL_T / 2, c, a, x + WALL_T / 2, d, b, mat);
}

/**
 * A straight stair in the north frame (rotated by k): 1 m treads from `from` to `to` (whole metres, on whole-metre
 * lines), rising evenly from y0 to y1. B14a: treads must be a metre and sit on the nav graph's 1 m grid, so the body
 * standing on a node's column touches one tread only; with shorter treads the nav node takes the higher tread's height,
 * the movement settles on the lower one, and the graph drops the edge (bots never climbed). Rise ≤ PLAYER.stepHeight.
 */
function rstairs(k: number, along: "x" | "z", from: number, to: number, w0: number, w1: number, y0: number, y1: number, mat: Material = "concrete"): void {
  const n = Math.abs(to - from);
  const dir = Math.sign(to - from);
  for (let i = 0; i < n; i++) {
    const a = from + i * dir;
    const b = a + dir;
    const h = y0 + ((i + 1) * (y1 - y0)) / n;
    if (along === "x") rbox(k, a, y0 - 1, w0, b, h, w1, mat);
    else rbox(k, w0, y0 - 1, a, w1, h, b, mat);
  }
}

/** A sealable door filling an opening (north frame), the wall's thickness. */
function door(k: number, x0: number, z0: number, x1: number, z1: number, name: string): void {
  const [ax, az] = rot(k, x0, z0);
  const [bx, bz] = rot(k, x1, z1);
  doors.push({ box: aabb(Math.min(ax, bx), 0, Math.min(az, bz), Math.max(ax, bx), DOOR_H, Math.max(az, bz)), name });
}

const BUILDINGS = ["Covered Bazaar", "Old Hotel", "Bathhouse", "Water Works"];
const COURTS = ["Caravan Yard", "Palm Court", "Well Court", "Kiln Yard"];
const ALLEYS = ["North Alley", "East Alley", "South Alley", "West Alley"];

// ---------------------------------------------------------------- the town wall and the ground (a hole for the Cisterns)
box(-OUTER - 1, -1, -OUTER - 1, -OUTER, WALL_TOP, OUTER + 1, "concrete");
box(OUTER, -1, -OUTER - 1, OUTER + 1, WALL_TOP, OUTER + 1, "concrete");
box(-OUTER, -1, -OUTER - 1, OUTER, WALL_TOP, -OUTER, "concrete");
box(-OUTER, -1, OUTER, OUTER, WALL_TOP, OUTER + 1, "concrete");
box(-OUTER, -1, -OUTER, OUTER, 0, -R, "floor");
box(-OUTER, -1, R, OUTER, 0, OUTER, "floor");
box(-OUTER, -1, -R, -R, 0, R, "floor");
box(R, -1, -R, OUTER, 0, R, "floor");

// ---------------------------------------------------------------- per-quarter geometry
for (let k = 0; k < 4; k++) {
  const B = BUILDINGS[k]!;
  const left = COURTS[k]!; // the courtyard at north-frame x < -13
  const right = COURTS[(k + 1) % 4]!; // the courtyard at north-frame x > +13

  // ---- the building: x -13..13, z -32..-16 (front faces the ring at z = -16)
  const H = ROOF + PARAPET;
  wallX(k, -16, -13, 13, 0, H, [
    [-9, -6, 0, DOOR_H], // front doors to the Market Ring
    [3, 6, 0, DOOR_H],
    [-2.5, 0, 1.2, 2.3], // a firing window
  ]);
  wallX(k, -32, -13, 13, 0, H, [[-1.5, 1.5, 0, DOOR_H]]); // back door to the alley
  wallZ(k, -13, -32, -16, 0, H, [[-25, -22, 0, DOOR_H]]); // side door to the left courtyard
  wallZ(k, 13, -32, -16, 0, H, [
    [-29, -26, 0, DOOR_H], // side door to the right courtyard
    [-21, -18, ROOF, H], // gap in the parapet where the outside stair arrives
  ]);
  // ceiling / roof, with a hatch over the inside stair's upper half (x 2..9 × z -32..-29)
  rbox(k, -13, ROOF - SLAB, -29, 13, ROOF, -16, "concrete");
  rbox(k, -13, ROOF - SLAB, -32, 2, ROOF, -29, "concrete");
  rbox(k, 9, ROOF - SLAB, -32, 13, ROOF, -29, "concrete");
  // the inside stair along the back wall, up through the hatch (a second way onto the roof: B14a found the
  // outside stair alone made the roofs 60–117 m from the terminals, and bots rarely extracted)
  rstairs(k, "x", 12, 2, -31.8, -29, 0, ROOF); // 10 steps of 0.4 m, rising toward -x (open roof at the top)
  rbox(k, 9, ROOF, -32, 9.15, ROOF + 0.9, -28.85, "metal"); // railing round the hatch on the roof
  rbox(k, 2, ROOF, -29, 9, ROOF + 0.9, -28.85, "metal");
  door(k, -9, -16 - WALL_T / 2, -6, -16 + WALL_T / 2, `${B} / Market Ring`);
  door(k, 3, -16 - WALL_T / 2, 6, -16 + WALL_T / 2, `${B} / Market Ring`);
  door(k, -13 - WALL_T / 2, -25, -13 + WALL_T / 2, -22, `${B} / ${left}`);
  door(k, 13 - WALL_T / 2, -29, 13 + WALL_T / 2, -26, `${B} / ${right}`);
  // the outside stair in the right courtyard, up to the roof
  rstairs(k, "x", 24, 13, -21, -18, 0, ROOF); // 11 steps of 0.36 m; the top one sits against the wall
  // roof cover: a stair hut and a water tank
  rbox(k, -8, ROOF, -27, -4, ROOF + 2.4, -24, "concrete");
  rbox(k, 8, ROOF, -21.6, 10.4, ROOF + 1.8, -19.2, "metal", boxes, prop("prop-watertank"));
  rbox(k, 1, ROOF, -20, 2.2, ROOF + 1.1, -18.8, "crate", boxes, prop("prop-crate"));
  // an awning over the front doors (decor: walk-under, no collision)
  rbox(k, -10, 3.1, -17.6, 7, 3.25, -16.2, "crate", decor);
  // one lamp inside
  const lamp = rpoint(k, 0, 3.4, -24);
  lights.push({ x: lamp.x, y: lamp.y, z: lamp.z, color: [0xffd9a8, 0xffe8c8, 0xd8f0ff, 0xffe0b0][k]!, intensity: 12, distance: 22 });
  rbox(k, -5, ROOF - SLAB - 0.04, -24.2, 5, ROOF - SLAB, -23.8, "accent", decor);

  zones.push(rzone(k, `${B} Roof`, -13.2, -32.2, 13.2, -15.8, ROOF - 0.3, WALL_TOP + 1));
  zones.push(rzone(k, B, -13, -32, 13, -16, -1, ROOF - SLAB));
  zones.push(rzone(k, ALLEYS[k]!, -13, -OUTER, 13, -32, -1, WALL_TOP + 1));

  // ---- the back alley: a cart and crates
  rbox(k, -5, 0, -36.6, -2.6, 1.3, -35.2, "crate", boxes, prop("prop-handcart", Math.PI)); // handles toward the courtyard
  rbox(k, 7, 0, -37.6, 8.2, 1.2, -36.4, "crate", boxes, prop("prop-barrels"));
  rbox(k, 8.2, 0, -37.6, 9.4, 2.4, -36.4, "crate", boxes, prop("prop-crate", Math.PI / 2, { stack: 2 }));

  // ---- the courtyard (north-frame x < -13, z < -13): the squad's spawn
  rbox(k, -25, 0, -25, -23, 0.9, -23, "concrete", boxes, prop("prop-well")); // a stone well (low cover)
  rbox(k, -33, 0, -20, -30, 1.1, -19.4, "wall", boxes, prop("prop-sandbags")); // low wall: sandbags, facing the spawn
  rbox(k, -20, 0, -33, -19.4, 1.1, -30, "wall", boxes, prop("prop-sandbags", Math.PI / 2));
  rbox(k, -17.6, 0, -18.8, -16.4, 1.2, -17.6, "crate", boxes, prop("prop-barrels", Math.PI));
  rbox(k, -29, 0, -35.5, -27.8, 2.4, -34.3, "crate", boxes, prop("prop-crate", 0, { stack: 2 }));
  rbox(k, -27.3, 0, -17.3, -26.7, 5.5, -16.7, "crate", boxes, prop("prop-palm", 0, { fit: false })); // a palm trunk (clear of the next courtyard's roof stair)
  rbox(k, -29, 5.3, -19, -25, 5.5, -15, "accent", decor, partOf("prop-palm")); // its fronds (placeholder)
  // B14a: 40% of the fights were in the courtyards (25 m squares with 1 m cover): a wagon and a crate stack
  // (2.4 m, mirrored on the courtyard's diagonal) screen the spawn from the gate, the doors and the alleys
  rbox(k, -24, 0, -30, -21, 2.4, -28.5, "crate", boxes, prop("prop-wagon")); // the wagon
  rbox(k, -30, 0, -24, -28.5, 2.4, -21, "crate", boxes, prop("prop-crates-tall")); // the crate stack
  spawns.push([rpoint(k, -30, 0, -28.5, undefined, (-3 * Math.PI) / 4), rpoint(k, -28.5, 0, -30, undefined, (-3 * Math.PI) / 4)]);
  zones.push(rzone(k, COURTS[k]!, -OUTER, -OUTER, -13, -13, -1, WALL_TOP + 1));

  // ---- the Market Ring in front of the building: stalls (low cover) under awnings
  // (the stalls face the plaza: their fronts look south in the north frame)
  rbox(k, -11, 0, -13.4, -8.6, 1.0, -12.6, "crate", boxes, prop("prop-stall", Math.PI, { fit: false }));
  rbox(k, 8.6, 0, -13.4, 11, 1.0, -12.6, "crate", boxes, prop("prop-stall", Math.PI, { fit: false }));
  rbox(k, -11.2, 2.4, -14, -8.4, 2.55, -12, "crate", decor, partOf("prop-stall"));
  rbox(k, 8.4, 2.4, -14, 11.2, 2.55, -12, "crate", decor, partOf("prop-stall"));
  // B14a: sightline breakers. Bots measured 48% of their time in a fight here (31% on the Blacksite) and barely
  // carried: a kiosk splits each 32 m ring lane (1 m to pass either side), a crate stack stands in each plaza quarter
  rbox(k, -2, 0, -15, 2, 2.6, -11, "wall", boxes, prop("prop-kiosk", Math.PI, { fit: false })); // the kiosk (its door at the back)
  rbox(k, -2.3, 2.6, -15.3, 2.3, 2.75, -10.7, "accent", decor, partOf("prop-kiosk")); // its awning
  rbox(k, -7, 0, -5, -5, 2.2, -3, "crate", boxes, prop("prop-crates-plaza")); // the plaza crate stack

  // ---- a stairwell down to the Cisterns (hole x 0..8 × z -10..-8 in the plaza slab), rising to the plaza at +x
  rstairs(k, "x", 0, 8, -10, -8, CIS, 0, "concrete"); // 8 steps of 0.425 m
  rbox(k, 0, 0, -8, 8, 0.9, -7.85, "metal"); // railings round the hole on the plaza (the top end stays open)
  rbox(k, -0.15, 0, -10, 0, 0.9, -7.85, "metal");
  // a pillar pair in the Cisterns
  rbox(k, -5.4, CIS, -5.4, -4.6, CIS_TOP, -4.6, "concrete");
  // a water channel (decor)
  rbox(k, -8, CIS, -1.2, -2, CIS + 0.03, -0.8, "glass", decor);
}

// ---- building interiors (each its own identity)
// N Covered Bazaar: two rows of stall counters
// (the two rows face each other across the aisle)
box(-10, 0, -22.5, -4, 1.0, -21.5, "crate", boxes, prop("prop-counter-long"));
box(4, 0, -22.5, 10, 1.0, -21.5, "crate", boxes, prop("prop-counter-long"));
box(-10, 0, -27.5, -4, 1.0, -26.5, "crate", boxes, prop("prop-counter-long", Math.PI));
box(4, 0, -27.5, 10, 1.0, -26.5, "crate", boxes, prop("prop-counter-long", Math.PI));
// E Old Hotel (x 16..32, z -13..13): a reception desk and pillars
box(21, 0, -6, 22, 1.1, 2, "wall");
for (const [x, z] of [[19, -9], [19, 9], [28, -9], [28, 9]] as const) box(x - 0.5, 0, z - 0.5, x + 0.5, ROOF - SLAB, z + 0.5, "concrete");
// S Bathhouse (x -13..13, z 16..32): a sunken-looking pool rim and benches
box(-6, 0, 21, 6, 0.6, 21.6, "concrete");
box(-6, 0, 26.4, 6, 0.6, 27, "concrete");
box(-6.6, 0, 21, -6, 0.6, 27, "concrete");
box(6, 0, 21, 6.6, 0.6, 27, "concrete");
box(-6, 0, 21.6, 6, 0.05, 26.4, "glass", decor);
// W Water Works (x -32..-16, z -13..13): pump tanks
box(-29, 0, -8, -25, 2.6, -4, "metal");
box(-29, 0, 4, -25, 2.6, 8, "metal");
box(-21, 0, -1, -19, 1.4, 1, "metal");

// ---------------------------------------------------------------- the Clock Plaza and the Cisterns under it
// the plaza slab over the Cisterns, with the four stairwell holes
{
  const holes: [number, number, number, number][] = [];
  for (let k = 0; k < 4; k++) {
    const [ax, az] = rot(k, 0, -10);
    const [bx, bz] = rot(k, 8, -8);
    holes.push([Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)]);
  }
  const xs = [...new Set([-R, R, ...holes.flatMap((h) => [h[0], h[2]])])].sort((a, b) => a - b);
  const zs = [...new Set([-R, R, ...holes.flatMap((h) => [h[1], h[3]])])].sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const cx = (xs[i]! + xs[i + 1]!) / 2;
      const cz = (zs[j]! + zs[j + 1]!) / 2;
      if (holes.some((h) => cx > h[0] && cx < h[2] && cz > h[1] && cz < h[3])) continue;
      box(xs[i]!, CIS_TOP, zs[j]!, xs[i + 1]!, 0, zs[j + 1]!, "floor");
    }
  }
}
// the Cisterns' floor and walls (underground)
box(-R - 0.5, CIS - 1, -R - 0.5, R + 0.5, CIS, R + 0.5, "concrete");
box(-R - 0.5, CIS, -R - 0.5, R + 0.5, 0, -R, "concrete");
box(-R - 0.5, CIS, R, R + 0.5, 0, R + 0.5, "concrete");
box(-R - 0.5, CIS, -R, -R, 0, R, "concrete");
box(R, CIS, -R, R + 0.5, 0, R, "concrete");
// the clock tower's footing below, and the tower above (it blocks the plaza's straight lines)
box(-1.6, CIS, -1.6, 1.6, CIS_TOP, 1.6, "concrete");
box(-1.6, 0, -1.6, 1.6, 9, 1.6, "concrete");
box(-1.9, 7, -1.9, 1.9, 7.4, 1.9, "wall");
box(-0.4, 6.2, -1.95, 0.4, 6.9, -1.9, "accent", decor); // a clock face
// a dry fountain rim round the tower: low cover with four gaps
box(-4, 0, -4, -1, 0.8, -3.4, "concrete");
box(1, 0, 3.4, 4, 0.8, 4, "concrete");
box(-4, 0, 1, -3.4, 0.8, 4, "concrete");
box(3.4, 0, -4, 4, 0.8, -1, "concrete");
lights.push({ x: 0, y: CIS_TOP - 0.4, z: -6, color: 0x7fd8ff, intensity: 8, distance: 16 });
lights.push({ x: 0, y: CIS_TOP - 0.4, z: 6, color: 0x7fd8ff, intensity: 8, distance: 16 });

zones.unshift({ name: "Cisterns", minX: -R, maxX: R, minZ: -R, maxZ: R, minY: CIS - 1, maxY: CIS_TOP });
zones.push({ name: "Clock Plaza", minX: -R, maxX: R, minZ: -R, maxZ: R, minY: CIS_TOP, maxY: WALL_TOP + 1 });
zones.push({ name: "Market Ring", minX: -16, maxX: 16, minZ: -16, maxZ: 16, minY: -1, maxY: WALL_TOP + 1 });

// ---------------------------------------------------------------- objectives
// B14a, measured with 8 bots over 12 seeds: a core on the Hotel roof (100 m from a spawn) and a terminal on the open
// plaza made 10 extractions in 6 matches (the Blacksite makes 34); this set makes 36 in 12, none at 0, and each
// corner squad has 4 objectives on its two sides.
coreSites.push(
  { x: 0, y: 0, z: -24, name: "Covered Bazaar" },
  rpoint(1, 6, 0, -35, "East Alley"),
  rpoint(2, 9, 0, -25.5, "Bathhouse"),
  rpoint(3, -5, 0, -20, "Water Works"),
  { x: -6, y: CIS, z: 2, name: "Cisterns" },
  { x: 6, y: 0, z: -35, name: "North Alley" },
);
for (const c of coreSites) delete c.yaw;
terminals.push(rpoint(1, 0, 0, -24, "Old Hotel"), rpoint(3, 6, ROOF, -22, "Water Works Roof"), rpoint(2, 5, 0, -35, "South Alley"));
for (const t of terminals) delete t.yaw;

placeConsoles(boxes, terminals); // B16d: solid terminal consoles (after every other box, so they see the walls)

export const DEAD_CITY: GameMap = {
  name: "DEAD CITY",
  boxes,
  decor,
  zones,
  spawns,
  coreSites,
  terminals,
  surgeSite: { x: -6.5, y: 0, z: 0, name: "Clock Plaza West" },
  ventZone: "Cisterns",
  // daylight: no Power Failure here
  eventKinds: ["lockdown", "alarm", "surge", "vent"],
  theme: "desert",
  lights,
  doors,
  bounds: aabb(-OUTER, CIS - 1, -OUTER, OUTER, WALL_TOP + 1, OUTER),
};
