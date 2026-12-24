import { ADS_MOVE_MULT, BTN, BTN_COMBAT, MATCH, PLAYER, SLIDE } from "../constants.js";
import type { AABB, BoxGrid } from "../math/aabb.js";

/** Everything the movement step reads or writes. Must fully describe the player, so prediction can replay it. */
export interface MoveState {
  x: number; // feet position
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  onGround: boolean;
  crouched: boolean;
  /** Carrying a core (B6a): 85 % speed, no sprint. Set by the authority, part of the predicted state. */
  carrying: boolean;
  /** B16i: seconds of slide left (0: not sliding), the slide's direction (unit, x/z), and its cooldown left. */
  slide: number;
  slideX: number;
  slideZ: number;
  slideCd: number;
}

export interface PlayerInput {
  seq: number;
  /** Strafe, -1 (left) .. 1 (right). */
  moveX: number;
  /** Forward, -1 (back) .. 1 (forward). */
  moveZ: number;
  yaw: number;
  pitch: number;
  buttons: number;
  /** Weapon slot wanted: 0 primary, 1 secondary. */
  slot: number;
  /**
   * The (fractional) server tick the player saw the others at when this input was made (B8a): the authority
   * resolves this input's shots against that moment, clamped to LAGCOMP.maxRewindMs. Absent for bots and tests.
   */
  view?: number;
}

export function newMoveState(x: number, y: number, z: number, yaw = 0): MoveState {
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, onGround: false, crouched: false, carrying: false, slide: 0, slideX: 0, slideZ: 0, slideCd: 0 };
}

/** B16i: the slide's speed `t` s into it (SLIDE.curve, straight lines between its points). */
export function slideSpeed(t: number): number {
  const c = SLIDE.curve;
  if (t <= c[0]![0]) return c[0]![1];
  for (let i = 1; i < c.length; i++) {
    const [t1, v1] = c[i]!;
    const [t0, v0] = c[i - 1]!;
    if (t <= t1) return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
  }
  return c[c.length - 1]![1];
}

/** B16i: sliding now (the gun can't fire or aim; others see the slide). */
export function sliding(s: Pick<MoveState, "slide">): boolean {
  return s.slide > 0;
}

export function playerHeight(s: Pick<MoveState, "crouched">): number {
  return s.crouched ? PLAYER.heightCrouch : PLAYER.heightStand;
}

export function eyeHeight(s: Pick<MoveState, "crouched">): number {
  return s.crouched ? PLAYER.eyeCrouch : PLAYER.eyeStand;
}

const tmp: AABB = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };

function bodyBox(x: number, y: number, z: number, h: number): AABB {
  const r = PLAYER.radius;
  tmp.minX = x - r;
  tmp.maxX = x + r;
  tmp.minY = y;
  tmp.maxY = y + h;
  tmp.minZ = z - r;
  tmp.maxZ = z + r;
  return tmp;
}

function clampAbs(v: number, max: number): number {
  return v > max ? max : v < -max ? -max : v;
}

/** Target speed for this input. */
export function targetSpeed(s: MoveState, input: PlayerInput): number {
  const aiming = (input.buttons & BTN_COMBAT.ADS) !== 0;
  const firing = (input.buttons & BTN_COMBAT.FIRE) !== 0;
  let v: number;
  if (s.crouched) v = PLAYER.speedCrouch;
  else if (input.buttons & BTN.WALK) v = PLAYER.speedWalk;
  else if (input.buttons & BTN.SPRINT && input.moveZ > 0.5 && !aiming && !firing && !s.carrying) v = PLAYER.speedSprint;
  else v = PLAYER.speedRun;
  if (s.carrying) v *= MATCH.carrierSpeed;
  return aiming ? v * ADS_MOVE_MULT : v;
}

/**
 * Advance one player by dt. Pure function of (state, input, world): the client predicts with it,
 * the server/worker is authoritative with it. Never put randomness or wall-clock time in here.
 */
