import { describe, expect, it } from "vitest";
import {
  BoxGrid,
  DEAD_CITY,
  MAPS,
  TICK_DT,
  TICK_RATE,
  World,
  buildNav,
  cleanMapId,
  findPath,
  nearestNode,
  newBrain,
  newMoveState,
  stepMovement,
  zoneAt,
  type SimPlayer,
} from "../src/index.js";

// B14a: DEAD CITY, the desert town. The same checks the Blacksite passes (spawns, nav, real walks, bot matches),
// plus its three levels (Cisterns, streets, roofs).
const s = (sec: number): number => Math.round(sec * TICK_RATE);
const grid = new BoxGrid(DEAD_CITY.boxes);
/** R1: landmarks on every level (where the old cores and terminals were): a bot must reach each from a spawn. */
const LANDMARKS = [
  { x: 0, y: 0, z: -24, name: "Covered Bazaar" },
  { x: 24, y: 0, z: 0, name: "Old Hotel" },
  { x: -9, y: 0, z: 25.5, name: "Bathhouse" },
  { x: 6, y: 0, z: -35, name: "North Alley" },
  { x: -6, y: -3.4, z: 2, name: "Cisterns" },
  { x: -22, y: 4, z: -6, name: "Water Works Roof" },
];
const PLACES = [...DEAD_CITY.spawns.flat(), ...LANDMARKS];
const near = (): number => 1.2;

function settle(x: number, y: number, z: number): ReturnType<typeof newMoveState> {
  const m = newMoveState(x, y + 0.5, z);
  for (let i = 0; i < 60; i++) stepMovement(m, { seq: i, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0 }, grid, TICK_DT);
  return m;
}

function place(p: SimPlayer, x: number, y: number, z: number, yaw = 0): void {
  Object.assign(p.move, { x, y, z, yaw, vx: 0, vy: 0, vz: 0, onGround: true, crouched: false });
  p.protectT = 0;
}

describe("DEAD CITY: the layout (B14a)", () => {
  it("is in the map list; unknown ids fall back to the Blacksite", () => {
    expect(MAPS.deadcity).toBe(DEAD_CITY);
    expect(cleanMapId("deadcity")).toBe("deadcity");
    expect(cleanMapId("dust")).toBe("blacksite");
  });

  it("2 teams of 4 spawn points; every spawn and landmark stands clear on a floor", () => {
    expect(DEAD_CITY.spawns).toHaveLength(2);
    for (const team of DEAD_CITY.spawns) expect(team).toHaveLength(4);
    for (const p of PLACES) {
      const m = settle(p.x, p.y, p.z);
      expect(m.onGround, `${p.name ?? `${p.x},${p.z}`} on a floor`).toBe(true);
      expect(Math.abs(m.y - p.y), `${p.name ?? `${p.x},${p.z}`} at its height`).toBeLessThan(0.05);
    }
  });

  it("names every place a player stands, on all three levels", () => {
    expect(zoneAt(DEAD_CITY, -6, -3.4 + 0.5, 2)).toBe("Cisterns");
    expect(zoneAt(DEAD_CITY, 0, 0.5, 6.5)).toBe("Clock Plaza");
    expect(zoneAt(DEAD_CITY, 14, 0.5, 0)).toBe("Market Ring");
    expect(zoneAt(DEAD_CITY, 0, 0.5, -24)).toBe("Covered Bazaar");
    expect(zoneAt(DEAD_CITY, 0, 4.5, -24)).toBe("Covered Bazaar Roof");
    expect(zoneAt(DEAD_CITY, -28, 0.5, -28)).toBe("Caravan Yard");
    expect(zoneAt(DEAD_CITY, 0, 0.5, -35)).toBe("North Alley");
    for (const p of PLACES) expect(zoneAt(DEAD_CITY, p.x, p.y + 0.5, p.z), `${p.name}`).not.toBe("");
  });
});

