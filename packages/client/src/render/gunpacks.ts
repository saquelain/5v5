import type { WeaponId } from "@echo/shared";
import type { ModelName } from "./models";

/*
  B16e/B16f: the user's gun packs (public/models/<gun>.glb, sounds in public/sounds/<gun>, flash images in
  public/fx/<gun>). Pure timing rules here, so they are tested without a GPU: which clip a gun event plays, how
  fast (stretched to the game's own times), and when each sound, case and dropped magazine happen. Clip lengths and
  sound times come from each pack's README and keyframes.
*/

export type GunClip = "Fire" | "FireLoop" | "FireLast" | "Reload" | "ReloadEmpty" | "DryFire" | "LoadShell" | "LoadShellOpen" | "PumpClose";

export interface GunPack {
  /** Folder name of the pack's sounds and flash images, and the gun file's name. */
  dir: "rifle" | "smg" | "shotgun" | "pistol" | "sniper";
  model: ModelName;
  caseModel: ModelName;
  /** The loose magazine that falls out on a reload; none for the shotgun. */
  magModel?: ModelName;
  sounds: readonly string[];
  /** Each clip's length in the file (s). */
  clips: Partial<Record<GunClip, number>>;
  /** Sounds inside a clip, at the clip's own time (s), from the README's table. */
  cues: Partial<Record<GunClip, readonly [string, number][]>>;
  /** The sound of a spent case landing. */
  landSound: string;
  /** When the spent case flies out in the shot clips (clip time, s): at once, or when the pump or bolt goes back. */
  caseAt: number;
  /** Pump and bolt guns: the shot clip holds the whole cycle, so it is sped up to fit the game's time between shots. */
  cycleFire?: boolean;
}

const MAG_SOUNDS = (inAt: number): [string, number][] => [
  ["magazine-out", 0.08],
  ["magazine-in", inAt],
];

export const GUN_PACKS: Record<WeaponId, GunPack> = {
  carbine: {
    dir: "rifle", model: "rifle", caseModel: "rifle-case", magModel: "rifle-magazine", landSound: "case-hits-ground", caseAt: 0,
    sounds: ["shot", "bolt-locks-open", "empty-click", "magazine-out", "magazine-in", "handle-pull", "bolt-release", "case-hits-ground"],
    clips: { Fire: 0.5, FireLoop: 0.087, FireLast: 0.5, Reload: 1.117, ReloadEmpty: 1.6, DryFire: 0.2 },
    // the rifle README lists the magazine sounds under Reload only; ReloadEmpty's magazine keys are the same (0.08–0.94 s)
    cues: { FireLast: [["bolt-locks-open", 0.03]], DryFire: [["empty-click", 0.03]], Reload: MAG_SOUNDS(0.95), ReloadEmpty: [...MAG_SOUNDS(0.95), ["handle-pull", 1.18], ["bolt-release", 1.42]] },
  },
  wasp: {
    dir: "smg", model: "smg", caseModel: "smg-case", magModel: "smg-magazine", landSound: "case-hits-ground", caseAt: 0,
    sounds: ["shot", "bolt-locks-open", "empty-click", "magazine-out", "magazine-in", "handle-pull", "bolt-release", "case-hits-ground"],
    clips: { Fire: 0.5, FireLoop: 0.067, FireLast: 0.5, Reload: 1.117, ReloadEmpty: 1.6, DryFire: 0.2 },
    cues: { FireLast: [["bolt-locks-open", 0.03]], DryFire: [["empty-click", 0.03]], Reload: MAG_SOUNDS(0.96), ReloadEmpty: [...MAG_SOUNDS(0.96), ["handle-pull", 1.18], ["bolt-release", 1.42]] },
  },
  sidewinder: {
    dir: "pistol", model: "pistol", caseModel: "pistol-case", magModel: "pistol-magazine", landSound: "case-hits-ground", caseAt: 0,
    sounds: ["shot", "slide-locks-open", "empty-click", "magazine-out", "magazine-in", "slide-pull", "slide-release", "case-hits-ground"],
    clips: { Fire: 0.5, FireLast: 0.5, Reload: 1.117, ReloadEmpty: 1.6, DryFire: 0.2 },
    cues: { FireLast: [["slide-locks-open", 0.03]], DryFire: [["empty-click", 0.03]], Reload: MAG_SOUNDS(0.96), ReloadEmpty: [...MAG_SOUNDS(0.96), ["slide-pull", 1.18], ["slide-release", 1.42]] },
  },
  longline: {
    dir: "sniper", model: "sniper", caseModel: "sniper-case", magModel: "sniper-magazine", landSound: "case-hits-ground", caseAt: 0.57, cycleFire: true,
    sounds: ["shot", "bolt-up", "bolt-back", "bolt-forward", "bolt-down", "empty-click", "magazine-out", "magazine-in", "case-hits-ground"],
    clips: { Fire: 1.3, FireLast: 1.3, Reload: 1.117, ReloadEmpty: 1.75, DryFire: 0.2 },
    cues: {
      Fire: [["bolt-up", 0.33], ["bolt-back", 0.46], ["bolt-forward", 0.74], ["bolt-down", 0.98]],
      FireLast: [["bolt-up", 0.33], ["bolt-back", 0.46]], // the bolt stays back
      DryFire: [["empty-click", 0.03]],
      Reload: MAG_SOUNDS(0.96),
      ReloadEmpty: [...MAG_SOUNDS(0.96), ["bolt-forward", 1.21], ["bolt-down", 1.44]],
    },
  },
  breacher: {
    dir: "shotgun", model: "shotgun", caseModel: "shotgun-shell", landSound: "shell-hits-ground", caseAt: 0.28, cycleFire: true,
    sounds: ["shot", "pump-back", "pump-forward", "shell-in", "empty-click", "shell-hits-ground"],
    clips: { Fire: 0.95, FireLast: 0.95, ReloadEmpty: 2.858, LoadShell: 0.458, LoadShellOpen: 0.458, PumpClose: 0.3, DryFire: 0.2 },
    cues: {
      Fire: [["pump-back", 0.18], ["pump-forward", 0.42]],
      FireLast: [["pump-back", 0.18]], // the pump stays back
      DryFire: [["empty-click", 0.03]],
      LoadShell: [["shell-in", 0.44]],
      LoadShellOpen: [["shell-in", 0.44]],
      PumpClose: [["pump-forward", 0.04]],
    },
  },
};

