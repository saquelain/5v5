// All tuning numbers live here (LESSONS B4). Units: metres, seconds, radians.

export const TICK_RATE = 30;
export const TICK_DT = 1 / TICK_RATE;

export const PLAYER = {
  radius: 0.35,
  heightStand: 1.8,
  heightCrouch: 1.2,
  eyeStand: 1.62,
  eyeCrouch: 1.02,

  speedRun: 5.0, // default movement: fast but noisy (loud footsteps)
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

/**
 * B16i sprint slide: C while sprinting. The user's clip (RifleSlide, 1.20 s) suggests 5.8 → 2.5 m/s at 0.8 s
 * → stop; our sprint is 7.0, so the same shape is scaled to start a little above it (Insurgency: a slide is slightly
 * faster than a sprint and loses speed quickly), ending at crouch speed. You can't fire or aim while sliding (the
 * user's pick: the clip lowers the gun); jump ends it early; another can start `cooldown` s after one ends.
 */
export const SLIDE = {
  time: 1.2,
  cooldown: 1.5,
  /** Moving at least this fast on the ground (a sprint; a run is 5.0). */
  minSpeed: 6.0,
  /**
   * Speed (m/s) at these times (s) into the slide, straight lines between. 2026-12-24 playtest ("very slow, it
   * should be fast paced", was 7.7 → 3.3 → 2.3, 5.5 m): over the 7.0 sprint for half a second, then it bleeds off; ~8.1 m.
   */
  curve: [
    [0, 9.0],
    [0.5, 8.0],
    [0.9, 5.5],
    [1.2, 3.0],
  ] as readonly (readonly [number, number])[],
} as const;

/** Bit flags in PlayerInput.buttons. */
export const BTN = {
  JUMP: 1,
  SPRINT: 2,
  CROUCH: 4,
  WALK: 8,
} as const;

export const MAX_INPUTS_PER_TICK = 4; // server-side cap: stops speed hacks by input flooding
/** At most 1 s of inputs waits in a player's queue (B7a): a flooding client can't grow server memory. */
export const MAX_QUEUED_INPUTS = 30;

/**
 * Netcode feel (B7c). Other players are drawn `delayMs` in the past, between two real snapshots (entity
 * interpolation, TECH.md): 100 ms online covers ~67 ms of jitter or one late snapshot; offline (no network,
 * and no lag compensation until B8) only 50 ms. Bodies that jump more than `teleport` m between snapshots
 * (respawn) are not slid. The clock estimate falls `clockLeak` ms per ms so it adapts to a slower path, and
 * catches up at most `clockSlew` ms per ms (render time runs 0.98–1.05× real time: no visible jumps),
 * unless it is more than `clockSnapMs` off (first snapshots, a stall): then it jumps.
 */
export const INTERP = { onlineMs: 100, offlineMs: 50, teleport: 3, maxSamples: 32, clockLeak: 0.02, clockSlew: 0.05, clockSnapMs: 150 };
/** Lag simulator (B7c): a "lost" message over TCP arrives after a retransmit, holding up the ones behind it. */
export const NETSIM = { retransmitMs: 200 };
/** Ping (B7c): one ping a second; the shown value is smoothed. */
/**
 * Lag compensation (B8a): a human's shot is resolved against where the targets were on that player's screen (the
 * render tick sent with each input), at most `maxRewindMs` back. Valve's engine keeps 1 s, CS caps it at 200 ms and
 * Valorant at 140 ms, but those clients interpolate a few ms; ours spends INTERP.onlineMs of the window on
 * interpolation, so 250 ms covers about 150 ms of round trip before a player has to lead (TECH.md "Lag compensation").
 */
export const LAGCOMP = { maxRewindMs: 250 };

/**
 * B8b: a dropped player's seat is held this long (Colyseus' docs use the same 30 s): the operative stands idle
 * where it was, then a [BOT] takes it over. The client retries on its own meanwhile.
 */
export const RECONNECT = { holdMs: 30_000, retryMs: [500, 1000, 2000, 4000, 4000, 4000, 4000, 4000, 4000, 4000] };

/**
 * B8c rooms: at most `max` per server (the MAX_ROOMS env overrides it), 4-letter codes, a private room's code kept
 * this long once empty, and a socket that hasn't sent `join` by `joinWithinMs` is closed. Measured 2026-12-22 on the
 * dev container (1 CPU): ~0.2 ms of the 33 ms tick per room (sim + 7 bots + snapshots; a room of 8 humans costs the
 * same). So 20 rooms ≈ 4 ms on one full CPU; Render's free plan has 0.1 CPU (~2 ms a room): render.yaml sets 6.
 */
export const ROOMS = { max: 20, codeLength: 4, privateIdleMs: 10 * 60_000, joinWithinMs: 10_000 };

export const PING = { intervalMs: 1000, smooth: 0.3 };

// ---------------------------------------------------------------- B2 combat
export const BTN_COMBAT = {
  FIRE: 16,
  ADS: 32,
  RELOAD: 64,
  CYCLE_PRIMARY: 128, // practice range only: swap primary weapon type (loadout screen comes in B11)
} as const;


export const MAX_HP = 100;
export const ADS_MOVE_MULT = 0.65;

export type WeaponId = "carbine" | "wasp" | "breacher" | "sidewinder" | "longline";
/** B11a: the primaries on the loadout screen (and the practice range's T cycle), in that order. */
export const PRIMARIES: WeaponId[] = ["carbine", "wasp", "breacher", "longline"];
/** Clean an untrusted primary (join messages, URL, storage): anything else is the carbine. */
export function cleanPrimary(v: unknown): WeaponId {
  return PRIMARIES.find((w) => w === v) ?? "carbine";
}

export interface WeaponDef {
  name: string;
  auto: boolean;
  interval: number; // s between shots
  damage: number; // per bullet/pellet at close range
  falloffStart: number; // m
  falloffEnd: number; // m
  minDamage: number; // per bullet/pellet beyond falloffEnd
  headMult: number;
  /** Damage factor for a leg hit (1 if absent: legs count as body). */
  legMult?: number;
  pellets: number;
  mag: number;
  reserve: number;
  reload: number; // s (per shell if shellReload); from an empty magazine when `reloadPartial` is set
  /** B16e: s to reload with rounds still in the magazine (no chambering), if faster than `reload`. */
  reloadPartial?: number;
  shellReload: boolean;
  /** B16f: shell guns: s added to the first shell when the gun is empty (it goes straight into the chamber and the pump closes). */
  shellChamber?: number;
  draw: number; // s to switch to this weapon
  adsTime: number; // s to fully aim
  zoom: number; // FOV divisor while aiming
  spreadHip: number; // radians (cone half-angle)
  spreadAds: number;
  spreadMove: number; // added at full run speed
  spreadAir: number;
  /** Fixed recoil pattern: per shot [pitch up, yaw right] in radians. Repeats its last 4 steps. */
  recoil: [number, number][];
  recoilRecover: number; // per second, exponential
  range: number;
  /** B11a: how far this weapon's shot carries (m), if not the usual `SOUND.shot`. */
  loud?: number;
  /** One line for the loadout card. */
  role: string;
}

const r = (p: number, y: number): [number, number] => [p / 1000, y / 1000];

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  carbine: {
    name: "K-7 CARBINE", auto: true, interval: 0.1, damage: 28, falloffStart: 28, falloffEnd: 50, minDamage: 22, headMult: 2,
    // B16e: 1.6 s with rounds left, 2.1 s from empty (the user's rifle animates both; the user's pick)
    pellets: 1, mag: 25, reserve: 100, reload: 2.1, reloadPartial: 1.6, shellReload: false, draw: 0.45, adsTime: 0.22, zoom: 1.35,
    spreadHip: 0.03, spreadAds: 0.0035, spreadMove: 0.03, spreadAir: 0.08,
    // climbs straight up, then drifts right, then wiggles left: learnable
    recoil: [r(14, 0), r(14, 1), r(13, -1), r(12, 1), r(10, 3), r(8, 5), r(7, 6), r(6, 6), r(5, 3), r(4, -4), r(4, -6), r(3, -6), r(3, 4), r(3, 5), r(3, -3), r(3, -4)],
    recoilRecover: 9, range: 120, role: "all-rounder",
  },
  wasp: {
    name: "WASP SMG", auto: true, interval: 60 / 900, damage: 20, falloffStart: 12, falloffEnd: 30, minDamage: 13, headMult: 1.75,
    // B16f: 1.4 s with rounds left, 1.8 s from empty (the user's "Two times, like the rifle")
    pellets: 1, mag: 32, reserve: 128, reload: 1.8, reloadPartial: 1.4, shellReload: false, draw: 0.35, adsTime: 0.16, zoom: 1.18,
    spreadHip: 0.035, spreadAds: 0.012, spreadMove: 0.012, spreadAir: 0.05,
    // light, jittery climb with a left drift
    recoil: [r(8, 0), r(8, -2), r(7, 2), r(7, -3), r(6, -3), r(5, 2), r(5, -4), r(4, 3), r(4, -3), r(4, -2)],
    recoilRecover: 11, range: 90, role: "close range",
  },
  breacher: {
    name: "BREACHER", auto: false, interval: 0.8, damage: 13, falloffStart: 7, falloffEnd: 20, minDamage: 4, headMult: 1.5,
    // B16f: from empty the first shell goes into the chamber and the pump closes: 0.5 + 0.3 s (the pack's PumpClose)
    pellets: 9, mag: 6, reserve: 24, reload: 0.5, shellReload: true, shellChamber: 0.3, draw: 0.55, adsTime: 0.2, zoom: 1.1,
    spreadHip: 0.075, spreadAds: 0.055, spreadMove: 0.01, spreadAir: 0.02,
    recoil: [r(55, 4)], recoilRecover: 7, range: 45, role: "doorways",
  },
  sidewinder: {
    name: "SIDEWINDER", auto: false, interval: 0.16, damage: 34, falloffStart: 18, falloffEnd: 40, minDamage: 24, headMult: 2,
    // B16f: 1.1 s with rounds left, 1.4 s from empty
    pellets: 1, mag: 12, reserve: 48, reload: 1.4, reloadPartial: 1.1, shellReload: false, draw: 0.25, adsTime: 0.14, zoom: 1.2,
    spreadHip: 0.012, spreadAds: 0.002, spreadMove: 0.02, spreadAir: 0.05,
    recoil: [r(26, 2), r(24, -3), r(24, 3), r(22, -2)], recoilRecover: 10, range: 80, role: "sidearm",
  },
  /**
   * B11a (GDD §5): bolt sniper. One shot to the head (55 × 2.5), two to the body at any range on this map
   * (never below 50), loud: heard across the whole map. Hip fire is wild and the spread only
   * closes as the scope comes up (0.35 s), so a quick-scope is a gamble; moving while scoped widens it again.
   */
  longline: {
    // 2026-12-24 (the user): one shot to the head or body kills at any range (115 → 105 ≥ MAX_HP); legs ×0.5 don't
    name: "LONGLINE", auto: false, interval: 1.3, damage: 115, falloffStart: 30, falloffEnd: 60, minDamage: 105, headMult: 1.5, legMult: 0.5,
    // B16f: 2.4 s with rounds left, 3.0 s from empty
    pellets: 1, mag: 5, reserve: 20, reload: 3.0, reloadPartial: 2.4, shellReload: false, draw: 0.7, adsTime: 0.2, zoom: 3.4, // adsTime 0.35 → 0.2 (2026-12-24: the user, "fast paced")
    spreadHip: 0.1, spreadAds: 0.0008, spreadMove: 0.08, spreadAir: 0.15,
    recoil: [r(70, 0)], recoilRecover: 5, range: 160, loud: 100, role: "one-shot (not the legs)",
  },
};

