import type { AABB } from "../math/aabb.js";

export type Material = "floor" | "wall" | "concrete" | "metal" | "grate" | "accent" | "glass" | "hazard" | "crate" | "console";

export interface MapBox extends AABB {
  mat: Material;
  /** B14b: render only (the sim ignores it): the client draws this box as one of the user's props. */
  prop?: MapProp;
  /** B14b: render only: a decor box the named prop's model already shows (an awning, a palm's crown). */
  partOf?: PropModel;
}

/** B14b: the user's DEAD CITY props (`public/models/prop-*.glb`). */
export type PropModel =
  | "prop-stall" | "prop-counter-long" | "prop-kiosk" | "prop-wagon" | "prop-handcart" | "prop-crates-tall"
  | "prop-crates-plaza" | "prop-crate" | "prop-barrels" | "prop-well" | "prop-palm" | "prop-watertank" | "prop-sandbags";

/**
 * B14b: how a box is drawn as a prop. `yaw`: the turn about Y (radians; a model's front looks along -Z). `fit`
 * (default true): the model is stretched to fill the box exactly (the files are made to these sizes, so it is
 * at most a few per cent); false: placed as made, its origin at the box's bottom centre (the stall, kiosk and palm:
 * the box is only their solid part). `stack`: that many copies one above the other (crates two high).
 */
export interface MapProp {
  model: PropModel;
  yaw: number;
  fit?: boolean;
  stack?: number;
}

export interface Zone {
  name: string;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export interface MapPoint {
  x: number;
  y: number;
  z: number;
  /** Facing (yaw, radians) for spawns. */
  yaw?: number;
  name?: string;
}

export interface MapLight {
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  distance: number;
}

export interface GameMap {
  name: string;
  /** Solid, collidable boxes. Everything static in the level. */
  boxes: MapBox[];
  /** Non-colliding decor (light strips, floor markings). */
  decor: MapBox[];
  zones: Zone[];
  /** spawns[team] = that team's points (R1: team 0 the west side, team 1 the east). */
  spawns: MapPoint[][];
  /** B14a: the client's look (palette, sky, sun). Default "facility": the Blacksite's night. */
  theme?: "facility" | "desert";
  lights: MapLight[];
  bounds: AABB;
}

/**
 * R1 team deathmatch: both maps were built with a spawn pair in each corner (k = 0..3: NW, NE, SE, SW). Team 0 gets
 * the two west corners, team 1 the two east ones, so the teams start on opposite sides with 4 points each.
 */
export function teamSpawns(corners: MapPoint[][]): MapPoint[][] {
  return [[...corners[0]!, ...corners[3]!], [...corners[1]!, ...corners[2]!]];
}
