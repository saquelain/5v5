import { describe, expect, it } from "vitest";
import { WEAPONS, reloadTime } from "@echo/shared";
import { CLIP_LENGTH, MAG_DROP_AT, clipCues, clipSpeed, droppedTrack, fireClip, reloadClip } from "../src/render/rifle";
import { fallStep } from "../src/render/drops";

describe("B16e rifle clips", () => {
  it("the last round locks the bolt back; an empty magazine is the reload that pulls the handle", () => {
    expect(fireClip(5)).toBe("Fire");
    expect(fireClip(0)).toBe("FireLast");
    expect(reloadClip(3)).toBe("Reload");
    expect(reloadClip(0)).toBe("ReloadEmpty");
  });

  it("each reload clip is stretched to the game's own reload time for it", () => {
    const def = WEAPONS.carbine;
    for (const left of [0, 7]) {
      const clip = reloadClip(left);
      const speed = clipSpeed(clip, reloadTime(def, left));
      expect(CLIP_LENGTH[clip] / speed).toBeCloseTo(reloadTime(def, left), 6); // ends when the ammo goes in
      expect(speed).toBeGreaterThan(0.6); // the user's pick: both play at a natural speed (0.70x and 0.76x)
      expect(speed).toBeLessThan(0.8);
    }
  });

  it("sounds follow the clip's speed and come before the reload ends; the magazine drops while it is out", () => {
    const seconds = reloadTime(WEAPONS.carbine, 0);
    const speed = clipSpeed("ReloadEmpty", seconds);
    const cues = clipCues("ReloadEmpty", speed);
    expect(cues.map((c) => c.sound)).toEqual(["magazine-out", "magazine-in", "handle-pull", "bolt-release"]);
    expect(cues.find((c) => c.sound === "handle-pull")!.at).toBeCloseTo(1.18 / speed, 6);
    for (const c of cues) expect(c.at).toBeLessThan(seconds);
    const out = cues[0]!.at;
    const inn = cues[1]!.at;
    expect(MAG_DROP_AT / speed).toBeGreaterThan(out);
    expect(MAG_DROP_AT / speed).toBeLessThan(inn);
    expect(clipCues("Reload", 1).map((c) => c.sound)).toEqual(["magazine-out", "magazine-in"]);
    expect(clipCues("Fire", 1)).toEqual([]); // the shot itself is the gunshot sound
    expect(clipCues("FireLast", 1)[0]!.sound).toBe("bolt-locks-open");
  });

  it("drops the tracks the game animates itself, keeps the gun's moving parts", () => {
    expect(droppedTrack("Recoil.position")).toBe(true);
    expect(droppedTrack("Recoil.quaternion")).toBe(true);
    expect(droppedTrack("EmptyCase.scale")).toBe(true);
    expect(droppedTrack("Bolt.position")).toBe(false);
    expect(droppedTrack("Magazine.scale")).toBe(false);
    expect(droppedTrack("RecoilSpring.position")).toBe(false); // a name that starts like a dropped one is not dropped
  });
});

describe("B16e dropped magazine", () => {
  it("falls under gravity and comes to rest on the floor, then stays", () => {
    let f = { y: 1.2, vy: -0.5, settled: false };
    let steps = 0;
    while (!f.settled && steps < 200) {
      f = fallStep(f, 0.05, 1 / 60);
      steps++;
    }
    expect(f.settled).toBe(true);
    expect(f.y).toBe(0.05);
    expect(steps).toBeGreaterThan(20); // ~0.4 s from chest height, not instant
    expect(steps).toBeLessThan(40);
    expect(fallStep(f, 0.05, 1)).toEqual(f);
  });
});
