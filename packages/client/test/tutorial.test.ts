import { describe, expect, it } from "vitest";
import { BLACKSITE, World } from "@echo/shared";
import { STEPS, TUTORIAL, Tutorial, ZERO_FACTS, tutorialSeen, markTutorialSeen, tutorialUrl, type TutFacts } from "../src/game/tutorial";

const f = (o: Partial<TutFacts>): TutFacts => ({ ...ZERO_FACTS, ...o });

describe("training (B9b)", () => {
  it("runs the three steps in order, each finished by doing it, with a tick in between", () => {
    const t = new Tutorial();
    let now = 0;
    let facts = f({});
    const run = (o: Partial<TutFacts>): void => {
      facts = { ...facts, ...o };
      t.update(facts, (now += 16));
    };
    run({});
    expect(t.step!.id).toBe("move");
    run({ walked: 20 }); // walked, but no sprint yet
    expect(t.doneAt).toBe(-1);
    run({ walked: 24, sprinted: 4 });
    expect(t.doneAt).toBeGreaterThan(0);
    run({});
    expect(t.step!.id).toBe("move"); // the tick shows first
    now += TUTORIAL.tickMs;
    run({});
    expect(t.step!.id).toBe("shoot");
    for (const [id, o] of [
      ["shoot", { dummyHits: 1 }],
      ["quiet", { quiet: 4 }],
    ] as const) {
      expect(t.step!.id).toBe(id);
      run(o);
      now += TUTORIAL.tickMs;
      run({});
    }
    expect(t.finished).toBe(true);
    expect(t.finishedAt).toBeGreaterThan(t.startedAt);
  });

  it("doing a step before it's asked doesn't finish it later", () => {
    const t = new Tutorial();
    t.update(f({}), 0);
    t.update(f({ quiet: 9, dummyHits: 3 }), 1); // during the move step: walked quietly, and shot
    t.skip(1); // move
    t.update(f({ quiet: 9, dummyHits: 3 }), 2);
    expect(t.step!.id).toBe("shoot");
    expect(t.doneAt).toBe(-1); // the 3 earlier hits don't count
    t.update(f({ quiet: 9, dummyHits: 4 }), 3);
    expect(t.doneAt).toBe(3);
  });

  it("skipping counts as passed and can finish the training", () => {
    const t = new Tutorial();
    t.update(f({}), 0);
    for (let i = 0; i < STEPS.length; i++) t.skip(i + 1);
    expect(t.finished).toBe(true);
    expect(t.skipped.size).toBe(STEPS.length);
    t.skip(99); // nothing past the end
    expect(t.index).toBe(STEPS.length);
  });

  it("the training world is the range: dummies, no match, no bots", () => {
    const w = new World(BLACKSITE, { practice: true });
    expect(w.match).toBeNull();
    expect(w.dummies.length).toBeGreaterThan(0);
    expect([...w.players.values()].some((p) => p.isBot)).toBe(false);
  });

  it("remembers it was seen; the training address drops online and match settings", () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(tutorialSeen(store)).toBe(false);
    markTutorialSeen(store);
    expect(tutorialSeen(store)).toBe(true);
    expect(tutorialSeen({ getItem: () => { throw new Error("blocked"); } })).toBe(false);
    const on = new URL(tutorialUrl("https://x.io/5v5/?online&room=ABCD&quality=low&bots=hard", true));
    expect([...on.searchParams.keys()].sort()).toEqual(["mode", "quality"]);
    expect(on.searchParams.get("mode")).toBe("tutorial");
    expect(new URL(tutorialUrl(on.href, false)).search).toBe("?quality=low");
  });
});
