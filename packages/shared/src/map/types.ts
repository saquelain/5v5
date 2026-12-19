import type { AABB } from "../math/aabb.js";

export type Material = "floor" | "wall" | "concrete" | "metal" | "grate" | "accent" | "glass" | "hazard" | "crate";

export interface MapBox extends AABB {
  mat: Material;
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
  lights: MapLight[];
  /** Placeholder bot patrols (B3), one per squad, walked back and forth. Every route is covered by a test. */
  patrols: MapPoint[][];
  bounds: AABB;
}
