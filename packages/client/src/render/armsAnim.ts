import type { CharacterId } from "@echo/shared";
import type { GunClip, GunPack } from "./gunpacks";

/*
  B16h: the user's first-person arms pack (public/models/arms-*.glb, anim-*.glb). Pure rules here, tested without a
  GPU: which arms you wear, which arm clip each moment plays and how fast, and when the gun's own clip starts inside
  it. Lengths and delays come from the pack's README (the same facts are in each clip's extras).
*/

/** Your arms: your character's (the operative wears blue: you are always in your own squad). */
export type ArmsFile = "arms-operator-blue" | "arms-ghost" | "arms-spectre" | "arms-wraith";
export function armsFile(c: CharacterId): ArmsFile {
  return c === "ghost" ? "arms-ghost" : c === "spectre" ? "arms-spectre" : c === "wraith" ? "arms-wraith" : "arms-operator-blue";
}

/** One animation file per gun type, by the gun pack's folder. */
export type AnimFile = "anim-ar" | "anim-smg" | "anim-sniper" | "anim-shotgun" | "anim-pistol";
export function animFile(dir: GunPack["dir"]): AnimFile {
  return dir === "rifle" ? "anim-ar" : `anim-${dir}`;
}

export type ArmClip =
  | "Idle" | "Aim" | "Walk" | "AimWalk" | "Run" | "Sprint" | "IdleEmpty" | "AimEmpty"
  | "Fire" | "AimFire" | "FireLast" | "AimFireLast" | "FireLoop" | "AimFireLoop" | "DryFire" | "AimDryFire" | "Reload" | "ReloadEmpty"
  | "LoadShell" | "LoadShellOpen" | "ReloadStart" | "ReloadEnd" | "ReloadStartOpen" | "PumpClose" | "Draw" | "Jump" | "Land"
  | "Slide";

/** The gun clip an arm clip starts, and how far into the arm clip (s, at speed 1). README: "+0.30" etc. */
export function gunPart(c: ArmClip): { clip: GunClip; delay: number } | null {
  switch (c) {
    case "Fire": case "AimFire": return { clip: "Fire", delay: 0 };
    case "FireLast": case "AimFireLast": return { clip: "FireLast", delay: 0 };
    case "DryFire": case "AimDryFire": return { clip: "DryFire", delay: 0 };
    case "Reload": return { clip: "Reload", delay: 0.3 };
    case "ReloadEmpty": return { clip: "ReloadEmpty", delay: 0.3 };
    case "LoadShell": return { clip: "LoadShell", delay: 0 };
    case "LoadShellOpen": return { clip: "LoadShellOpen", delay: 0 };
    case "PumpClose": return { clip: "PumpClose", delay: 0.22 };
    default: return null;
  }
}

/** Clip speeds of the moving loops (m/s, README: like the characters). */
const WALK = 1.88;
const RUN = 5.86;
const SPRINT = 5.83;
const RUN_FROM = 3.6;
const STILL = 0.35;
const rate = (speed: number, clip: number): number => Math.min(2.2, Math.max(0.6, speed / clip));

/**
 * The loops for how you move: one from the hip, one aimed, faded by the aim amount (README: "between Idle and Aim
 * simply fade"). A shotgun with its pump back (fired dry) holds the empty pose, still or moving.
 */
export function armLoop(m: { speed: number; sprinting: boolean; pumpBack: boolean }): { hip: ArmClip; aim: ArmClip; hipRate: number; aimRate: number } {
  if (m.pumpBack) return { hip: "IdleEmpty", aim: "AimEmpty", hipRate: 1, aimRate: 1 };
  if (m.sprinting) return { hip: "Sprint", aim: "AimWalk", hipRate: rate(m.speed, SPRINT), aimRate: rate(m.speed, WALK) };
  if (m.speed >= RUN_FROM) return { hip: "Run", aim: "AimWalk", hipRate: rate(m.speed, RUN), aimRate: rate(m.speed, WALK) };
  if (m.speed >= STILL) return { hip: "Walk", aim: "AimWalk", hipRate: rate(m.speed, WALK), aimRate: rate(m.speed, WALK) };
  return { hip: "Idle", aim: "Aim", hipRate: 1, aimRate: 1 };
}