export const RECOIL_RESET_TIME = 0.32; // s without firing: the pattern restarts at shot 1
export const DUMMY_RESPAWN = 2.0; // s

/** Hitboxes, relative to the feet. Shared by players and dummies. */
export const HITBOX = {
  bodyHalf: 0.3,
  headHalf: 0.14,
  standBodyTop: 1.48,
  standHeadTop: 1.82,
  crouchBodyTop: 0.98,
  crouchHeadTop: 1.3,
  // 2026-12-24 (the user: a sniper body shot kills "except if we hit the leg"): below these the body box is legs
  standLegTop: 0.85,
  crouchLegTop: 0.45,
} as const;

// ---------------------------------------------------------------- B3 combat loop
/**
 * R1 team deathmatch (GDD §0): two teams of 1 to TEAM_MAX players (uneven allowed). Team 0 wears blue, team 1 tan.
 * In code a player's team is still the field `squad` (0 or 1).
 */
export const TEAMS = 2;
export const TEAM_MAX = 3;
export const RESPAWN_TIME = 3; // s
export const SPAWN_PROTECT = 2; // s of no damage after spawning; ends early if you fire (common plugin default behaviour, TECH.md Sources)
export const FRIENDLY_FIRE = false;

/** Bot brain (B5a, GDD §10). Bots use the same inputs as a player: no aimbot, no wallhack. */
export const BOT = {
  viewDist: 42,
  fovCos: Math.cos((120 / 2) * (Math.PI / 180)),
  burstOn: 0.35,
  burstOff: 0.45,
  strafeEvery: 0.8,
  turnRate: 7, // rad/s max
  memory: 2.5, // s it keeps hunting a target it lost sight of
  retreatHp: 35, // GDD §10: retreat when below this
  retreatHold: 2.5, // s spent in cover (reloading) before going back in
  lookAround: 2.5, // s spent looking around where a sound came from
  /** A newer sound only replaces the one being investigated if it ranks at least as high, or this much later. */
  soundStale: 3,
  quietApproach: 12, // m: from here on an investigating bot walks (quiet steps)
  /** In a match, an investigation gives up after this many seconds. */
  matchInvestigate: 8,
} as const;

