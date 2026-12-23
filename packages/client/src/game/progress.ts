// B13a: account progression. Pure (no DOM): XP from a match, levels, character unlocks, and a save that survives junk.
// XP: objectives weigh most (GDD §11). Levels unlock the characters: GHOST at 2, SPECTRE at 4, WRAITH at 6 (the user's
// pick, 2026-12-23). Saved through `saveStore()`: the CrazyGames SDK data module when it's there (Phase 5 loads it),
// else localStorage. Nothing here changes how a character plays: a locked one is only not pickable yet.
import { CHARACTER_IDS, WEAPONS, type CharacterId, type WeaponId } from "@echo/shared";

export const XP = {
  /** For playing a match to its end. */
  match: 100,
  win: 150,
  draw: 50,
  extraction: 150,
  pickup: 40,
  stopped: 60,
  kill: 25,
  award: 50,
  /** Once, for finishing the training run. */
  training: 250,
} as const;

/** The level each character unlocks at (OPERATIVE is the standard kit, open from the start). */
export const UNLOCK_LEVEL: Record<CharacterId, number> = { operative: 1, ghost: 2, spectre: 4, wraith: 6 };

/** XP from `level` to the next one: 500, 750, 1000, … (a match is about 400–700, so level 6 is about 9 matches). */
export function xpToNext(level: number): number {
  return 500 + 250 * (level - 1);
}

export interface LevelInfo {
  level: number;
  /** XP into this level, and what the next one needs. */
  into: number;
  need: number;
}

export function levelOf(xp: number): LevelInfo {
  let level = 1;
  let left = Math.max(0, Math.floor(xp));
  while (left >= xpToNext(level) && level < 999) left -= xpToNext(level++);
  return { level, into: left, need: xpToNext(level) };
}

export function isUnlocked(level: number, c: CharacterId): boolean {
  return level >= UNLOCK_LEVEL[c];
}

/** Characters that open between two levels (after > before), in unlock order. */
export function unlocksBetween(before: number, after: number): CharacterId[] {
  return CHARACTER_IDS.filter((c) => UNLOCK_LEVEL[c] > before && UNLOCK_LEVEL[c] <= after);
}

export interface MatchLine {
  key: "match" | "win" | "draw" | "extraction" | "pickup" | "stopped" | "kill" | "award" | "training" | "mastery" | "challenge";
  label: string;
  count: number;
  xp: number;
}

export interface MatchStats {
  kills: number;
  pickups: number;
  extractions: number;
  stopped: number;
  /** Award cards you won. */
  awards: number;
  result: "win" | "draw" | "loss";
}

/** The XP lines of one match, objectives first; lines that gave nothing are left out. */
export function matchXp(s: MatchStats): { lines: MatchLine[]; total: number } {
  const n = (v: number): number => Math.max(0, Math.floor(v || 0));
  const raw: [keyof typeof XP, string, number][] = [
    ["match", "MATCH PLAYED", 1],
    ["win", "SQUAD WIN", s.result === "win" ? 1 : 0],
    ["draw", "DRAW", s.result === "draw" ? 1 : 0],
    ["extraction", "CORES EXTRACTED", n(s.extractions)],
    ["pickup", "CORES PICKED UP", n(s.pickups)],
    ["stopped", "CARRIERS STOPPED", n(s.stopped)],
    ["award", "AWARDS", n(s.awards)],
    ["kill", "KILLS", n(s.kills)],
  ];
  const lines = raw.filter(([, , c]) => c > 0).map(([key, label, count]) => ({ key, label, count, xp: count * XP[key] }));
  return { lines, total: lines.reduce((a, l) => a + l.xp, 0) };
}

export interface Progress {
  v: 1;
  xp: number;
  matches: number;
  wins: number;
  /** The one-time training XP was given. */
  trained: boolean;
  /** B13b: mastery points per weapon (game/career.ts). */
  mastery: Partial<Record<WeaponId, number>>;
  /** B13b: today's three challenges and how far along each is (game/career.ts); null before the first. */
  daily: Daily | null;
}

/** B13b: the day's challenges. `day` is the local date (YYYY-MM-DD); `ids` index CHALLENGES. */
export interface Daily {
  day: string;
  ids: string[];
  prog: number[];
  done: boolean[];
}

export const PROGRESS_KEY = "echo.progress";

export function freshProgress(): Progress {
  return { v: 1, xp: 0, matches: 0, wins: 0, trained: false, mastery: {}, daily: null };
}

/** The save as stored; junk, a wrong version or a blocked store gives a fresh profile rather than an error. */
export function loadProgress(store: SaveStore | null): Progress {
  try {
    const o = JSON.parse(store?.getItem(PROGRESS_KEY) ?? "null") as Partial<Progress> | null;
    if (!o || typeof o !== "object" || o.v !== 1) return freshProgress();
    const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    const mastery: Partial<Record<WeaponId, number>> = {};
    if (o.mastery && typeof o.mastery === "object") for (const w of Object.keys(WEAPONS) as WeaponId[]) if (num(o.mastery[w])) mastery[w] = num(o.mastery[w]);
    return { v: 1, xp: num(o.xp), matches: num(o.matches), wins: num(o.wins), trained: o.trained === true, mastery, daily: cleanDaily(o.daily) };
  } catch {
    return freshProgress();
  }
}

function cleanDaily(d: unknown): Daily | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Partial<Daily>;
  if (typeof o.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.day) || !Array.isArray(o.ids) || o.ids.length !== 3) return null;
  if (!o.ids.every((i) => typeof i === "string")) return null;
  const arr = <T>(a: unknown, f: (v: unknown) => T): T[] => [0, 1, 2].map((i) => f(Array.isArray(a) ? a[i] : undefined));
  return {
    day: o.day,
    ids: [...o.ids],
    prog: arr(o.prog, (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)),
    done: arr(o.done, (v) => v === true),
  };
}

export function saveProgress(store: SaveStore | null, p: Progress): void {
  try {
    store?.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {
    // a full or blocked store: the progress still counts for this visit
  }
}

export interface Gain {
  gained: number;
  before: LevelInfo;
  after: LevelInfo;
  unlocked: CharacterId[];
}

/** Adds XP (a match or the training bonus) and says what it opened. Returns the new save, unchanged input. */
export function addXp(p: Progress, xp: number, match?: { won: boolean }): { progress: Progress; gain: Gain } {
  const before = levelOf(p.xp);
  const gained = Math.max(0, Math.floor(xp));
  const progress: Progress = { ...p, xp: p.xp + gained, matches: p.matches + (match ? 1 : 0), wins: p.wins + (match?.won ? 1 : 0) };
  const after = levelOf(progress.xp);
  return { progress, gain: { gained, before, after, unlocked: unlocksBetween(before.level, after.level) } };
}

/** What a save needs: the localStorage API (the CrazyGames SDK data module has the same one). */
export interface SaveStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Where progress is saved: the CrazyGames SDK data module when the SDK is on the page (it syncs across devices for
 * signed-in players and keeps guests in localStorage itself), else this browser's localStorage, else nothing.
 */
export function saveStore(w: { CrazyGames?: { SDK?: { data?: SaveStore } }; localStorage?: Storage }): SaveStore | null {
  const sdk = w.CrazyGames?.SDK?.data;
  if (sdk && typeof sdk.getItem === "function" && typeof sdk.setItem === "function") return sdk;
  try {
    return w.localStorage ?? null;
  } catch {
    return null;
  }
}
