import { LOUD_STEP_SPEED, PLAYER, QUIET_STEP_RADIUS, SOUND, STRIDE, WEAPONS, type SoundKind, type WeaponId } from "../constants.js";
import type { MoveState } from "./movement.js";

/** How far a sound carries (m): one rule for players' ears, bots' ears and the server's per-client filter (B8b). */
export function soundRadius(ev: { kind: SoundKind; quiet: boolean; weapon?: WeaponId | null }): number {
  if (ev.quiet) return QUIET_STEP_RADIUS;
  // B11a: a loud weapon (the Longline) carries further than other shots
  return (ev.kind === "shot" && ev.weapon && WEAPONS[ev.weapon].loud) || SOUND[ev.kind];
}

/** Footstep cadence state. Not part of MoveState, so it never affects movement prediction. */
export interface StepTracker {
  dist: number;
}

export function newStepTracker(): StepTracker {
  // half a stride: the first step comes soon after you start moving
  return { dist: STRIDE.run / 2 };
}

/**
 * One tick of footstep detection from the movement before and after the step. Shared, so the
 * client plays its own steps instantly and the authority emits the same ones.
 */
export function footstep(t: StepTracker, before: Pick<MoveState, "x" | "z">, after: MoveState): "loud" | "quiet" | null {
  if (!after.onGround) return null;
  const d = Math.hypot(after.x - before.x, after.z - before.z);
  const speed = Math.hypot(after.vx, after.vz);
  if (d < 1e-4 || speed < 0.5) {
    t.dist = Math.min(t.dist, STRIDE.run / 2);
    return null;
  }
  const loud = speed > LOUD_STEP_SPEED && !after.crouched;
  const stride = !loud ? STRIDE.quiet : speed > PLAYER.speedRun + 0.5 ? STRIDE.sprint : STRIDE.run;
  t.dist += d;
  if (t.dist < stride) return null;
  t.dist -= stride;
  if (t.dist > stride) t.dist = 0; // teleport/respawn: don't machine-gun steps
  return loud ? "loud" : "quiet";
}
