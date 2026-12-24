import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BoxGrid,
  CONSOLE,
  DEAD_CITY,
  MATCH,
  TICK_DT,
  World,
  buildNav,
  consoleBoxes,
  newMoveState,
  stepMovement,
  type GameMap,
} from "../src/index.js";
import { rayAABB } from "../src/math/ray.js";

// B16d: each extraction terminal is a solid console (the user's call, 2026-12-24).

const MAPS_: GameMap[] = [BLACKSITE, DEAD_CITY];

describe("terminal consoles (B16d)", () => {
  it("one console per terminal, in order, the console's size, standing on the terminal's floor inside its ring", () => {
    for (const map of MAPS_) {
      const cons = consoleBoxes(map.boxes);
      expect(cons, map.name).toHaveLength(map.terminals.length);
      cons.forEach((b, i) => {
        const t = map.terminals[i]!;
        const w = b.maxX - b.minX;
        const d = b.maxZ - b.minZ;
        expect([Math.max(w, d), Math.min(w, d)].map((v) => +v.toFixed(3))).toEqual([CONSOLE.w, CONSOLE.d]);
        expect(b.minY).toBe(t.y);
        expect(b.maxY - b.minY).toBeCloseTo(CONSOLE.h, 6);
        // its centre inside the ring, and its yaw says which way the screen faces: along the short side
        const cx = (b.minX + b.maxX) / 2;
        const cz = (b.minZ + b.maxZ) / 2;
        expect(Math.hypot(cx - t.x, cz - t.z), t.name).toBeLessThan(MATCH.terminalRadius);
        const fx = -Math.sin(t.yaw!);
        const fz = -Math.cos(t.yaw!);
        expect(Math.abs(fz) > 0.5 ? w > d : d > w, `${t.name} faces across its width`).toBe(true);
      });
    }
  });

  it("a console near a wall backs onto it (Reactor Floor, East Tunnel, Old Hotel); its screen faces the open side", () => {
    for (const name of ["Reactor Floor", "East Tunnel", "Old Hotel"]) {
      const map = MAPS_.find((m) => m.terminals.some((t) => t.name === name))!;
      const i = map.terminals.findIndex((t) => t.name === name);
      const t = map.terminals[i]!;
      const b = consoleBoxes(map.boxes)[i]!;
      const fx = -Math.sin(t.yaw!);
      const fz = -Math.cos(t.yaw!);
      // from the console's back face, a short ray backwards hits a wall within 0.15 m
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      const bx = fx !== 0 ? (fx > 0 ? b.minX : b.maxX) - Math.sign(fx) * 0.01 : cx;
      const bz = Math.abs(fz) > 0.5 ? (fz > 0 ? b.minZ : b.maxZ) - Math.sign(fz) * 0.01 : cz;
      let hit = Infinity;
      for (const w of map.boxes) {
        if (w === b) continue;
        const h = rayAABB(bx, t.y + 0.5, bz, -Math.round(fx), 0, -Math.round(fz), w, 1);
        if (h) hit = Math.min(hit, h.t);
      }
      expect(hit, name).toBeLessThan(0.15);
    }
  });

  it("there is floor to stand on in every ring: nav nodes within a carrier's reach, on the terminal's floor", () => {
    for (const map of MAPS_) {
      const grid = new BoxGrid(map.boxes);
      const g = buildNav(map, grid);
      for (const t of map.terminals) {
        let n = 0;
        for (let i = 0; i < g.x.length; i++) if (Math.abs(g.y[i]! - t.y) < 0.3 && Math.hypot(g.x[i]! - t.x, g.z[i]! - t.z) <= MATCH.terminalRadius - 0.8) n++;
        expect(n, `${map.name} ${t.name}`).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it("is solid: walking into it stops at its face, and a bullet's ray meets it before the far side", () => {
    const map = BLACKSITE;
    const grid = new BoxGrid(map.boxes);
    const i = map.terminals.findIndex((t) => t.name === "Reactor Floor");
    const b = consoleBoxes(map.boxes)[i]!;
    // Reactor Floor faces +X: walk west into its screen from 2 m out
    const cz = (b.minZ + b.maxZ) / 2;
    const m = newMoveState(b.maxX + 2, 0, cz);
    m.onGround = true;
    for (let k = 0; k < 90; k++) stepMovement(m, { seq: k, moveX: 0, moveZ: 1, yaw: Math.PI / 2, pitch: 0, buttons: 0, slot: 0 }, grid, TICK_DT);
    expect(m.x).toBeGreaterThan(b.maxX); // stopped outside (yaw π/2 walks -X)
    expect(m.x - b.maxX).toBeLessThan(0.5);
    // a shot at chest height from the open side hits the console, not the wall behind it
    const world = new World(map);
    let nearest = Infinity;
    let hitBox = null as unknown;
    for (const s of world.solids) {
      const h = rayAABB(b.maxX + 3, 0.6, cz, -1, 0, 0, s, 10);
      if (h && h.t < nearest) [nearest, hitBox] = [h.t, s];
    }
    expect(hitBox).toBe(b);
  });
});
