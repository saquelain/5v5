import type { AABB } from "../math/aabb.js";
import type { MapEventKind } from "../constants.js";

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
  /** spawns[squad] = points for that squad. */
  spawns: MapPoint[][];
  coreSites: MapPoint[];
  terminals: MapPoint[];
  /** B12 Core Surge: where its bonus core appears (the map's centre). None = the event can't run here. */
  surgeSite?: MapPoint;
  /** B12 Vent Purge: the zone name it fills (it hurts anyone inside). */
  ventZone?: string;
  /** B14a: the map events this map can run (default: every kind it has the parts for). */
  eventKinds?: MapEventKind[];
  /** B14a: the client's look (palette, sky, sun). Default "facility": the Blacksite's night. */
  theme?: "facility" | "desert";
  lights: MapLight[];
  /** Doorways that can be sealed (B6b Lockdown): a box filling the opening, solid only while sealed. */
  doors: MapDoor[];
  bounds: AABB;
}

export interface MapDoor {
  box: AABB;
  /** Where it leads, for the HUD ("Medical Bay / Reactor"). */
  name: string;
}
