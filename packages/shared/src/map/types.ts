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
  /** B12 Core Surge: where its bonus core appears (the map's centre). None = the event can't run here. */
  surgeSite?: MapPoint;
  /** B12 Vent Purge: the zone name it fills (it hurts anyone inside). */
  ventZone?: string;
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
