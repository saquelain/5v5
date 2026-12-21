import { describe, expect, it } from "vitest";
import {
  AWARDS,
  BLACKSITE,
  BTN_ABILITY,
  BTN_COMBAT,
  SCORE,
  TICK_RATE,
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
const s = (n: number): number => Math.round(n * TICK_RATE);
const PITCH_CHEST = Math.atan2(1.0 - 1.62, 5);

function row(id: number, o: Partial<ScoreRow> = {}): ScoreRow {
  return { id, squad: id % 4, kills: 0, deaths: 0, pickups: 0, extractions: 0, stopped: 0, shots: 0, hits: 0, ghosts: 0, ...o };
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

describe("match score (B6c)", () => {
  it("weighs objectives above kills: an extraction is worth 3 kills, a stopped carrier is a bonus on the kill", () => {
    expect(SCORE.extraction).toBe(3 * SCORE.kill);
    const r = row(1, { kills: 4, pickups: 2, extractions: 1, stopped: 1, ghosts: 3, deaths: 9, shots: 50, hits: 20 });
    expect(playerScore(r)).toBe(4 * 100 + 2 * 100 + 300 + 100 + 3 * 50); // deaths, shots and hits don't count
  });
});

describe("match awards (B6c)", () => {
  const rows = [
    row(1, { kills: 9, shots: 60, hits: 24 }), // 900 pts, 40 %
    row(2, { pickups: 4, extractions: 1, shots: 20, hits: 12 }), // 700 pts, 60 %
    row(3, { extractions: 3, stopped: 1, kills: 1 }), // 1100 pts
    row(4, { ghosts: 5, stopped: 2, kills: 2 }), // 650 pts
  ];
  const by = (r: readonly ScoreRow[]): Record<string, { id: number; value: number }> => Object.fromEntries(matchAwards(r).map((x) => [x.key, x]));

  it("each award goes to the best player on its own number, in GDD order", () => {
    expect(matchAwards(rows).map((x) => x.key)).toEqual(["mvp", "sharpshooter", "ghost", "courier", "closer", "spoilsport"]);
    const a = by(rows);
    expect(a.mvp).toEqual({ key: "mvp", id: 3, value: 1100 });
    expect(a.sharpshooter!.id).toBe(2);
    expect(a.sharpshooter!.value).toBeCloseTo(0.6);
    expect(a.ghost!.id).toBe(4);
    expect(a.courier!.id).toBe(2);
    expect(a.closer!.id).toBe(3);
    expect(a.spoilsport!.id).toBe(4);
  });

  it("nobody wins an award on zero; Sharpshooter needs 15 shots", () => {
    const a = by([row(1, { kills: 1, shots: AWARDS.minShots - 1, hits: AWARDS.minShots - 1 }), row(2, { shots: AWARDS.minShots, hits: 3 })]);
    expect(a.sharpshooter!.id).toBe(2); // 100 % on 14 shots doesn't count, 20 % on 15 does
    for (const k of ["ghost", "courier", "closer", "spoilsport"]) expect(a[k]!.id).toBe(-1);
    expect(by([row(1), row(2)]).mvp!.id).toBe(-1);
  });

  it("ties go to the higher score, then fewer deaths, then the lower id", () => {
    expect(by([row(5, { pickups: 2 }), row(6, { pickups: 2, kills: 1 })]).courier!.id).toBe(6); // more score
    expect(by([row(5, { pickups: 2, deaths: 3 }), row(6, { pickups: 2, deaths: 1 })]).courier!.id).toBe(6); // fewer deaths
    expect(by([row(6, { pickups: 2 }), row(5, { pickups: 2 })]).courier!.id).toBe(5); // lower id, whatever the order
  });
});

describe("award stats in the World (B6c)", () => {
  it("counts trigger pulls and the ones that damaged an enemy player", () => {
    const w = new World(BLACKSITE, { match: true, seed: 1 });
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
    expect(snapMatch(w.match!).stats!.find((x) => x.id === a.id)).toMatchObject({ shots: 3, hits: 1, ghosts: 0 });
    // after the match ends nothing more is counted
    w.match!.timeLeft = 0.01;
    tick(w, null);
    expect(w.match!.over).toBe(true);
    tick(w, a, { pitch: PITCH_CHEST, buttons: FIRE });
    expect(w.match!.statsOf(a.id).shots).toBe(3);
  });

  /** a stands at (-18,-18) for 6 s, leaves, and throws a phantom that stands there. */
  function withPhantom(): { w: World; a: SimPlayer } {
    const w = new World(BLACKSITE, { match: true, seed: 1 });
    const a = w.addPlayer("a", 0);
    place(a, -18, -18);
    for (let i = 0; i < s(6); i++) tick(w, a);
    place(a, -30, -30);
    tick(w, a, { buttons: BTN_ABILITY.PHANTOM });
    tick(w, null);
    expect(w.phantoms).toHaveLength(1);
    return { w, a };
  }

  it("Ghost Story: an enemy who shoots your phantom counts once per phantom; a teammate never does", () => {
    const { w, a } = withPhantom();
    const b = w.addPlayer("b", 1);
    const c = w.addPlayer("c", 0);
    place(b, -18, -13);
    place(c, -30, -5);
    tick(w, b, { pitch: PITCH_CHEST, buttons: FIRE });
    rest(w, b);
    tick(w, b, { pitch: PITCH_CHEST, buttons: FIRE }); // the same enemy, the same phantom: still 1
    expect(w.match!.statsOf(a.id).ghosts).toBe(1);
    // a teammate's bullet ripples it too (same spot as b, b moved away), but a teammate isn't fooled
    place(b, -30, -8);
    place(c, -18, -13);
    const ev = tick(w, c, { pitch: PITCH_CHEST, buttons: FIRE });
    expect(ev.some((e) => e.e === "ripple" && e.shooter === c.id)).toBe(true);
    expect(w.match!.statsOf(a.id).ghosts).toBe(1);
    expect(w.match!.statsOf(b.id).hits).toBe(0); // a phantom is never a hit
  });

  it("Ghost Story: a bot that locks onto your phantom counts", () => {
    const { w, a } = withPhantom();
    const bot = w.addBot("bot", 1, "normal", "aggressive");
    place(bot, -18, -13); // 5 m away in the open yard, facing the phantom (-z)
    for (let i = 0; i < 6; i++) {
      place(bot, -18, -13);
      w.brains.get(bot.id)!.yaw = 0; // the brain's own view direction
      tick(w, null);
    }
    expect(w.brains.get(bot.id)!.target).toBe(w.phantoms[0]!.id);
    expect(w.match!.statsOf(a.id).ghosts).toBe(1);
  });
});
