/*
  B16e: the user's rifle pack (public/models/rifle.glb, sounds in public/sounds/rifle). Pure timing rules here,
  so they are tested without a GPU: which clip a gun event plays, how fast (stretched to the game's own times),
  and when each sound and the dropped magazine happen. Clip times come from the pack's README and keyframes.
*/

export type RifleClip = "Fire" | "FireLoop" | "FireLast" | "Reload" | "ReloadEmpty" | "DryFire";

export type RifleSound = "shot" | "bolt-locks-open" | "empty-click" | "magazine-out" | "magazine-in" | "handle-pull" | "bolt-release" | "case-hits-ground";

export const RIFLE_SOUNDS: readonly RifleSound[] = ["shot", "bolt-locks-open", "empty-click", "magazine-out", "magazine-in", "handle-pull", "bolt-release", "case-hits-ground"];

/** Each clip's length in the file (s). */
export const CLIP_LENGTH: Record<RifleClip, number> = { Fire: 0.5, FireLoop: 0.087, FireLast: 0.5, Reload: 1.117, ReloadEmpty: 1.6, DryFire: 0.2 };

/**
 * Animated parts the game does itself, left out of every clip: "Recoil" (the viewmodel's own kick spring, as the
 * README advises) and "EmptyCase" (the viewmodel throws its own casings, one per shot, from CaseEject).
 */
export const DROPPED_TRACKS: readonly string[] = ["Recoil", "EmptyCase"];

/** Sounds inside a clip, at the clip's own time (s), from the README's table. */
const CLIP_SOUNDS: Partial<Record<RifleClip, readonly [RifleSound, number][]>> = {
  FireLast: [["bolt-locks-open", 0.03]],
  DryFire: [["empty-click", 0.03]],
  Reload: [
    ["magazine-out", 0.08],
    ["magazine-in", 0.95],
  ],
  // the README lists the magazine sounds under Reload only; ReloadEmpty's magazine keys are the same (0.08–0.94 s)
  ReloadEmpty: [
    ["magazine-out", 0.08],
    ["magazine-in", 0.95],
    ["handle-pull", 1.18],
    ["bolt-release", 1.42],
  ],
};

/** When the old magazine leaves the gun in both reload clips (its scale reaches 0), clip time (s). */
export const MAG_DROP_AT = 0.38;

/** The clip a shot plays: the last round locks the bolt back. */
export function fireClip(magLeft: number): RifleClip {
  return magLeft === 0 ? "FireLast" : "Fire";
}

/** The reload clip: from empty the handle is pulled to chamber a round. */
export function reloadClip(magLeft: number): RifleClip {
  return magLeft === 0 ? "ReloadEmpty" : "Reload";
}

/** Playback speed that makes `clip` last `seconds` (the game's own time for it). */
export function clipSpeed(clip: RifleClip, seconds: number): number {
  return seconds > 0 ? CLIP_LENGTH[clip] / seconds : 1;
}

/** The sounds of a clip played at `speed`, in real seconds from its start. */
export function clipCues(clip: RifleClip, speed: number): { sound: RifleSound; at: number }[] {
  return (CLIP_SOUNDS[clip] ?? []).map(([sound, t]) => ({ sound, at: t / speed }));
}

/** Whether a track (three.js name "Node.property") belongs to a part the game animates itself. */
export function droppedTrack(trackName: string): boolean {
  const node = trackName.slice(0, trackName.lastIndexOf("."));
  return DROPPED_TRACKS.includes(node);
}
