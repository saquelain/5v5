import { describe, expect, it } from "vitest";
import { applyMatch, CHALLENGES, challengeById, dailyFor, dailyToday, localDay, MASTERY, rankOf, type MatchTally } from "../src/game/career";
import { freshProgress, loadProgress, PROGRESS_KEY, saveProgress, type SaveStore } from "../src/game/progress";

const tally = (o: Partial<MatchTally> = {}): MatchTally => ({
  kills: 0,
  pickups: 0,
  extractions: 0,
  stopped: 0,
  awards: 0,
  result: "loss",
  heads: 0,
  ghosts: 0,
  weaponKills: {},
  weaponHeads: {},
  ...o,
});

describe("weapon mastery (B13b)", () => {
  it("ranks I to V at 100, 300, 600, 1000, 1500 points; maxed at V", () => {
    expect(rankOf(0)).toEqual({ rank: 0, into: 0, need: 100 });
    expect(rankOf(99).rank).toBe(0);
    expect(rankOf(100)).toEqual({ rank: 1, into: 0, need: 200 });
    expect(rankOf(650)).toEqual({ rank: 3, into: 50, need: 400 });
    expect(rankOf(1500)).toEqual({ rank: 5, into: 0, need: 0 });
    expect(rankOf(99999).rank).toBe(5);
  });

  it("points come from that gun's kills, headshots worth more; a rank-up gives rank × 100 XP", () => {
    const r = applyMatch(freshProgress(), tally({ kills: 10, weaponKills: { carbine: 8, sidewinder: 2 }, weaponHeads: { carbine: 4 } }), "2026-12-23");
    expect(r.progress.mastery).toEqual({ carbine: 8 * MASTERY.kill + 4 * MASTERY.head, sidewinder: 20 });
    const carb = r.report.mastery.find((m) => m.weapon === "carbine")!;
    expect(carb.before.rank).toBe(0);
    expect(carb.after.rank).toBe(1);
    expect(r.report.lines.find((l) => l.key === "mastery")).toMatchObject({ label: "K-7 CARBINE MASTERY I", xp: 100 });
    expect(r.report.lines.filter((l) => l.key === "mastery")).toHaveLength(1); // the Sidewinder is still rank 0
  });

  it("one big match can climb several ranks, each paid once; more heads than kills don't count", () => {
    const p = { ...freshProgress(), mastery: { wasp: 280 } };
    const r = applyMatch(p, tally({ weaponKills: { wasp: 40 }, weaponHeads: { wasp: 99 } }), "2026-12-23");
    expect(r.progress.mastery.wasp).toBe(280 + 40 * 15);
    expect(r.report.lines.filter((l) => l.key === "mastery").map((l) => l.xp)).toEqual([200, 300]);
    const again = applyMatch(r.progress, tally({ weaponKills: { wasp: 1 } }), "2026-12-23");
    expect(again.report.lines.some((l) => l.key === "mastery")).toBe(false);
  });
});

