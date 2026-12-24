import { BTN_COMBAT, PLAYER, PRIMARIES, RECOIL_RESET_TIME, WEAPONS, type WeaponDef, type WeaponId } from "../constants.js";
import { hash01 } from "../math/ray.js";
import { eyeHeight, sliding, type MoveState, type PlayerInput } from "./movement.js";

/** Per-player weapon state. Part of the predicted state: the client replays it exactly like movement. */
export interface GunState {
  slot: 0 | 1;
  loadout: [WeaponId, WeaponId];
  mag: [number, number];
  reserve: [number, number];
  cooldown: number;
  reload: number; // s left in the current reload (or shell), 0 = not reloading
  switchT: number; // s left raising the weapon
  ads: number; // 0 hip .. 1 aimed
  recoilP: number; // current recoil offset added to the view (pitch up)
  recoilY: number; // (yaw right)
  shotIndex: number; // position in the recoil pattern
  shots: number; // total shots fired: seeds the deterministic spread
  sinceShot: number;
  prevButtons: number;
}

export interface Shot {
  weapon: WeaponId;
  ox: number;
  oy: number;
  oz: number;
  /** Unit directions, flat [x,y,z, x,y,z, ...]: one per pellet. */
  dirs: number[];
}

export function newGun(primary: WeaponId = "carbine", secondary: WeaponId = "sidewinder"): GunState {
  const p = WEAPONS[primary];
  const s = WEAPONS[secondary];
  return {
    slot: 0, loadout: [primary, secondary], mag: [p.mag, s.mag], reserve: [p.reserve, s.reserve],
    cooldown: 0, reload: 0, switchT: p.draw, ads: 0, recoilP: 0, recoilY: 0, shotIndex: 0, shots: 0, sinceShot: 99, prevButtons: 0,
  };
}

export function currentWeapon(g: GunState): WeaponDef {
  return WEAPONS[g.loadout[g.slot]];
}

/** Current spread cone half-angle (also drives the crosshair size). */
export function currentSpread(g: GunState, m: MoveState): number {
  const def = currentWeapon(g);
  let s = def.spreadHip + (def.spreadAds - def.spreadHip) * g.ads;
  s += def.spreadMove * Math.min(1, Math.hypot(m.vx, m.vz) / PLAYER.speedRun) * (1 - 0.5 * g.ads);
  if (!m.onGround) s += def.spreadAir;
  return s;
}

const EPS = 1e-6;

/** Advance one player's weapon by dt. Deterministic. Returns the shots fired this step. */
export function stepGun(g: GunState, m: MoveState, input: PlayerInput, playerId: number, dt: number): Shot[] {
  const shots: Shot[] = [];
  const pressed = input.buttons & ~g.prevButtons;
  g.prevButtons = input.buttons;

  // practice range: cycle the primary weapon type with fresh ammo
  if (pressed & BTN_COMBAT.CYCLE_PRIMARY) {
    const next = PRIMARIES[(PRIMARIES.indexOf(g.loadout[0]) + 1) % PRIMARIES.length]!;
    g.loadout[0] = next;
    g.mag[0] = WEAPONS[next].mag;
    g.reserve[0] = WEAPONS[next].reserve;
    if (g.slot === 0) beginSwitch(g);
  }
  const wantSlot = input.slot === 1 ? 1 : 0;
  if (wantSlot !== g.slot) {
    g.slot = wantSlot;
    beginSwitch(g);
  }

  const def = currentWeapon(g);
  const i = g.slot;
  g.switchT = Math.max(0, g.switchT - dt);
  g.cooldown = Math.max(0, g.cooldown - dt); // fire rates quantise to whole ticks (all weapons are slower than 30/s)
  g.sinceShot += dt;

  // --- reload
  const fireHeld = (input.buttons & BTN_COMBAT.FIRE) !== 0;
  const firePressed = (pressed & BTN_COMBAT.FIRE) !== 0;
  if (g.reload > 0) {
    // shotguns can interrupt a shell reload to fire
    if (def.shellReload && firePressed && g.mag[i] > 0) g.reload = 0;
    else {
      g.reload -= dt;
      if (g.reload <= EPS) {
        if (def.shellReload) {
          g.mag[i]++;
          g.reserve[i]--;
          g.reload = g.mag[i] < def.mag && g.reserve[i] > 0 ? g.reload + reloadTime(def, g.mag[i]!) : 0;
        } else {
          const take = Math.min(def.mag - g.mag[i], g.reserve[i]);
          g.mag[i] += take;
          g.reserve[i] -= take;
          g.reload = 0;
        }
      }
    }
  }
  // B16i: sliding, the gun is down (the user's pick): no shot, no aim, no new reload (one already going goes on)
  const slid = sliding(m);
  const canStartReload = !slid && g.reload === 0 && g.switchT === 0 && g.mag[i] < def.mag && g.reserve[i] > 0;
  if (canStartReload && (pressed & BTN_COMBAT.RELOAD || (firePressed && g.mag[i] === 0))) g.reload = reloadTime(def, g.mag[i]!);

  // --- aim
  const reloadingBlocksAds = g.reload > 0 && !def.shellReload;
  const adsTarget = input.buttons & BTN_COMBAT.ADS && g.switchT === 0 && !reloadingBlocksAds && !slid ? 1 : 0;
  const adsStep = dt / def.adsTime;
  // toward the target and stop there (fixed 2026-12-24: "else step down" also ran AT the target, so a held aim
  // flipped 1 → 0.85 → 1 every tick: the arms, spread and recoil shook with it)
  g.ads += Math.max(-adsStep, Math.min(adsStep, adsTarget - g.ads));

  // --- fire
  const trigger = def.auto ? fireHeld : firePressed;
  while (trigger && !slid && g.cooldown <= EPS && g.switchT === 0 && g.reload === 0 && g.mag[i] > 0) {
    g.mag[i]--;
    g.cooldown += def.interval;
    shots.push(makeShot(g, m, input, def, playerId));
    if (!def.auto) break;
  }

  // --- recoil recovery: the view returns once you stop firing
  if (g.sinceShot > def.interval * 1.5) {
    const k = Math.exp(-def.recoilRecover * dt);
    g.recoilP *= k;
    g.recoilY *= k;
  }
  if (g.sinceShot > RECOIL_RESET_TIME) g.shotIndex = 0;
  return shots;
}

