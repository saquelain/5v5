import { describe, expect, it } from "vitest";
import { MENU_CAM, MENU_SHOTS, menuPose } from "../src/render/menuCam";
import { BLACKSITE } from "@echo/shared";

describe("menu camera (B16c)", () => {
  it("drifts from each shot's start to its end and looks where it should", () => {
    const s = MENU_SHOTS[0]!;
    const a = menuPose(0);
    a.yaw -= MENU_CAM.frame; // undo the framing offset to check the aim itself
    expect([a.x, a.y, a.z]).toEqual(s.from);
    const b = menuPose(MENU_CAM.shot - 1e-6);
    expect(b.x).toBeCloseTo(s.to[0], 3);
    expect(b.z).toBeCloseTo(s.to[2], 3);
    // the look direction (YXZ: forward = (-sin yaw cos pitch, sin pitch, -cos yaw cos pitch)) points at the target
    const fx = -Math.sin(a.yaw) * Math.cos(a.pitch);
    const fz = -Math.cos(a.yaw) * Math.cos(a.pitch);
    const tx = s.look[0] - s.from[0];
    const tz = s.look[2] - s.from[2];
    const len = Math.hypot(tx, s.look[1] - s.from[1], tz);
    expect(fx).toBeCloseTo(tx / len, 5);
    expect(fz).toBeCloseTo(tz / len, 5);
  });

  it("cuts through black between shots, is clear mid-shot, and loops", () => {
    expect(menuPose(0).black).toBe(1);
    expect(menuPose(MENU_CAM.shot / 2).black).toBe(0);
    expect(menuPose(MENU_CAM.shot - 0.001).black).toBeGreaterThan(0.99);
    expect(menuPose(MENU_CAM.shot + 0.001).shot).toBe(1);
    expect(menuPose(MENU_CAM.shot * MENU_SHOTS.length + 1).shot).toBe(0);
    // the drift is slow: under 1 m/s at its fastest
    let max = 0;
    for (let t = 0; t < MENU_CAM.shot - 0.05; t += 0.05) {
      const p = menuPose(t);
      const q = menuPose(t + 0.05);
      max = Math.max(max, Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / 0.05);
    }
    expect(max).toBeLessThan(1);
  });

  it("holds still when the player asked for less motion (the cuts between shots remain)", () => {
    const a = menuPose(1.5, true);
    const b = menuPose(6, true);
    expect([b.x, b.y, b.z, b.yaw]).toEqual([a.x, a.y, a.z, a.yaw]);
    expect(menuPose(0, true).black).toBe(1);
    expect(menuPose(MENU_CAM.shot + 4, true).shot).toBe(1);
  });

  it("every shot stays inside the map and outside solid geometry", () => {
    for (const s of MENU_SHOTS) {
      for (const p of [s.from, s.to]) {
        expect(Math.abs(p[0])).toBeLessThanOrEqual(BLACKSITE.bounds.maxX);
        expect(Math.abs(p[2])).toBeLessThanOrEqual(35);
        const inside = BLACKSITE.boxes.some((b) => p[0] > b.minX && p[0] < b.maxX && p[1] > b.minY && p[1] < b.maxY && p[2] > b.minZ && p[2] < b.maxZ);
        expect(inside, `camera inside a wall at ${p.join(",")}`).toBe(false);
      }
    }
  });
});