/** Aimed from halfway in. */
const aimed = (ads: number): boolean => ads >= 0.5;
/**
 * A shot. Full auto plays the pack's held-trigger loop once a shot (README: FireLoop, "held trigger"), so a burst is
 * one kick after another and a tap is one kick; the last round, FireLast (the bolt stays open).
 */
export function armShot(magLeft: number, ads: number, auto: boolean): ArmClip {
  const a = aimed(ads);
  if (magLeft === 0) return a ? "AimFireLast" : "FireLast";
  if (auto) return a ? "AimFireLoop" : "FireLoop";
  return a ? "AimFire" : "Fire";
}

/**
 * How fast a shot plays: a loop fits the gap between shots exactly; a pump or bolt gun's shot fits it if it is
 * shorter (the pump or bolt must be done before the next one, like the gun's own clip); else as made.
 */
export function shotSpeed(clip: ArmClip, len: number, interval: number, cycles: boolean): number {
  if (len <= 0 || interval <= 0) return 1;
  if (clip === "FireLoop" || clip === "AimFireLoop") return len / interval;
  return cycles ? Math.max(1, len / interval) : 1;
}
/**
 * 2026-12-24 playtest: an aimed shot's clip holds the gun at the eye; let go of the aim during it (a quick-scope) and
 * the sniper's bolt was worked in the middle of the screen once the scope picture went. Under this aim (the scope's own
 * threshold for a scoped gun, else the hip/aim line) an aimed shot hands over to its hip twin.
 */
const HIP_TWIN: Partial<Record<ArmClip, ArmClip>> = { AimFire: "Fire", AimFireLast: "FireLast", AimFireLoop: "FireLoop", AimDryFire: "DryFire" };
export function hipTwin(move: ArmClip | null, ads: number, scoped: boolean): ArmClip | null {
  const twin = move ? HIP_TWIN[move] : undefined;
  return twin && ads < (scoped ? SCOPE_UP : 0.5) ? twin : null;
}
/** The aim (raw, `GunState.ads`) above which a scoped gun's scope picture covers the screen (main.ts `scoped`). */
export const SCOPE_UP = 0.85;

export function armDry(ads: number): ArmClip {
  return aimed(ads) ? "AimDryFire" : "DryFire";
}
export function armReload(magLeft: number): ArmClip {
  return magLeft === 0 ? "ReloadEmpty" : "Reload";
}

/**
 * The shotgun, shell by shell (README): the first shell of a reload brings the hand to the port first; into an empty
 * gun the port is reached with the pump open and the pump closes after the shell. ReloadEnd when the reload is over.
 */
export function shellSteps(first: boolean, magLeft: number): ArmClip[] {
  if (magLeft === 0) return first ? ["ReloadStartOpen", "LoadShellOpen", "PumpClose"] : ["LoadShellOpen", "PumpClose"];
  return first ? ["ReloadStart", "LoadShell"] : ["LoadShell"];
}

/** Never slower than this (the gun packs' rule): a longer game time holds the last pose instead. */
export const MIN_ARM_SPEED = 0.65;

/** The speed that makes `steps` (played one after another) take `seconds`. */
export function stepsSpeed(steps: ArmClip[], len: (c: ArmClip) => number, seconds: number): number {
  const total = steps.reduce((a, c) => a + len(c), 0);
  return seconds > 0 && total > 0 ? Math.max(MIN_ARM_SPEED, total / seconds) : 1;
}

/** When each gun clip starts inside `steps` played at `speed` (real s from the start). */
export function gunStarts(steps: ArmClip[], len: (c: ArmClip) => number, speed: number): { clip: GunClip; at: number }[] {
  const out: { clip: GunClip; at: number }[] = [];
  let t = 0;
  for (const s of steps) {
    const g = gunPart(s);
    if (g) out.push({ clip: g.clip, at: (t + g.delay) / speed });
    t += len(s);
  }
  return out;
}
