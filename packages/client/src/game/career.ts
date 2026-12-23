// B13b: weapon mastery and daily challenges, on top of the B13a save (game/progress.ts). Pure (no DOM).
// Mastery: each gun earns points from its own kills (headshots more) and climbs ranks I to V; a rank gives a badge and
// one-off account XP (skins wait for the weapon models: the user's call, 2026-12-23). Daily: three challenges a day,
// picked from the local date (everyone on the same date gets the same three), done across any number of matches; no
// streaks, nothing lost for a missed day but the day's own three.
import { WEAPONS, type WeaponId } from "@echo/shared";
import { addXp, matchXp, type Daily, type Gain, type MatchLine, type MatchStats, type Progress } from "./progress";

export const MASTERY = {
  kill: 10,
  /** Extra for a headshot kill. */
  head: 5,
  /** Points to reach rank I … V (a rank V gun is about 120 kills). */
  ranks: [100, 300, 600, 1000, 1500],
  /** Account XP for reaching rank n: n × this. */
  rankXp: 100,
} as const;

export const RANK_NAMES = ["", "I", "II", "III", "IV", "V"] as const;

export interface RankInfo {
  rank: number;
  /** Points into this rank and what the next needs (need 0 at rank V: maxed). */
  into: number;
  need: number;
}

export function rankOf(points: number): RankInfo {
  const p = Math.max(0, Math.floor(points || 0));
  let rank = 0;
  while (rank < MASTERY.ranks.length && p >= MASTERY.ranks[rank]!) rank++;
  if (rank === MASTERY.ranks.length) return { rank, into: 0, need: 0 };
  const floor = rank ? MASTERY.ranks[rank - 1]! : 0;
  return { rank, into: p - floor, need: MASTERY.ranks[rank]! - floor };
}

/** What a match gives the career, counted by the client: kill events with you as the killer, and your score row. */
export interface MatchTally extends MatchStats {
  heads: number;
  ghosts: number;
  /** Kills and headshot kills per weapon. */
  weaponKills: Partial<Record<WeaponId, number>>;
  weaponHeads: Partial<Record<WeaponId, number>>;
}

type Stat = (t: MatchTally) => number;
export interface ChallengeDef {
  id: string;
  text: string;
  target: number;
  xp: number;
  stat: Stat;
  /** At most one weapon challenge a day. */
  weapon?: WeaponId;
}

const weaponKill = (w: WeaponId): ChallengeDef => ({
  id: `k_${w}`,
  text: `Get 5 kills with the ${WEAPONS[w].name}`,
  target: 5,
  xp: 200,
  stat: (t) => t.weaponKills[w] ?? 0,
  weapon: w,
});

/** The pool. Each can be done in one or two matches (low requirements: Roblox's quest guide). */
export const CHALLENGES: readonly ChallengeDef[] = [
  { id: "extract", text: "Extract 2 cores", target: 2, xp: 250, stat: (t) => t.extractions },
  { id: "pickup", text: "Pick up 3 cores", target: 3, xp: 200, stat: (t) => t.pickups },
  { id: "stopped", text: "Stop 2 core carriers", target: 2, xp: 250, stat: (t) => t.stopped },
  { id: "win", text: "Win a match", target: 1, xp: 250, stat: (t) => (t.result === "win" ? 1 : 0) },
  { id: "kills", text: "Get 10 kills", target: 10, xp: 200, stat: (t) => t.kills },
  { id: "heads", text: "Get 3 headshot kills", target: 3, xp: 200, stat: (t) => t.heads },
  { id: "ghosts", text: "Fool 2 enemies with a Phantom", target: 2, xp: 250, stat: (t) => t.ghosts },
  { id: "matches", text: "Play 3 matches", target: 3, xp: 150, stat: () => 1 },
  weaponKill("carbine"),
  weaponKill("wasp"),
  weaponKill("breacher"),
  weaponKill("longline"),
  weaponKill("sidewinder"),
];

export const challengeById = (id: string): ChallengeDef | undefined => CHALLENGES.find((c) => c.id === id);

