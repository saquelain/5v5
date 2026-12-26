import { describe, expect, it } from "vitest";
import {
  AWARDS,
  BLACKSITE,
  BTN_COMBAT,
  SCORE,
  World,
  matchAwards,
  playerScore,
  snapMatch,
  type PlayerInput,
  type ScoreRow,
  type SimEvent,
  type SimPlayer,
} from "../src/index.js";

const { FIRE } = BTN_COMBAT;
const PITCH_CHEST = Math.atan2(1.0 - 1.62, 5);

function row(id: number, o: Partial<ScoreRow> = {}): ScoreRow {
  return { id, squad: id % 2, kills: 0, deaths: 0, shots: 0, hits: 0, heads: 0, ...o };
}

function place(p: SimPlayer, x: number, z: number, yaw = 0): void {
  Object.assign(p.move, { x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw, onGround: true });
  p.gun.switchT = 0;
  p.protectT = 0;
}

function tick(world: World, p: SimPlayer | null, input: Partial<PlayerInput> = {}): SimEvent[] {
  if (p) world.queueInput(p.id, { moveX: 0, moveZ: 0, yaw: p.move.yaw, pitch: 0, buttons: 0, slot: 0, ...input, seq: p.lastSeq + 1 });
  world.step();
  return world.drainEvents();
}

/** Let the gun recover between taps. */
function rest(world: World, p: SimPlayer): void {
  for (let i = 0; i < 12; i++) tick(world, p, { pitch: PITCH_CHEST });
}

describe("match score (R1)", () => {
  it("only kills score: 100 each; deaths, shots, hits and headshots don't count", () => {
    expect(SCORE.kill).toBe(100);
    expect(playerScore(row(1, { kills: 4, deaths: 9, shots: 50, hits: 20, heads: 3 }))).toBe(400);
  });
});

describe("match awards (R1)", () => {
  const rows = [
    row(1, { kills: 9, shots: 60, hits: 24, heads: 2 }), // 40 %
    row(2, { kills: 4, shots: 20, hits: 12, heads: 4 }), // 60 %
    row(3, { kills: 11, shots: 80, hits: 20, heads: 1 }), // 25 %
  ];
  const by = (r: readonly ScoreRow[]): Record<string, { id: number; value: number }> => Object.fromEntries(matchAwards(r).map((x) => [x.key, x]));

  it("MVP (most kills), Sharpshooter (best accuracy) and Headhunter (most headshot kills)", () => {
    expect(matchAwards(rows).map((x) => x.key)).toEqual(["mvp", "sharpshooter", "headhunter"]);
    const a = by(rows);
    expect(a.mvp).toEqual({ key: "mvp", id: 3, value: 1100 });
    expect(a.sharpshooter!.id).toBe(2);
    expect(a.sharpshooter!.value).toBeCloseTo(0.6);
    expect(a.headhunter).toEqual({ key: "headhunter", id: 2, value: 4 });
  });

  it("nobody wins an award on zero; Sharpshooter needs 15 shots", () => {
    const a = by([row(1, { kills: 1, shots: AWARDS.minShots - 1, hits: AWARDS.minShots - 1 }), row(2, { shots: AWARDS.minShots, hits: 3 })]);
    expect(a.sharpshooter!.id).toBe(2); // 100 % on 14 shots doesn't count, 20 % on 15 does
    expect(a.headhunter!.id).toBe(-1);
    expect(by([row(1), row(2)]).mvp!.id).toBe(-1);
  });

  it("ties go to the higher score, then fewer deaths, then the lower id", () => {
    expect(by([row(5, { heads: 2 }), row(6, { heads: 2, kills: 1 })]).headhunter!.id).toBe(6); // more score
    expect(by([row(5, { kills: 2, deaths: 3 }), row(6, { kills: 2, deaths: 1 })]).mvp!.id).toBe(6); // fewer deaths
    expect(by([row(6, { kills: 2 }), row(5, { kills: 2 })]).mvp!.id).toBe(5); // lower id, whatever the order
  });
});

describe("award stats in the World (B6c)", () => {
  it("counts trigger pulls and the ones that damaged an enemy player", () => {
    const w = new World(BLACKSITE, { match: true });
    const a = w.addPlayer("a", 0);
    const b = w.addPlayer("b", 1);
    place(a, -18, -13);
    place(b, -18, -18);
    tick(w, a, { pitch: PITCH_CHEST, buttons: FIRE }); // hits b's chest
    rest(w, a);
    tick(w, a, { pitch: 1.2, buttons: FIRE }); // into the sky
    rest(w, a);
    b.protectT = 5;
    tick(w, a, { pitch: PITCH_CHEST, buttons: FIRE }); // spawn-protected: no damage, no hit
    rest(w, a);
    expect(w.match!.statsOf(a.id)).toMatchObject({ shots: 3, hits: 1 });
    expect(w.match!.statsOf(b.id)).toMatchObject({ shots: 0, hits: 0 });
    // the snapshot carries them
    expect(snapMatch(w.match!).stats!.find((x) => x.id === a.id)).toMatchObject({ shots: 3, hits: 1, heads: 0 });
    // after the match ends nothing more is counted
    w.match!.end(w);
    expect(w.match!.over).toBe(true);
    tick(w, a, { pitch: PITCH_CHEST, buttons: FIRE });
    expect(w.match!.statsOf(a.id).shots).toBe(3);
  });
});