/**
 * Animated parts the game does itself, left out of every clip: "Recoil" (the viewmodel's own kick spring, as the
 * READMEs advise) and the spent case or shell (the viewmodel throws its own, one per shot, from CaseEject).
 */
export const DROPPED_TRACKS: readonly string[] = ["Recoil", "EmptyCase", "EmptyShell"];
/** Of those, the parts hidden in the gun: the game's own casings replace them. */
export const HIDDEN_PARTS: readonly string[] = ["EmptyCase", "EmptyShell"];

/** When the old magazine leaves the gun in every pack's reload clips (its scale reaches 0), clip time (s). */
export const MAG_DROP_AT = 0.38;

/** A reload clip is never slowed below this (the rifle's 0.70x is the slowest natural one): the Longline's 2.4 s would make a 1.1 s clip slow motion. */
export const MIN_RELOAD_SPEED = 0.65;

/** The clip a shot plays: the last round locks the bolt, slide or pump back. */
export function fireClip(magLeft: number): GunClip {
  return magLeft === 0 ? "FireLast" : "Fire";
}

/** A magazine gun's reload clip: from empty a round is chambered too. */
export function reloadClip(magLeft: number): GunClip {
  return magLeft === 0 ? "ReloadEmpty" : "Reload";
}

/** A shell gun's clips for one shell: into an empty gun the shell goes into the chamber and the pump closes after. */
export function shellClips(magLeft: number): GunClip[] {
  return magLeft === 0 ? ["LoadShellOpen", "PumpClose"] : ["LoadShell"];
}

/** Playback speed that makes the `clips` (played one after another) last `seconds`, the game's own time for them. */
export function clipSpeed(pack: GunPack, clips: GunClip | GunClip[], seconds: number): number {
  const len = (Array.isArray(clips) ? clips : [clips]).reduce((a, c) => a + (pack.clips[c] ?? 0), 0);
  return seconds > 0 && len > 0 ? len / seconds : 1;
}

/** The reload clip's speed: stretched to the reload time, never slower than MIN_RELOAD_SPEED (it then holds its last pose). */
export function reloadSpeed(pack: GunPack, clip: GunClip, seconds: number): number {
  return Math.max(MIN_RELOAD_SPEED, clipSpeed(pack, clip, seconds));
}

/** A shot clip's speed: 1, or for a pump or bolt gun fast enough that the cycle ends before the next shot can. */
export function fireSpeed(pack: GunPack, clip: GunClip, interval: number): number {
  return pack.cycleFire ? Math.max(1, clipSpeed(pack, clip, interval)) : 1;
}

/** The sounds of a clip played at `speed`, in real seconds from its start. */
export function clipCues(pack: GunPack, clip: GunClip, speed: number): { sound: string; at: number }[] {
  return (pack.cues[clip] ?? []).map(([sound, t]) => ({ sound, at: t / speed }));
}

/** Whether a track (three.js name "Node.property") belongs to a part the game animates itself. */
export function droppedTrack(trackName: string): boolean {
  const node = trackName.slice(0, trackName.lastIndexOf("."));
  return DROPPED_TRACKS.includes(node);
}

/** Every pack's recorded shot, by gun: loaded for all guns at the start (other players' shots are heard too). */
export function shotSample(id: WeaponId): string {
  return `${GUN_PACKS[id].dir}/shot`;
}