/** The local date, YYYY-MM-DD (a new day starts at the player's own midnight). */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The day's three: a seeded draw from the date, distinct, at most one weapon challenge. */
export function dailyFor(day: string): string[] {
  let h = 2166136261;
  for (let i = 0; i < day.length; i++) h = Math.imul(h ^ day.charCodeAt(i), 16777619);
  const rnd = (): number => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out: string[] = [];
  let weapon = false;
  while (out.length < 3) {
    const c = CHALLENGES[Math.floor(rnd() * CHALLENGES.length)]!;
    if (out.includes(c.id) || (c.weapon && weapon)) continue;
    if (c.weapon) weapon = true;
    out.push(c.id);
  }
  return out;
}

/** Today's challenges: kept if the save is from today, else a fresh three (yesterday's progress goes). */
export function dailyToday(d: Daily | null, day: string): Daily {
  if (d && d.day === day && d.ids.every((id) => challengeById(id))) return d;
  return { day, ids: dailyFor(day), prog: [0, 0, 0], done: [false, false, false] };
}

export interface ChallengeView {
  id: string;
  text: string;
  prog: number;
  target: number;
  xp: number;
  done: boolean;
  /** Finished by this match. */
  justDone: boolean;
}

export function viewDaily(d: Daily, justDone: boolean[] = [false, false, false]): ChallengeView[] {
  return d.ids.map((id, i) => {
    const c = challengeById(id)!;
    return { id, text: c.text, prog: Math.min(d.prog[i]!, c.target), target: c.target, xp: c.xp, done: d.done[i]!, justDone: justDone[i]! };
  });
}

export interface MasteryView {
  weapon: WeaponId;
  name: string;
  gained: number;
  before: RankInfo;
  after: RankInfo;
}

export interface MatchReport {
  lines: MatchLine[];
  total: number;
  gain: Gain;
  mastery: MasteryView[];
  daily: ChallengeView[];
}

/** One match played to its end: match XP, mastery points and rank-ups, challenge progress; all added to the save. */
export function applyMatch(p: Progress, t: MatchTally, day: string): { progress: Progress; report: MatchReport } {
  const base = matchXp(t);
  const lines: MatchLine[] = [...base.lines];
  const mastery: MasteryView[] = [];
  const pts = { ...p.mastery };
  for (const w of Object.keys(WEAPONS) as WeaponId[]) {
    const kills = Math.max(0, Math.floor(t.weaponKills[w] ?? 0));
    if (!kills) continue;
    const heads = Math.min(kills, Math.max(0, Math.floor(t.weaponHeads[w] ?? 0)));
    const gained = kills * MASTERY.kill + heads * MASTERY.head;
    const before = rankOf(pts[w] ?? 0);
    pts[w] = (pts[w] ?? 0) + gained;
    const after = rankOf(pts[w]!);
    mastery.push({ weapon: w, name: WEAPONS[w].name, gained, before, after });
    for (let r = before.rank + 1; r <= after.rank; r++) lines.push({ key: "mastery", label: `${WEAPONS[w].name} MASTERY ${RANK_NAMES[r]}`, count: 1, xp: r * MASTERY.rankXp });
  }
  const d0 = dailyToday(p.daily, day);
  const daily: Daily = { day: d0.day, ids: [...d0.ids], prog: [...d0.prog], done: [...d0.done] };
  const justDone = [false, false, false];
  daily.ids.forEach((id, i) => {
    if (daily.done[i]) return;
    const c = challengeById(id)!;
    daily.prog[i] = daily.prog[i]! + Math.max(0, Math.floor(c.stat(t) || 0));
    if (daily.prog[i]! >= c.target) {
      daily.done[i] = justDone[i] = true;
      lines.push({ key: "challenge", label: `CHALLENGE: ${c.text.toUpperCase()}`, count: 1, xp: c.xp });
    }
  });
  const total = lines.reduce((a, l) => a + l.xp, 0);
  const r = addXp({ ...p, mastery: pts, daily }, total, { won: t.result === "win" });
  return { progress: r.progress, report: { lines, total, gain: r.gain, mastery, daily: viewDaily(daily, justDone) } };
}