/**
 * B16e: how long a magazine reload takes with `magLeft` rounds in it: `reloadPartial` if rounds are left (nothing to
 * chamber), else `reload`. Shell reloads (B16f) are per shell: `reload`, plus `shellChamber` for the first shell into an
 * empty gun. The magazine only changes when the reload (or shell) ends, so the client can call this during a reload
 * with the current count and get the time it started with.
 */
export function reloadTime(def: WeaponDef, magLeft: number): number {
  if (def.shellReload) return def.reload + (magLeft === 0 ? def.shellChamber ?? 0 : 0);
  return magLeft > 0 && def.reloadPartial !== undefined ? def.reloadPartial : def.reload;
}

function beginSwitch(g: GunState): void {
  g.switchT = currentWeapon(g).draw;
  g.reload = 0;
  g.ads = 0;
  g.shotIndex = 0;
}

function makeShot(g: GunState, m: MoveState, input: PlayerInput, def: WeaponDef, playerId: number): Shot {
  // Aim = view + current recoil (so the first shot goes exactly where the crosshair is).
  const yaw = input.yaw - g.recoilY;
  const pitch = Math.max(-1.55, Math.min(1.55, input.pitch + g.recoilP));
  let spread = currentSpread(g, m);
  if (def.pellets === 1 && g.shotIndex === 0) spread *= 0.35; // first-shot accuracy rewards tapping

  const cp = Math.cos(pitch);
  const fx = -Math.sin(yaw) * cp;
  const fy = Math.sin(pitch);
  const fz = -Math.cos(yaw) * cp;
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  // up = right × forward
  const ux = -rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy;

  const dirs: number[] = [];
  for (let p = 0; p < def.pellets; p++) {
    let a: number;
    let rad: number;
    if (def.pellets > 1) {
      // fixed, readable pattern: one centre pellet + a ring (not random)
      a = p === 0 ? 0 : ((p - 1) / (def.pellets - 1)) * Math.PI * 2 + 0.3;
      rad = p === 0 ? 0 : spread * (p % 2 === 0 ? 0.55 : 1);
    } else {
      a = hash01(playerId, g.shots, 1) * Math.PI * 2;
      rad = spread * Math.sqrt(hash01(playerId, g.shots, 2));
    }
    const ox = Math.cos(a) * Math.tan(rad);
    const oy = Math.sin(a) * Math.tan(rad);
    let dx = fx + rx * ox + ux * oy;
    let dy = fy + uy * oy;
    let dz = fz + rz * ox + uz * oy;
    const len = Math.hypot(dx, dy, dz);
    dx /= len;
    dy /= len;
    dz /= len;
    dirs.push(dx, dy, dz);
  }

  // kick for the next shot
  const pat = def.recoil;
  const idx = g.shotIndex < pat.length ? g.shotIndex : pat.length - 4 + ((g.shotIndex - pat.length) % Math.min(4, pat.length));
  const [kp, ky] = pat[Math.max(0, idx)]!;
  g.recoilP += kp * (1 - 0.25 * g.ads);
  g.recoilY += ky * (1 - 0.25 * g.ads);
  g.shotIndex++;
  g.shots++;
  g.sinceShot = 0;

  return { weapon: g.loadout[g.slot], ox: m.x, oy: m.y + eyeHeight(m), oz: m.z, dirs };
}

/** Damage for one bullet/pellet at a distance. */
export function damageAt(def: WeaponDef, dist: number, head: boolean, leg = false): number {
  let d = def.damage;
  if (dist > def.falloffStart) {
    const t = Math.min(1, (dist - def.falloffStart) / (def.falloffEnd - def.falloffStart));
    d = def.damage + (def.minDamage - def.damage) * t;
  }
  return Math.round(d * (head ? def.headMult : leg ? (def.legMult ?? 1) : 1));
}