describe("DEAD CITY: navigation (B14a)", () => {
  const t0 = Date.now();
  const g = buildNav(DEAD_CITY, grid);
  const buildMs = Date.now() - t0;

  it("builds fast, and covers the Cisterns, the streets and the roofs", () => {
    expect(buildMs).toBeLessThan(2500);
    let low = 0;
    let roof = 0;
    for (const y of g.y) {
      if (y < -3) low++;
      if (y > 3.9) roof++;
    }
    expect(low).toBeGreaterThan(250);
    expect(roof).toBeGreaterThan(800); // all four roofs (reached by their stairs)
  });

  it("every roof has both its stairs on the graph: one outside from a courtyard, one inside up a hatch", () => {
    const rot = (k: number, x: number, z: number): [number, number] => {
      for (let i = 0; i < k; i++) [x, z] = [-z, x];
      return [x, z];
    };
    for (let k = 0; k < 4; k++) {
      for (const [name, x, z] of [["outside", 18.5, -19.5], ["inside", 7.5, -30.5]] as const) {
        const [rx, rz] = rot(k, x, z);
        let on = false;
        for (let i = 0; i < g.x.length && !on; i++) on = Math.hypot(g.x[i]! - rx, g.z[i]! - rz) < 0.8 && g.y[i]! > 1 && g.y[i]! < 3;
        expect(on, `quarter ${k}: the ${name} stair`).toBe(true);
      }
    }
  });

  it("links every spawn and landmark to every other", () => {
    for (const p of PLACES) {
      const n = nearestNode(g, p.x, p.y, p.z);
      expect(Math.hypot(g.x[n]! - p.x, g.z[n]! - p.z), `${p.name} near a node`).toBeLessThan(near());
      expect(Math.abs(g.y[n]! - p.y)).toBeLessThan(0.5);
    }
    for (const a of PLACES) for (const b of PLACES) expect(findPath(g, nearestNode(g, a.x, a.y, a.z), nearestNode(g, b.x, b.y, b.z)), `${a.name} → ${b.name}`).not.toBeNull();
  });

  it("every edge is a walk the movement code really makes (1 node in 7)", () => {
    let checked = 0;
    for (let i = 0; i < g.x.length; i += 7) {
      for (const j of g.edges[i]!) {
        const m = newMoveState(g.x[i]!, g.y[i]!, g.z[i]!);
        m.onGround = true;
        let ok = false;
        for (let t = 0; t < 30 && !ok; t++) {
          const yaw = Math.atan2(-(g.x[j]! - m.x), -(g.z[j]! - m.z));
          stepMovement(m, { seq: t, moveX: 0, moveZ: 1, yaw, pitch: 0, buttons: 0, slot: 0 }, grid, TICK_DT);
          ok = Math.hypot(g.x[j]! - m.x, g.z[j]! - m.z) < 0.25 && Math.abs(m.y - g.y[j]!) < 0.1 && m.onGround;
        }
        expect(ok, `edge ${g.x[i]},${g.y[i]},${g.z[i]} → ${g.x[j]},${g.y[j]},${g.z[j]}`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });

  it("a bot walks from its spawn to every landmark: down the stairwells and up to the roofs", () => {
    const world = new World(DEAD_CITY);
    const bot = world.addBot("Walker", 0);
    const b = world.brains.get(bot.id)!;
    const sp = DEAD_CITY.spawns[0]![0]!;
    for (const goal of LANDMARKS) {
      place(bot, sp.x, sp.y, sp.z, sp.yaw ?? 0);
      Object.assign(b, newBrain());
      b.alertAt = world.tick;
      [b.alertX, b.alertY, b.alertZ] = [goal.x, goal.y, goal.z];
      let best = Infinity;
      for (let i = 0; i < s(50) && best > near(); i++) {
        world.step();
        world.drainEvents();
        if (Math.abs(bot.move.y - goal.y) < 0.4) best = Math.min(best, Math.hypot(bot.move.x - goal.x, bot.move.z - goal.z));
      }
      expect(best, `reached ${goal.name}`).toBeLessThanOrEqual(near());
    }
  }, 60000);
});

describe("DEAD CITY: bots play it (B14a, R1)", () => {
  it("3v3 [BOT]s: every match is a real fight on both sides, and nobody leaves the town", () => {
    for (const target of [25, 50]) {
      const world = new World(DEAD_CITY, { match: true, target });
      for (let t = 0; t < 2; t++) for (let k = 0; k < 3; k++) world.addBot(`B${t}${k}`, t);
      while (!world.match!.over) {
        world.step();
        world.drainEvents();
        if (world.tick % 30 === 0) {
          for (const p of world.players.values()) {
            expect(Math.abs(p.move.x)).toBeLessThan(38);
            expect(Math.abs(p.move.z)).toBeLessThan(38);
            expect(p.move.y).toBeGreaterThan(-3.6);
          }
        }
      }
      const [a, b] = world.match!.scores as [number, number];
      expect(Math.max(a, b), `target ${target}`).toBe(target);
      expect(Math.min(a, b), `target ${target}`).toBeGreaterThanOrEqual(target / 5);
    }
  }, 120000);
});
