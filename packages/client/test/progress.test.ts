import { describe, expect, it } from "vitest";
import {
  addXp,
  freshProgress,
  isUnlocked,
  levelOf,
  loadProgress,
  matchXp,
  PROGRESS_KEY,
  saveProgress,
  saveStore,
  unlocksBetween,
  XP,
  xpToNext,
  type SaveStore,
} from "../src/game/progress";

class Mem implements SaveStore {
  m = new Map<string, string>();
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, v);
  }
}

const base = { kills: 0, pickups: 0, extractions: 0, stopped: 0, awards: 0, result: "loss" as const };

describe("levels (B13a)", () => {
  it("the curve: 500 to level 2, then 250 more each level", () => {
    expect(levelOf(0)).toEqual({ level: 1, into: 0, need: 500 });
    expect(levelOf(499).level).toBe(1);
    expect(levelOf(500)).toEqual({ level: 2, into: 0, need: 750 });
    expect(levelOf(500 + 750 + 1000).level).toBe(4);
    const toSix = [1, 2, 3, 4, 5].reduce((a, l) => a + xpToNext(l), 0);
    expect(toSix).toBe(5000);
    expect(levelOf(toSix - 1).level).toBe(5);
    expect(levelOf(toSix).level).toBe(6);
    expect(levelOf(-50).level).toBe(1);
  });

  it("characters unlock at 2, 4 and 6; the standard kit is always open", () => {
    expect(isUnlocked(1, "operative")).toBe(true);
    expect(isUnlocked(1, "ghost")).toBe(false);
    expect(isUnlocked(2, "ghost")).toBe(true);
    expect(isUnlocked(3, "spectre")).toBe(false);
    expect(isUnlocked(4, "spectre")).toBe(true);
    expect(isUnlocked(5, "wraith")).toBe(false);
    expect(isUnlocked(6, "wraith")).toBe(true);
    expect(unlocksBetween(1, 6)).toEqual(["ghost", "spectre", "wraith"]);
    expect(unlocksBetween(2, 3)).toEqual([]);
  });
});

describe("match XP (B13a)", () => {
  it("objectives weigh most: one extraction beats five kills", () => {
    const ext = matchXp({ ...base, extractions: 1 }).total;
    const kills = matchXp({ ...base, kills: 5 }).total;
    expect(ext).toBeGreaterThan(kills);
    expect(XP.stopped).toBeGreaterThan(XP.kill);
  });

  it("lines add up, leave out what gave nothing, and ignore junk", () => {
    const r = matchXp({ kills: 4, pickups: 2, extractions: 1, stopped: 1, awards: 1, result: "win" });
    expect(r.lines.map((l) => l.key)).toEqual(["match", "win", "extraction", "pickup", "stopped", "award", "kill"]);
    expect(r.total).toBe(100 + 150 + 150 + 80 + 60 + 50 + 100);
    expect(matchXp(base).lines.map((l) => l.key)).toEqual(["match"]);
    expect(matchXp({ ...base, result: "draw" }).total).toBe(150);
    expect(matchXp({ ...base, kills: -3, pickups: NaN }).total).toBe(100);
  });

  it("a typical match is 400 to 700: level 2 in one or two, level 6 in about nine", () => {
    const typical = matchXp({ kills: 4, pickups: 1, extractions: 1, stopped: 0, awards: 0, result: "win" }).total;
    expect(typical).toBeGreaterThanOrEqual(400);
    expect(typical).toBeLessThanOrEqual(700);
    expect(Math.ceil(5000 / typical)).toBeGreaterThanOrEqual(7);
    expect(Math.ceil(5000 / typical)).toBeLessThanOrEqual(12);
  });
});

describe("the save (B13a)", () => {
  it("round-trips and counts matches and wins", () => {
    const s = new Mem();
    let p = loadProgress(s);
    expect(p).toEqual(freshProgress());
    const r = addXp(p, 620, { won: true });
    p = r.progress;
    saveProgress(s, p);
    expect(loadProgress(s)).toEqual({ v: 1, xp: 620, matches: 1, wins: 1, trained: false, mastery: {}, daily: null });
    expect(r.gain).toMatchObject({ gained: 620, before: { level: 1 }, after: { level: 2 }, unlocked: ["ghost"] });
  });

  it("one big gain can cross several levels and open several characters", () => {
    const r = addXp({ ...freshProgress(), xp: 400 }, 4700);
    expect(r.gain.after.level).toBe(6);
    expect(r.gain.unlocked).toEqual(["ghost", "spectre", "wraith"]);
    expect(r.progress.matches).toBe(0); // the training bonus is not a match
  });

  it("junk in storage gives a fresh profile, never an error", () => {
    for (const junk of ["{", "null", "42", '{"v":2,"xp":9000}', '{"v":1,"xp":"lots","matches":-4,"trained":"yes"}']) {
      const s = new Mem();
      s.setItem(PROGRESS_KEY, junk);
      const p = loadProgress(s);
      expect(p.xp).toBe(0);
      expect(p.matches).toBe(0);
      expect(p.trained).toBe(false);
    }
    expect(loadProgress(null)).toEqual(freshProgress());
    const throwing: SaveStore = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadProgress(throwing)).toEqual(freshProgress());
    expect(() => saveProgress(throwing, freshProgress())).not.toThrow();
  });

  it("the CrazyGames SDK data module is used when it's on the page, else localStorage", () => {
    const sdk = new Mem();
    const local = new Mem() as unknown as Storage;
    expect(saveStore({ CrazyGames: { SDK: { data: sdk } }, localStorage: local })).toBe(sdk);
    expect(saveStore({ CrazyGames: { SDK: {} }, localStorage: local })).toBe(local);
    expect(saveStore({})).toBe(null);
  });
});