export type BotLevel = "easy" | "normal" | "hard";

export type BotStyle = "aggressive" | "defensive" | "patient" | "opportunist" | "chaotic";
export const BOT_STYLES: readonly BotStyle[] = ["aggressive", "defensive", "patient", "opportunist", "chaotic"];
/**
 * Personalities (B5b, GDD §10): one brain, different numbers. Each field biases a decision the brain
 * already makes (data-driven personality parameters, TECH.md Sources). Chances are per decision.
 */
export interface BotStyleDef {
  /** In a fight, close in while the target is farther than this (m). */
  push: number;
  /** Chance to take a cover point when a fight starts. */
  cover: number;
  /** Multipliers on the retreat hold and the look-around after an investigation. */
  hold: number;
  look: number;
  /** Walks the last 12 m to a sound (quiet steps). `roamWalk`: walks everywhere (always quiet). */
  quiet: boolean;
  roamWalk: boolean;
  /** Extra rank for gunshots: it goes to other people's fights. */
  shotRank: number;
  /** Target choice: distance counts this much less for an enemy facing away (third-partying, backstabs). */
  backstab: number;
  /** Chance to jump when it changes strafe direction. */
  jumpy: number;
}
export const BOT_STYLE: Record<BotStyle, BotStyleDef> = {
  aggressive: { push: 6, cover: 0.1, hold: 0.6, look: 0.6, quiet: false, roamWalk: false, shotRank: 1, backstab: 0, jumpy: 0.1 },
  defensive: { push: 30, cover: 0.9, hold: 1.6, look: 2, quiet: true, roamWalk: false, shotRank: 0, backstab: 0, jumpy: 0 },
  patient: { push: 30, cover: 0.7, hold: 1.4, look: 3, quiet: true, roamWalk: true, shotRank: 0, backstab: 0.2, jumpy: 0 },
  opportunist: { push: 14, cover: 0.5, hold: 1, look: 1, quiet: true, roamWalk: false, shotRank: 2, backstab: 0.5, jumpy: 0 },
  chaotic: { push: 10, cover: 0.3, hold: 0.8, look: 0.7, quiet: false, roamWalk: false, shotRank: 0, backstab: 0, jumpy: 0.35 },
};
/**
 * Difficulty (GDD §10): reaction 200–450 ms across the levels, aim error, and how often a bot
 * and how fast its aim settles.
 */
