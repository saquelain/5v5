// All tuning numbers live here (LESSONS B4). Units: metres, seconds, radians.

export const TICK_RATE = 30;
export const TICK_DT = 1 / TICK_RATE;

export const PLAYER = {
  radius: 0.35,
  heightStand: 1.8,
  heightCrouch: 1.2,
  eyeStand: 1.62,
  eyeCrouch: 1.02,

  speedRun: 5.0, // default movement: fast but noisy (leaves residual echoes from B4)
  speedSprint: 7.0, // forward only, not while crouched
  speedWalk: 2.6, // silent
  speedCrouch: 2.3, // silent

  groundAccel: 55, // m/s² toward the target velocity
  groundDecel: 40, // m/s² when no input (quick, responsive stops)
  airAccel: 9,

  gravity: 20,
  jumpVelocity: 7.0, // ≈1.11 m peak at 30 Hz: clears 0.9 m railings and 1.0 m cover, not 1.2 m crates (tested)
  stepHeight: 0.45, // stairs are 0.3 m per step
  snapDown: 0.45, // stick to stairs when walking down
  maxFallSpeed: 40,
} as const;

/** Bit flags in PlayerInput.buttons. */
export const BTN = {
  JUMP: 1,
  SPRINT: 2,
  CROUCH: 4,
  WALK: 8,
} as const;

export const MAX_INPUTS_PER_TICK = 4; // server-side cap: stops speed hacks by input flooding
