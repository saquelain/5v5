import { ECHO_DELAY, ECHO_GROUP_TIME, LOUD_STEP_SPEED, PLAYER, QUIET_STEP_RADIUS, SOUND, STRIDE, TICK_RATE, WEAPONS, type SoundKind, type WeaponId } from "../constants.js";
import { hash01 } from "../math/ray.js";
import type { MoveState } from "./movement.js";

/** How far a sound carries (m): one rule for players' ears, bots' ears and the server's per-client filter (B8b). */
export function soundRadius(ev: { kind: SoundKind; echo: boolean; quiet: boolean; weapon?: WeaponId | null }): number {
  if (ev.quiet) return QUIET_STEP_RADIUS;
  // B11a: a loud weapon (the Longline) carries further than other shots
  const r = (ev.kind === "shot" && ev.weapon && WEAPONS[ev.weapon].loud) || SOUND[ev.kind];
  return ev.echo ? r.echo : r.real;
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

const KIND_SALT: Record<SoundKind, number> = { shot: 1, step: 2, land: 3, reload: 4, hum: 5 };

/** Replay tick of a residual made at `tick` (GDD §4.1). Deterministic; shared by a whole burst/run. */
export function echoTick(owner: number, kind: SoundKind, tick: number): number {
  const window = Math.floor(tick / (ECHO_GROUP_TIME * TICK_RATE));
  const delay = ECHO_DELAY[0] + (ECHO_DELAY[1] - ECHO_DELAY[0]) * hash01(owner, window, KIND_SALT[kind]);
  return tick + Math.round(delay * TICK_RATE);
}