export const BOT_LEVELS: Record<BotLevel, { reaction: [number, number]; aimErrorStart: number; aimErrorMin: number; aimSettle: number }> = {
  easy: { reaction: [0.36, 0.45], aimErrorStart: 0.16, aimErrorMin: 0.045, aimSettle: 1.6 },
  normal: { reaction: [0.28, 0.38], aimErrorStart: 0.11, aimErrorMin: 0.025, aimSettle: 1.2 },
  hard: { reaction: [0.2, 0.28], aimErrorStart: 0.07, aimErrorMin: 0.015, aimSettle: 0.8 },
};

// ---------------------------------------------------------------- B4a sound (GDD §4.1, TECH.md tiers)
export type SoundKind = "shot" | "step" | "land" | "reload" | "slide";
/** Hearing radius (m) of each sound. 2026-12-23: sounds play once (the delayed echo replays were removed). */
export const SOUND: Record<SoundKind, number> = {
  shot: 60,
  step: 18,
  land: 15,
  reload: 8,
  slide: 15, // B16i: a slide starting (as loud as a landing)
};
/** Walking (Z) and crouching: a 4 m step. */
export const QUIET_STEP_RADIUS = 4;
/**
 * B8b anti-cheat: a client is only sent another player's sound within its hearing radius plus this
 * margin of where it listens. The margin covers the client's predicted ears being ahead of the server's.
 */
export const HEAR_MARGIN = 4;
/** Metres per footstep. */
export const STRIDE = { run: 2.0, sprint: 2.4, quiet: 1.4 };
/** Moving faster than this (m/s, on the ground) makes a loud step: between walk (2.6) and ADS-run (3.25). */
export const LOUD_STEP_SPEED = 3.0;
/** Landing faster than this (m/s down) makes a landing sound: a plain jump lands at ~7. */
export const LAND_SPEED = 5.5;

// ---------------------------------------------------------------- R1 team deathmatch (GDD §0)
/**
 * Score per player (sorts the Tab scoreboard, picks the MVP): a kill is the only thing that scores.
 * The match: first team to `target` kills wins. Quick play plays to 50 in 10 minutes (Black Ops Cold War's Face Off
 * plays small teams to 50 in 6, TECH.md Sources); a private room's host picks a target from `targets`. At the time
 * limit the team ahead wins; level = overtime, the next kill wins, and after `overtimeMax` s it is a draw.
 */
export const SCORE = { kill: 100 } as const;
export const AWARDS = {
  /** Sharpshooter needs this many shots fired (one trigger pull = one shot, a shotgun blast too). */
  minShots: 15,
} as const;

export const MATCH = {
  time: 600, // s (10 min)
  target: 50,
  targets: [10, 25, 50] as readonly number[],
  overtimeMax: 120, // s
} as const;