export function stepMovement(s: MoveState, input: PlayerInput, grid: BoxGrid, dt: number): void {
  s.yaw = input.yaw;
  s.pitch = clampAbs(input.pitch, Math.PI / 2 - 0.01);

  // --- B16i slide: crouch pressed (you were standing) while sprinting on the ground, off cooldown
  const wantCrouch = (input.buttons & BTN.CROUCH) !== 0;
  s.slideCd = Math.max(0, s.slideCd - dt);
  if (s.slide === 0 && s.slideCd === 0 && wantCrouch && !s.crouched && s.onGround && !s.carrying) {
    const v = Math.hypot(s.vx, s.vz);
    if (v >= SLIDE.minSpeed) {
      s.slide = SLIDE.time;
      s.slideX = s.vx / v;
      s.slideZ = s.vz / v;
    }
  }
  // jump ends it early (the jump below still happens); so does leaving the ground
  if (s.slide > 0 && (!s.onGround || input.buttons & BTN.JUMP)) endSlide(s);

  // --- crouch (stand up only if there's room); a slide keeps you low
  if (wantCrouch || s.slide > 0) s.crouched = true;
  else if (s.crouched && !grid.anyOverlap(bodyBox(s.x, s.y, s.z, PLAYER.heightStand))) s.crouched = false;

  // --- wish direction (yaw 0 looks toward -z)
  let mx = clampAbs(input.moveX, 1);
  let mz = clampAbs(input.moveZ, 1);
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  const wishX = -sin * mz + cos * mx;
  const wishZ = -cos * mz - sin * mx;
  const speed = targetSpeed(s, input);
  const tvx = wishX * speed;
  const tvz = wishZ * speed;

  // --- horizontal acceleration toward target velocity (a slide sets its own: straight on, by its curve)
  const hasInput = len > 0.01;
  if (s.slide > 0) {
    const v = slideSpeed(SLIDE.time - s.slide);
    s.vx = s.slideX * v;
    s.vz = s.slideZ * v;
    s.slide = Math.max(0, s.slide - dt);
    if (s.slide === 0) endSlide(s);
  } else {
    const accel = s.onGround ? (hasInput ? PLAYER.groundAccel : PLAYER.groundDecel) : PLAYER.airAccel;
    const dvx = tvx - s.vx;
    const dvz = tvz - s.vz;
    const dvLen = Math.hypot(dvx, dvz);
    const maxDv = accel * dt;
    if (s.onGround || hasInput) {
      if (dvLen <= maxDv) {
        s.vx = tvx;
        s.vz = tvz;
      } else {
        s.vx += (dvx / dvLen) * maxDv;
        s.vz += (dvz / dvLen) * maxDv;
      }
    }
  }

  // --- jump + gravity
  if (s.onGround && input.buttons & BTN.JUMP) {
    s.vy = PLAYER.jumpVelocity;
    s.onGround = false;
  }
  s.vy = Math.max(s.vy - PLAYER.gravity * dt, -PLAYER.maxFallSpeed);

  // --- move with collision, in substeps so nothing tunnels through thin walls
  const wasOnGround = s.onGround;
  const dx = s.vx * dt;
  const dy = s.vy * dt;
  const dz = s.vz * dt;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.2));
  s.onGround = false;
  for (let i = 0; i < steps; i++) {
    moveAxis(s, grid, "x", dx / steps, wasOnGround);
    moveAxis(s, grid, "z", dz / steps, wasOnGround);
    moveAxis(s, grid, "y", dy / steps, wasOnGround);
  }

  // --- stick to the ground when walking down stairs
  if (!s.onGround && wasOnGround && s.vy <= 0) {
    const h = playerHeight(s);
    for (let d = 0.05; d <= PLAYER.snapDown + 1e-6; d += 0.05) {
      if (grid.anyOverlap(bodyBox(s.x, s.y - d, s.z, h))) {
        // settle on the surface we found
        let top = -Infinity;
        grid.forEachOverlap(bodyBox(s.x, s.y - d, s.z, h), (b) => (top = Math.max(top, b.maxY)));
        if (top <= s.y && top > s.y - PLAYER.snapDown - 1e-6) {
          s.y = top;
          s.vy = 0;
          s.onGround = true;
        }
        break;
      }
    }
  }

  // --- ground probe (standing still on a floor)
  if (!s.onGround && s.vy <= 0 && grid.anyOverlap(bodyBox(s.x, s.y - 0.02, s.z, playerHeight(s)))) {
    s.onGround = true;
    s.vy = 0;
  }
}

/** B16i: the slide is over (its time, a jump, or off the ground): the cooldown starts. */
function endSlide(s: MoveState): void {
  s.slide = 0;
  s.slideCd = SLIDE.cooldown;
}

function moveAxis(s: MoveState, grid: BoxGrid, axis: "x" | "y" | "z", d: number, canStep: boolean): void {
  if (d === 0) return;
  const h = playerHeight(s);
  const r = PLAYER.radius;
  if (axis === "y") {
    s.y += d;
    let best: number | null = null;
    grid.forEachOverlap(bodyBox(s.x, s.y, s.z, h), (b) => {
      const v = d < 0 ? b.maxY : b.minY - h;
      best = best === null ? v : d < 0 ? Math.max(best, v) : Math.min(best, v);
    });
    if (best !== null) {
      s.y = best;
      if (d < 0) s.onGround = true;
      s.vy = 0;
    }
    return;
  }

  const ox = s.x;
  const oz = s.z;
  if (axis === "x") s.x += d;
  else s.z += d;

  let blocked = false;
  let stepTop = -Infinity;
  grid.forEachOverlap(bodyBox(s.x, s.y, s.z, h), (b) => {
    blocked = true;
    stepTop = Math.max(stepTop, b.maxY);
  });
  if (!blocked) return;

  // try stepping up (stairs, small ledges)
  if (canStep && stepTop - s.y <= PLAYER.stepHeight && stepTop > s.y && !grid.anyOverlap(bodyBox(s.x, stepTop + 1e-4, s.z, h))) {
    s.y = stepTop;
    return;
  }

  // push back out to the touching face
  let face = axis === "x" ? s.x : s.z;
  grid.forEachOverlap(bodyBox(s.x, s.y, s.z, h), (b) => {
    if (axis === "x") face = d > 0 ? Math.min(face, b.minX - r) : Math.max(face, b.maxX + r);
    else face = d > 0 ? Math.min(face, b.minZ - r) : Math.max(face, b.maxZ + r);
  });
  if (axis === "x") {
    s.x = d > 0 ? Math.max(Math.min(face, s.x), ox) : Math.min(Math.max(face, s.x), ox);
    s.vx = 0;
  } else {
    s.z = d > 0 ? Math.max(Math.min(face, s.z), oz) : Math.min(Math.max(face, s.z), oz);
    s.vz = 0;
  }
}
