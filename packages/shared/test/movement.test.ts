import { describe, expect, it } from "vitest";
import {
  BLACKSITE,
  BTN,
  BoxGrid,
  PLAYER,
  TICK_DT,
  World,
  aabb,
  newMoveState,
  stepMovement,
  zoneAt,
  type MapBox,
  type MoveState,
  type PlayerInput,
} from "../src/index.js";

const grid = new BoxGrid(BLACKSITE.boxes);

function input(seq: number, yaw: number, moveZ = 1, buttons = 0, moveX = 0): PlayerInput {
  return { seq, moveX, moveZ, yaw, pitch: 0, buttons, slot: 0 };
}

function yawTo(s: MoveState, x: number, z: number): number {
  return Math.atan2(-(x - s.x), -(z - s.z));
}

/** Walk straight to (x,z) with the real movement code. Fails if it doesn't arrive (a blocked route). */
function walkTo(s: MoveState, g: BoxGrid, x: number, z: number, buttons = 0, maxTicks = 600): number {
  let seq = 0;
  for (let t = 0; t < maxTicks; t++) {
    if (Math.hypot(x - s.x, z - s.z) < 0.3) return t;
    stepMovement(s, input(++seq, yawTo(s, x, z), 1, buttons), g, TICK_DT);
  }
  throw new Error(`blocked: stuck at (${s.x.toFixed(2)}, ${s.y.toFixed(2)}, ${s.z.toFixed(2)}) heading to (${x}, ${z})`);
}

function settle(s: MoveState, g: BoxGrid, ticks = 30): void {
  for (let i = 0; i < ticks; i++) stepMovement(s, input(i + 1, s.yaw, 0), g, TICK_DT);
}

describe("bot patrol routes (B3 placeholder bots)", () => {
  it("every patrol route is walkable both ways with straight segments", () => {
    for (const route of BLACKSITE.patrols) {
      const s = newMoveState(route[0]!.x, 0, route[0]!.z);
      settle(s, grid);
      for (const w of [...route.slice(1), ...[...route].reverse().slice(1)]) walkTo(s, grid, w.x, w.z);
    }
  });
});

describe("movement basics", () => {
  it("every spawn is clear and lands on the floor", () => {
    for (const squad of BLACKSITE.spawns) {
      for (const sp of squad) {
        const s = newMoveState(sp.x, sp.y + 0.5, sp.z);
        settle(s, grid);
        expect(s.onGround).toBe(true);
        expect(s.y).toBeCloseTo(0, 5);
      }
    }
  });

  it("reaches run speed and sprint speed on open ground", () => {
    const s = newMoveState(-25, 0, -25);
    settle(s, grid);
    for (let i = 0; i < 10; i++) stepMovement(s, input(i, 0, 0, 0, 1), grid, TICK_DT); // strafe east
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(PLAYER.speedRun, 3);
    const s2 = newMoveState(-25, 0, -20);
    settle(s2, grid);
    for (let i = 0; i < 10; i++) stepMovement(s2, input(i, -Math.PI / 2, 1, BTN.SPRINT), grid, TICK_DT); // face +x
    expect(Math.hypot(s2.vx, s2.vz)).toBeCloseTo(PLAYER.speedSprint, 3);
    expect(s2.vx).toBeGreaterThan(0);
  });

  it("walls stop the player (no tunnelling at sprint speed)", () => {
    const s = newMoveState(-30, 0, -20);
    settle(s, grid);
    for (let i = 0; i < 120; i++) stepMovement(s, input(i, Math.PI / 2, 1, BTN.SPRINT), grid, TICK_DT); // run west into the outer wall
    expect(s.x).toBeGreaterThanOrEqual(-35 + PLAYER.radius - 1e-6);
  });

  it("jumps onto a 1.0 m cover wall but not a 1.2 m crate", () => {
    const low: MapBox[] = [{ ...aabb(-50, -1, -50, 50, 0, 50), mat: "floor" }, { ...aabb(2, 0, -5, 12, 1.0, 5), mat: "concrete" }];
    const high: MapBox[] = [{ ...aabb(-50, -1, -50, 50, 0, 50), mat: "floor" }, { ...aabb(2, 0, -5, 12, 1.2, 5), mat: "crate" }];
    for (const [boxes, expectOnTop] of [
      [low, true],
      [high, false],
    ] as const) {
      const g = new BoxGrid(boxes);
      const s = newMoveState(0, 0, 0);
      settle(s, g);
      let seq = 0;
      for (let i = 0; i < 45; i++) stepMovement(s, input(++seq, -Math.PI / 2, 1, i > 3 && i < 8 ? BTN.JUMP : 0), g, TICK_DT);
      expect(s.y > 0.9).toBe(expectOnTop);
    }
  });

  it("can't stand up under a low ceiling, and stands when clear", () => {
    const boxes: MapBox[] = [{ ...aabb(-50, -1, -50, 50, 0, 50), mat: "floor" }, { ...aabb(-1, 1.5, -1, 1, 2, 1), mat: "concrete" }];
    const g = new BoxGrid(boxes);
    const s = newMoveState(0, 0, 0);
    s.crouched = true;
    settle(s, g);
    expect(s.crouched).toBe(true);
    walkTo(s, g, 3, 0);
    settle(s, g, 2);
    expect(s.crouched).toBe(false);
  });
});

