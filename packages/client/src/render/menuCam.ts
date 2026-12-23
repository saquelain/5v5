/**
 * B16c: the main menu's backdrop is the live match, seen through a slow camera that drifts through a few set shots of
 * the map (B14a: each map has its own) and fades through black between them. Pure (time in, pose out) so it can be tested.
 * The drift is slow on purpose: some players find a moving menu camera uncomfortable (TECH.md "Menu and HUD B16c").
 */
export interface Shot {
  /** Camera start and end positions. */
  from: [number, number, number];
  to: [number, number, number];
  /** Point looked at, at the start and at the end. */
  look: [number, number, number];
  lookTo: [number, number, number];
}

export const MENU_SHOTS: Shot[] = [
  // the reactor core across the chamber, from the south-west catwalk
  { from: [-11, 6.3, 10.5], to: [-10.8, 6.0, 7.5], look: [2, 1, -2], lookTo: [2, 1.4, -1] },
  // Yard Alpha from high in its corner
  { from: [-33, 7, -33], to: [-31, 5.8, -33.5], look: [-14, 1, -14], lookTo: [-16, 1.2, -12] },
  // low on the reactor floor, looking up at the core
  { from: [9.5, 1.2, -9.5], to: [9.8, 1.6, -7], look: [0, 3, 0], lookTo: [0, 3.4, 1] },
  // across the south-east yard
  { from: [33, 5, 33], to: [33.5, 5.6, 30], look: [12, 0, 12], lookTo: [13, 0.5, 14] },
];

/** B14a: DEAD CITY's shots: the plaza and its tower, a spawn courtyard, across the roofs, down in the Cisterns. */
export const DEAD_CITY_SHOTS: Shot[] = [
  // the Clock Plaza from the Market Ring's north-east corner
  { from: [14, 5, -14], to: [13, 4.6, -11], look: [0, 3, 0], lookTo: [-1, 3, 1] },
  // the Caravan Yard from high in its corner
  { from: [-35, 6.5, -35], to: [-33, 5.8, -35.5], look: [-18, 1, -18], lookTo: [-17, 1.2, -20] },
  // across the town from the Old Hotel's roof
  { from: [31, 8, -4], to: [31, 7.6, 2], look: [0, 2, 0], lookTo: [0, 2, 2] },
  // down in the Cisterns, between the pillars
  { from: [7.5, -1.9, 0.5], to: [7, -1.8, -2], look: [-6, -2.4, 2], lookTo: [-6, -2.3, -1] },
];

export function menuShotsFor(map: string): Shot[] {
  return map === "deadcity" ? DEAD_CITY_SHOTS : MENU_SHOTS;
}

export const MENU_CAM = {
  /** Seconds on each shot, including the fades. */
  shot: 9,
  /** Seconds to fade out at the end of a shot (and in at the start of the next). */
  fade: 0.8,
  /** Radians turned left so each shot's subject sits in the right two-thirds, clear of the menu panel. */
  frame: 0.32,
};

export interface MenuPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** 0 = clear, 1 = black (the cut between shots). */
  black: number;
  shot: number;
}

const smooth = (k: number): number => k * k * (3 - 2 * k);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/**
 * The camera pose `t` seconds after the menu started (yaw/pitch as the game camera uses them: rotation order YXZ).
 * `still`: the player asked their system for less motion, so each shot holds its middle pose (the cuts stay).
 */
export function menuPose(t: number, still = false, shots: Shot[] = MENU_SHOTS): MenuPose {
  const n = shots.length;
  const tt = Math.max(0, t);
  const i = Math.floor(tt / MENU_CAM.shot) % n;
  const local = tt % MENU_CAM.shot;
  const s = shots[i]!;
  const k = still ? 0.5 : smooth(local / MENU_CAM.shot);
  const x = mix(s.from[0], s.to[0], k);
  const y = mix(s.from[1], s.to[1], k);
  const z = mix(s.from[2], s.to[2], k);
  const dx = mix(s.look[0], s.lookTo[0], k) - x;
  const dy = mix(s.look[1], s.lookTo[1], k) - y;
  const dz = mix(s.look[2], s.lookTo[2], k) - z;
  const f = MENU_CAM.fade;
  // the very first shot fades in too (the menu opens from black), and every shot fades out into the next
  const black = Math.max(local < f ? 1 - local / f : 0, local > MENU_CAM.shot - f ? (local - (MENU_CAM.shot - f)) / f : 0);
  return { x, y, z, yaw: Math.atan2(-dx, -dz) + MENU_CAM.frame, pitch: Math.atan2(dy, Math.hypot(dx, dz)), black, shot: i };
}
