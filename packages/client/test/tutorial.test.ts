import { describe, expect, it } from "vitest";
import { BLACKSITE, World, findPath, nearestNode } from "@echo/shared";
import { STEPS, TUTORIAL, Tutorial, ZERO_FACTS, tutorialSeen, markTutorialSeen, tutorialUrl, type TutFacts } from "../src/game/tutorial";

const f = (o: Partial<TutFacts>): TutFacts => ({ ...ZERO_FACTS, ...o });

describe("training (B9b)", () => {
  it("runs the six steps in order, each finished by doing it, with a tick in between", () => {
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
      ["echo", { ownEchoes: 1 }],
      ["phantom", { phantoms: 1 }],
      ["scan", { scans: 1 }],
    ] as const) {
      expect(t.step!.id).toBe(id);
      run(o);
      now += TUTORIAL.tickMs;
      run({});
    }
    expect(t.step!.id).toBe("core");
    run({ carrying: true });
    expect(t.part).toContain("terminal");
    run({ carrying: false, extractions: 1 });
    now += TUTORIAL.tickMs;
    run({});
    expect(t.finished).toBe(true);
    expect(t.finishedAt).toBeGreaterThan(t.startedAt);
  });

  it("doing a step before it's asked doesn't finish it later", () => {
    const t = new Tutorial();
    t.update(f({}), 0);
    t.update(f({ phantoms: 1, scans: 1, dummyHits: 3 }), 1); // during the move step: pressed Q and F, and shot
    t.skip(1); // move
    t.update(f({ phantoms: 1, scans: 1, dummyHits: 3 }), 2);
    expect(t.step!.id).toBe("shoot");
    expect(t.doneAt).toBe(-1); // the 3 earlier hits don't count
    t.update(f({ phantoms: 1, scans: 1, dummyHits: 4 }), 3);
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

  it("the training seed's route spawn → core → terminal is short on the nav graph", () => {
    const w = new World(BLACKSITE, { match: true, practice: true, seed: TUTORIAL.seed, noEvent: true });
    const g = w.nav;
    const sp = BLACKSITE.spawns[0]![0]!;
    const len = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => {
      const p = findPath(g, nearestNode(g, a.x, a.y, a.z), nearestNode(g, b.x, b.y, b.z))!;
      let d = 0;
      for (let i = 1; i < p.length; i++) d += Math.hypot(g.x[p[i]!]! - g.x[p[i - 1]!]!, g.z[p[i]!]! - g.z[p[i - 1]!]!);
      return d;
    };
    const t = BLACKSITE.terminals[w.match!.terminal]!;
    expect(Math.min(...w.match!.cores.map((c) => len(sp, c) + len(c, t)))).toBeLessThan(55);
    expect(w.match!.event.phase).toBe("done"); // no map event in training
    expect(w.dummies.length).toBeGreaterThan(0);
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
