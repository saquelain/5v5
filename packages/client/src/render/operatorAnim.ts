/*
  B10b: which of the operator pack's clips a body plays, from how it moves. Pure (no three), so it is tested.
  Bodies come without speed or weapon (enemies are anonymous on the wire, B7b): the view measures each body's
  drawn velocity and everyone holds the carbine (Rifle* clips).
  The pack's clips stay on the spot; the README gives the speed each one was made for, and "if you move faster or
  slower, change the speed of the animation by the same amount", so the feet don't slide.
*/

export type OperatorClip =
  | "RifleIdle" | "RifleWalk" | "RifleWalkBack" | "RifleWalkLeft" | "RifleWalkRight" | "RifleRun" | "RifleSprint"
  | "RifleCrouch" | "RifleCrouchWalk" | "RifleCrouchLeft" | "RifleCrouchRight" | "RifleJump" | "RifleFire" | "RifleReload" | "Death"
  | "RifleSlide";

/** m/s each moving clip was made for (the pack README; the rifle clips share the pistol column's speeds). */
export const CLIP_SPEED: Partial<Record<OperatorClip, number>> = {
  RifleWalk: 1.88, RifleWalkBack: 1.22, RifleWalkLeft: 1.85, RifleWalkRight: 1.84, RifleRun: 5.86, RifleSprint: 5.83,
  RifleCrouchWalk: 1.49, RifleCrouchLeft: 1.12, RifleCrouchRight: 1.2,
};

/** Clips that play once and hold their last frame; the rest loop. */
export const ONCE: ReadonlySet<OperatorClip> = new Set(["RifleJump", "RifleFire", "RifleReload", "Death", "RifleSlide"]);

/** Below this a body stands (m/s): interpolation and snapshot jitter make a still body creep a little. */
export const STILL = 0.35;
/** Between walk and run, and run and sprint (game speeds: walk 2.6, run 5.0, sprint 7.0 m/s). */
const RUN_FROM = 3.6;
const SPRINT_FROM = 6.2;
/** Vertical speed that means the body is in the air (a jump starts at ~5 m/s; stairs are under 2). */
const AIR = 2.5;
/** The playback rate stays in this range: a much faster or slower clip looks wrong whatever the feet do. */
const RATE_MIN = 0.6;
const RATE_MAX = 2.2;

export interface Motion {
  /** Velocity along the body's facing (m/s; + = forward) and to its right. */
  forward: number;
  right: number;
  /** Vertical velocity (m/s). */
  up: number;
  crouched: boolean;
  alive: boolean;
  /** B16i: the sim says it is sliding (the clip is played as made: 1.2 s, the sim's own slide time). */
  sliding?: boolean;
}

/** The body's velocity in its own frame. Yaw as the game has it: 0 faces -Z, the view turns left as yaw grows. */
export function localVelocity(vx: number, vz: number, yaw: number): { forward: number; right: number } {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return { forward: -vx * s - vz * c, right: vx * c - vz * s };
}

/** The clip for a motion, and its playback rate (1 = as made). */
export function pickClip(m: Motion): { clip: OperatorClip; rate: number } {
  if (!m.alive) return { clip: "Death", rate: 1 };
  if (m.sliding) return { clip: "RifleSlide", rate: 1 };
  if (!m.crouched && Math.abs(m.up) > AIR) return { clip: "RifleJump", rate: 1 };
  const speed = Math.hypot(m.forward, m.right);
  if (speed < STILL) return { clip: m.crouched ? "RifleCrouch" : "RifleIdle", rate: 1 };
  const side = Math.abs(m.right) > Math.abs(m.forward) * 1.2;
  let clip: OperatorClip;
  if (m.crouched) clip = side ? (m.right > 0 ? "RifleCrouchRight" : "RifleCrouchLeft") : "RifleCrouchWalk";
  else if (side) clip = m.right > 0 ? "RifleWalkRight" : "RifleWalkLeft";
  else if (m.forward < 0) clip = "RifleWalkBack";
  else clip = speed >= SPRINT_FROM ? "RifleSprint" : speed >= RUN_FROM ? "RifleRun" : "RifleWalk";
  // backwards while crouched: the crouch walk played in reverse (the pack has no crouch-back clip)
  const sign = m.crouched && !side && m.forward < 0 ? -1 : 1;
  const rate = Math.min(RATE_MAX, Math.max(RATE_MIN, speed / CLIP_SPEED[clip]!));
  return { clip, rate: sign * rate };
}

/** Upper-body bones (the README's split): fire plays on these over the legs of whatever the body is doing. */
export const UPPER = /Spine|Neck|Head|Shoulder|Arm|Hand/;

/**
 * R1 (the user's pick, 2026-12-26): only the OPERATIVE, one team all blue and the other all tan. Team 0 wears blue
 * and team 1 tan, whichever team you are on (your teammates also have name tags).
 */
export type Look = "operator-blue" | "operator-tan";
export function lookFor(team: number): Look {
  return team === 0 ? "operator-blue" : "operator-tan";
}
