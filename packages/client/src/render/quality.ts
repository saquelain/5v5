// B16a: graphics quality. "high" = PBR surfaces + the post-processing chain (post.ts); "low" = the pre-B16a look
// (Lambert, no post), for weak machines. ?quality=high|low forces it; otherwise the last choice, else high, and a
// high that can't hold the frame rate drops to low by itself once (not under automation: test browsers render in
// software and would always drop).
import type { Quality } from "./mapMesh";

export const QUALITY = {
  /** Median frame time over the sample that sends "high" to "low" (ms): below ~45 fps. */
  dropAboveMs: 1000 / 45,
  warmupS: 3,
  sampleFrames: 240,
  storageKey: "echo.quality",
};

export function initialQuality(params: URLSearchParams): { quality: Quality; forced: boolean } {
  const p = params.get("quality");
  if (p === "high" || p === "low") return { quality: p, forced: true };
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(QUALITY.storageKey);
  } catch {
    /* storage blocked (some embeds): use the default */
  }
  return { quality: saved === "low" ? "low" : "high", forced: false };
}

/** Watches frame times while playing; calls `drop` once if "high" is too slow. */
export class AutoQuality {
  private played = 0;
  private readonly frames: number[] = [];
  private done: boolean;

  constructor(private readonly drop: () => void, enabled: boolean) {
    this.done = !enabled || (typeof navigator !== "undefined" && navigator.webdriver === true);
  }

  /** One frame: its length (ms), and whether the player is actually in the game with the tab visible. */
  frame(ms: number, playing: boolean): void {
    if (this.done || !playing) return;
    this.played += ms / 1000;
    if (this.played < QUALITY.warmupS) return;
    this.frames.push(ms);
    if (this.frames.length < QUALITY.sampleFrames) return;
    const sorted = [...this.frames].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1]!;
    this.done = true;
    if (median > QUALITY.dropAboveMs) {
      try {
        localStorage.setItem(QUALITY.storageKey, "low");
      } catch {
        /* not remembered: it will measure again next time */
      }
      this.drop();
    }
  }
}
