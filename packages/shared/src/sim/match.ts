import { MATCH, TEAMS, TICK_DT } from "../constants.js";
import type { SimPlayer } from "./world.js";

/**
 * TEAM DEATHMATCH (R1, GDD §0). Two teams; killing an enemy scores 1 for the killer's team; the first team to
 * `target` wins. When the clock runs out the team ahead wins; level = overtime: the next kill wins, and after
 * MATCH.overtimeMax s it is a draw. Pure sim: no DOM, no wall clock, no randomness.
 */
export type MatchEvent =
  | { e: "overtime" }
  | { e: "matchEnd"; winner: number; scores: number[] };

/** Per player, for the results screen, the Tab scoreboard and the awards (B6c). Kills and deaths are on SimPlayer. */
export interface MatchStats {
  /** Trigger pulls (a shotgun blast is one), and how many of them damaged an enemy player. */
  shots: number;
  hits: number;
  /** Kills made with a headshot. */
  heads: number;
}

/** What the World does for the match: report what happened. */
export interface MatchHost {
  emit(ev: MatchEvent): void;
}

export interface MatchOptions {
  /** Kills to win (a private room's host picks one of MATCH.targets); default MATCH.target. */
  target?: number;
}

/** Clean an untrusted kill target (join message, URL) to one of MATCH.targets. */
export function cleanTarget(v: unknown): number {
  return MATCH.targets.find((t) => t === v) ?? MATCH.target;
}

export class Match {
  timeLeft: number = MATCH.time;
  readonly target: number;
  readonly scores: number[] = Array.from({ length: TEAMS }, () => 0);
  /** The clock ran out level: the next kill wins. `timeLeft` then counts the overtime down. */
  overtime = false;
  over = false;
  /** Winning team, -1 = draw. */
  winner = -1;
  readonly stats = new Map<number, MatchStats>();

  constructor(opts: MatchOptions = {}) {
    this.target = cleanTarget(opts.target);
  }

  statsOf(id: number): MatchStats {
    let s = this.stats.get(id);
    if (!s) this.stats.set(id, (s = { shots: 0, hits: 0, heads: 0 }));
    return s;
  }

  /** A trigger pull (accuracy for the Sharpshooter award). */
  shot(id: number, hit: boolean): void {
    if (this.over) return;
    const s = this.statsOf(id);
    s.shots++;
    if (hit) s.hits++;
  }

  /** A player died. Only an enemy's kill scores (no attacker, or a teammate, scores nothing). */
  onKill(host: MatchHost, victim: SimPlayer, attacker: SimPlayer | null, head: boolean): void {
    if (this.over || !attacker || attacker === victim || attacker.squad === victim.squad) return;
    const team = attacker.squad;
    if (team < 0 || team >= TEAMS) return;
    this.scores[team]!++;
    if (head) this.statsOf(attacker.id).heads++;
    if (this.overtime || this.scores[team]! >= this.target) this.end(host);
  }

  /** End now (also the dev hook). The team with more kills wins; level = a draw. */
  end(host: MatchHost): void {
    if (this.over) return;
    this.over = true;
    const [a, b] = this.scores as [number, number];
    this.winner = a > b ? 0 : b > a ? 1 : -1;
    host.emit({ e: "matchEnd", winner: this.winner, scores: [...this.scores] });
  }

  step(host: MatchHost): void {
    if (this.over) return;
    this.timeLeft = Math.max(0, this.timeLeft - TICK_DT);
    if (this.timeLeft > 1e-9) return;
    if (this.overtime || this.scores[0] !== this.scores[1]) {
      this.end(host);
      return;
    }
    this.overtime = true;
    this.timeLeft = MATCH.overtimeMax;
    host.emit({ e: "overtime" });
  }
}