describe("daily challenges (B13b)", () => {
  it("three a day, distinct, at most one weapon challenge, the same for the same date", () => {
    const days = Array.from({ length: 120 }, (_, i) => localDay(new Date(2026, 0, 1 + i)));
    const seen = new Set<string>();
    for (const d of days) {
      const ids = dailyFor(d);
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(3);
      expect(ids.filter((id) => challengeById(id)!.weapon).length).toBeLessThanOrEqual(1);
      expect(dailyFor(d)).toEqual(ids);
      ids.forEach((id) => seen.add(id));
    }
    expect(seen.size).toBe(CHALLENGES.length); // the draw reaches the whole pool
    expect(new Set(days.map((d) => dailyFor(d).join())).size).toBeGreaterThan(60); // and days differ
  });

  it("the local date, and a new day replaces yesterday's three", () => {
    expect(localDay(new Date(2026, 11, 3, 23, 59))).toBe("2026-12-03");
    const old = { day: "2026-12-22", ids: dailyFor("2026-12-22"), prog: [1, 1, 1], done: [true, false, false] };
    expect(dailyToday(old, "2026-12-22")).toBe(old);
    const fresh = dailyToday(old, "2026-12-23");
    expect(fresh).toEqual({ day: "2026-12-23", ids: dailyFor("2026-12-23"), prog: [0, 0, 0], done: [false, false, false] });
  });

  it("progress adds up across matches; each pays its XP once, on the match that finishes it", () => {
    const day = "2026-12-23";
    const p = { ...freshProgress(), daily: { day, ids: ["kills", "extract", "matches"], prog: [0, 0, 0], done: [false, false, false] } };
    const m1 = applyMatch(p, tally({ kills: 6, extractions: 2 }), day);
    expect(m1.report.daily.map((c) => [c.prog, c.done, c.justDone])).toEqual([
      [6, false, false],
      [2, true, true],
      [1, false, false],
    ]);
    expect(m1.report.lines.filter((l) => l.key === "challenge").map((l) => l.xp)).toEqual([250]);
    const m2 = applyMatch(m1.progress, tally({ kills: 7, extractions: 3 }), day);
    expect(m2.report.daily.map((c) => [c.prog, c.done, c.justDone])).toEqual([
      [10, true, true],
      [2, true, false],
      [2, false, false],
    ]);
    expect(m2.report.lines.filter((l) => l.key === "challenge").map((l) => l.label)).toEqual(["CHALLENGE: GET 10 KILLS"]);
    const total = m2.report.lines.reduce((a, l) => a + l.xp, 0);
    expect(m2.report.total).toBe(total);
    expect(m2.progress.xp).toBe(m1.progress.xp + total);
  });

  it("a weapon challenge counts only that weapon's kills", () => {
    const day = "2026-12-23";
    const p = { ...freshProgress(), daily: { day, ids: ["k_longline", "win", "ghosts"], prog: [0, 0, 0], done: [false, false, false] } };
    const r = applyMatch(p, tally({ kills: 9, weaponKills: { carbine: 6, longline: 3 }, result: "win", ghosts: 1 }), day);
    expect(r.report.daily.map((c) => c.prog)).toEqual([3, 1, 1]);
    expect(r.report.daily.map((c) => c.done)).toEqual([false, true, false]);
  });
});

describe("the save keeps the career (B13b)", () => {
  const mem = (): SaveStore & { m: Map<string, string> } => {
    const m = new Map<string, string>();
    return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
  };
  it("round-trips mastery and the day's challenges", () => {
    const s = mem();
    const r = applyMatch(freshProgress(), tally({ kills: 3, weaponKills: { breacher: 3 } }), "2026-12-23");
    saveProgress(s, r.progress);
    expect(loadProgress(s)).toEqual(r.progress);
  });
  it("junk in mastery or daily is dropped, the rest kept", () => {
    const s = mem();
    s.setItem(PROGRESS_KEY, JSON.stringify({ v: 1, xp: 700, mastery: { carbine: 120, wasp: -5, laser: 900, breacher: "x" }, daily: { day: "yesterday", ids: [1, 2, 3] } }));
    const p = loadProgress(s);
    expect(p.xp).toBe(700);
    expect(p.mastery).toEqual({ carbine: 120 });
    expect(p.daily).toBe(null);
    s.setItem(PROGRESS_KEY, JSON.stringify({ v: 1, daily: { day: "2026-12-23", ids: ["kills", "win", "heads"], prog: [3, -1, "y"], done: [true] } }));
    expect(loadProgress(s).daily).toEqual({ day: "2026-12-23", ids: ["kills", "win", "heads"], prog: [3, 0, 0], done: [true, false, false] });
  });
  it("a saved challenge that no longer exists gets a fresh three", () => {
    expect(dailyToday({ day: "2026-12-23", ids: ["gone", "win", "heads"], prog: [0, 0, 0], done: [false, false, false] }, "2026-12-23").ids).toEqual(dailyFor("2026-12-23"));
  });
});