describe("THE BLACKSITE is traversable", () => {
  it("atrium stair → catwalk → Observation Deck → exterior stair → Yard Bravo", () => {
    const s = newMoveState(0, 0, -6.5);
    settle(s, grid);
    walkTo(s, grid, -2.0, -8);
    walkTo(s, grid, -8.8, -8);
    expect(s.y).toBeCloseTo(4.5, 3);
    walkTo(s, grid, -10.5, -10.5);
    walkTo(s, grid, 0, -10.5);
    walkTo(s, grid, 0, -15);
    expect(s.y).toBeCloseTo(4.5, 3);
    expect(zoneAt(BLACKSITE, s.x, s.y, s.z)).toBe("Observation Deck");
    walkTo(s, grid, 11, -19.5);
    walkTo(s, grid, 13, -19.5);
    walkTo(s, grid, 20, -19.5);
    expect(s.y).toBeCloseTo(0, 3);
    expect(zoneAt(BLACKSITE, s.x, s.y, s.z)).toBe("Yard Bravo");
  });

  it("second atrium stair reaches the south catwalk", () => {
    const s = newMoveState(0, 0, 6.5);
    settle(s, grid);
    walkTo(s, grid, 2.0, 8);
    walkTo(s, grid, 8.8, 8);
    expect(s.y).toBeCloseTo(4.5, 3);
    walkTo(s, grid, 10.5, 10.5);
    walkTo(s, grid, 0, 10.5);
    expect(s.y).toBeCloseTo(4.5, 3);
    expect(zoneAt(BLACKSITE, s.x, s.y, s.z)).toBe("Reactor Catwalk");
  });

  it("ground tour: Yard Alpha → Checkpoint → Reactor → Server Room → tunnel → Yard Bravo", () => {
    const sp = BLACKSITE.spawns[0]![0]!;
    const s = newMoveState(sp.x, 0, sp.z);
    settle(s, grid);
    const route: [number, number, string][] = [
      [-14, -22.5, "Yard Alpha"],
      [-10, -22.5, "Security Checkpoint"],
      [-10, -19, "Security Checkpoint"],
      [3.5, -14, "Security Checkpoint"],
      [3.5, -10, "Reactor Chamber"],
      [8, 3.5, "Reactor Chamber"],
      [14, 3.5, "Server Room"],
      [14, 0, "Server Room"],
      [29.5, 0, "Server Room"],
      [33, 0, "Maintenance Tunnels"],
      [33, -14, "Yard Bravo"],
    ];
    for (const [x, z, zone] of route) {
      walkTo(s, grid, x, z);
      expect(zoneAt(BLACKSITE, s.x, s.y, s.z)).toBe(zone);
    }
  });

  it("every room is reachable from every yard door (pinwheel symmetry)", () => {
    // Door centres in each yard→room wall, walked through from 2 m outside to 2 m inside.
    const crossings: [number, number, number, number][] = [
      [-14, -22.5, -10, -22.5], // Yard Alpha → Checkpoint
      [14, -26.5, 10, -26.5], // Yard Bravo → Checkpoint
      [22.5, -14, 22.5, -10], // Yard Bravo → Server Room
      [26.5, 14, 26.5, 10], // Yard Charlie → Server Room
      [14, 22.5, 10, 22.5], // Yard Charlie → Laboratory
      [-14, 26.5, -10, 26.5], // Yard Delta → Laboratory
      [-22.5, 14, -22.5, 10], // Yard Delta → Medical Bay
      [-26.5, -14, -26.5, -10], // Yard Alpha → Medical Bay
    ];
    for (const [ax, az, bx, bz] of crossings) {
      const s = newMoveState(ax, 0, az);
      settle(s, grid);
      walkTo(s, grid, bx, bz);
    }
  });
});

describe("one simulation", () => {
  it("World applies inputs exactly like a direct stepMovement call (prediction matches authority)", () => {
    const world = new World(BLACKSITE);
    const p = world.addPlayer("t", 0);
    const local: MoveState = { ...p.move };
    const inputs: PlayerInput[] = [];
    for (let i = 1; i <= 90; i++) inputs.push(input(i, 0.3 + i * 0.01, 1, i % 20 === 0 ? BTN.JUMP : BTN.SPRINT, i % 7 === 0 ? 1 : 0));
    for (const inp of inputs) {
      world.queueInput(p.id, inp);
      world.step();
      stepMovement(local, inp, world.grid, TICK_DT);
    }
    expect(p.move).toEqual(local);
    expect(p.lastSeq).toBe(90);
  });

  it("ignores stale or duplicate inputs and caps inputs per tick", () => {
    const world = new World(BLACKSITE);
    const p = world.addPlayer("t", 0);
    for (let i = 1; i <= 10; i++) world.queueInput(p.id, input(i, 0));
    world.queueInput(p.id, input(3, 0)); // duplicate
    world.step();
    expect(p.lastSeq).toBe(4);
    world.step();
    world.step();
    expect(p.lastSeq).toBe(10);
  });
});
