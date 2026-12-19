import { AWARDS, SCORE } from "../constants.js";
import type { MatchStats } from "./match.js";

/** One player's match numbers: the World's kills and deaths plus the Match's stats (B6c). */
export interface ScoreRow extends MatchStats {
  id: number;
  squad: number;
  kills: number;
  deaths: number;
}

/** The match score: sorts the Tab scoreboard and picks the MVP. Weights in constants.ts (SCORE). */
export function playerScore(r: ScoreRow): number {
  return r.kills * SCORE.kill + r.pickups * SCORE.pickup + r.extractions * SCORE.extraction + r.stopped * SCORE.stopped + r.ghosts * SCORE.ghost;
}

export type AwardKey = "mvp" | "sharpshooter" | "ghost" | "courier" | "closer" | "spoilsport";

export interface Award {
  key: AwardKey;
  /** Who won it, or -1 when nobody qualified (nobody extracted, nobody fired 15 shots, ...). */
  id: number;
  /** The number it was won on: score, accuracy 0..1, or a count. */
  value: number;
}

/** In GDD §3 order. */
export const AWARD_KEYS: readonly AwardKey[] = ["mvp", "sharpshooter", "ghost", "courier", "closer", "spoilsport"];

/**
 * Match-end awards (GDD §3): the best player for each, or nobody if no one scored at all on it.
 * Ties go to the higher match score, then fewer deaths, then the lower id (so every client agrees).
 */
export function matchAwards(rows: readonly ScoreRow[]): Award[] {
  const value: Record<AwardKey, (r: ScoreRow) => number> = {
    mvp: playerScore,
    sharpshooter: (r) => (r.shots >= AWARDS.minShots ? r.hits / r.shots : 0),
    ghost: (r) => r.ghosts,
    courier: (r) => r.pickups,
    closer: (r) => r.extractions,
    spoilsport: (r) => r.stopped,
  };
  return AWARD_KEYS.map((key) => {
    let best: ScoreRow | null = null;
    let bestV = 0;
    for (const r of rows) {
      const v = value[key](r);
      if (v <= 0) continue;
      const better =
        !best || v > bestV || (v === bestV && (playerScore(r) - playerScore(best) || best.deaths - r.deaths || best.id - r.id) > 0);
      if (better) {
        best = r;
        bestV = v;
      }
    }
    return { key, id: best ? best.id : -1, value: bestV };
  });
}
