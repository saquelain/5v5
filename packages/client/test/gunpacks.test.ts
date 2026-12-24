import { describe, expect, it } from "vitest";
import { WEAPONS, reloadTime, type WeaponId } from "@echo/shared";
import {
  GUN_PACKS, MAG_DROP_AT, MIN_RELOAD_SPEED, clipCues, clipSpeed, droppedTrack, fireClip, fireSpeed, reloadClip, reloadSpeed, shellClips, shotSample,
} from "../src/render/gunpacks";
import { fallStep } from "../src/render/drops";

const MAG_GUNS: WeaponId[] = ["carbine", "wasp", "sidewinder", "longline"];

describe("B16e/B16f gun pack clips", () => {
  it("the last round locks the bolt back; an empty magazine is the reload that chambers a round", () => {
    expect(fireClip(5)).toBe("Fire");
    expect(fireClip(0)).toBe("FireLast");
    expect(reloadClip(3)).toBe("Reload");
    expect(reloadClip(0)).toBe("ReloadEmpty");
  });

  it("each reload clip is stretched to the game's own reload time for it, never into slow motion", () => {
    for (const id of MAG_GUNS) {
      const pack = GUN_PACKS[id];
      for (const left of [0, 3]) {
        const clip = reloadClip(left);
        const seconds = reloadTime(WEAPONS[id], left);
        const speed = reloadSpeed(pack, clip, seconds);
        expect(speed).toBeGreaterThanOrEqual(MIN_RELOAD_SPEED);
        expect(pack.clips[clip]! / speed).toBeLessThanOrEqual(seconds + 1e-9); // done by the time the ammo goes in
        if (clipSpeed(pack, clip, seconds) >= MIN_RELOAD_SPEED) expect(pack.clips[clip]! / speed).toBeCloseTo(seconds, 6);
      }
    }
    // the rifle (the user's B16e pick) plays both at a natural 0.70x and 0.76x; the Longline's 2.4 s is held at the floor
    expect(reloadSpeed(GUN_PACKS.carbine, "Reload", 1.6)).toBeCloseTo(1.117 / 1.6, 6);
    expect(reloadSpeed(GUN_PACKS.longline, "Reload", 2.4)).toBe(MIN_RELOAD_SPEED);
  });

  it("sounds follow the clip's speed and come before the reload ends; the magazine drops while it is out", () => {
    for (const id of MAG_GUNS) {
      const pack = GUN_PACKS[id];
      const seconds = reloadTime(WEAPONS[id], 0);
      const speed = reloadSpeed(pack, "ReloadEmpty", seconds);
      const cues = clipCues(pack, "ReloadEmpty", speed);
      expect(cues[0]!.sound).toBe("magazine-out");
      expect(cues[1]!.sound).toBe("magazine-in");
      for (const c of cues) expect(c.at).toBeLessThan(seconds);
      expect(MAG_DROP_AT / speed).toBeGreaterThan(cues[0]!.at);
      expect(MAG_DROP_AT / speed).toBeLessThan(cues[1]!.at);
      for (const c of cues) expect(pack.sounds).toContain(c.sound); // every cue names a file of the pack
    }
    const rifle = GUN_PACKS.carbine;
    expect(clipCues(rifle, "ReloadEmpty", 0.5).map((c) => c.sound)).toEqual(["magazine-out", "magazine-in", "handle-pull", "bolt-release"]);
    expect(clipCues(rifle, "ReloadEmpty", 0.5)[2]!.at).toBeCloseTo(1.18 / 0.5, 6);
    expect(clipCues(rifle, "Fire", 1)).toEqual([]); // the shot itself is the gunshot sound
    expect(clipCues(GUN_PACKS.sidewinder, "FireLast", 1)[0]!.sound).toBe("slide-locks-open");
    expect(clipCues(GUN_PACKS.wasp, "FireLast", 1)[0]!.sound).toBe("bolt-locks-open");
  });

  it("every cue in every pack names one of its sounds, and every pack has its shot", () => {
    for (const id of Object.keys(GUN_PACKS) as WeaponId[]) {
      const pack = GUN_PACKS[id];
      expect(shotSample(id)).toBe(`${pack.dir}/shot`);
      expect(pack.sounds).toContain("shot");
      expect(pack.sounds).toContain(pack.landSound);
      for (const list of Object.values(pack.cues)) for (const [sound, t] of list!) {
        expect(pack.sounds).toContain(sound);
        expect(t).toBeGreaterThanOrEqual(0);
      }
      for (const clip of Object.keys(pack.cues)) expect(pack.clips).toHaveProperty(clip); // a cue on a clip the gun has
    }
  });

  it("pump and bolt guns run the whole cycle before the next shot can fire; the others play the shot clip as is", () => {
    // the sniper's bolt cycle is exactly its 1.3 s; the shotgun's 0.95 s pump goes 1.19x into its 0.8 s
    expect(fireSpeed(GUN_PACKS.longline, "Fire", WEAPONS.longline.interval)).toBeCloseTo(1, 6);
    expect(fireSpeed(GUN_PACKS.breacher, "Fire", WEAPONS.breacher.interval)).toBeCloseTo(0.95 / 0.8, 6);
    expect(fireSpeed(GUN_PACKS.carbine, "Fire", WEAPONS.carbine.interval)).toBe(1); // restarted on each shot
    for (const id of ["longline", "breacher"] as const) {
      const speed = fireSpeed(GUN_PACKS[id], "Fire", WEAPONS[id].interval);
      expect(GUN_PACKS[id].clips.Fire! / speed).toBeLessThanOrEqual(WEAPONS[id].interval + 1e-9);
      expect(GUN_PACKS[id].caseAt / speed).toBeGreaterThan(0.1); // the case flies when the pump or bolt goes back
      for (const c of clipCues(GUN_PACKS[id], "Fire", speed)) expect(c.at).toBeLessThan(WEAPONS[id].interval);
    }
    expect(GUN_PACKS.wasp.caseAt).toBe(0);
  });

  it("the shotgun loads shell by shell; into an empty gun the shell is chambered and the pump closes, in the game's time", () => {
    const pack = GUN_PACKS.breacher;
    const def = WEAPONS.breacher;
    expect(shellClips(2)).toEqual(["LoadShell"]);
    expect(shellClips(0)).toEqual(["LoadShellOpen", "PumpClose"]);
    const first = reloadTime(def, 0);
    const speed = clipSpeed(pack, shellClips(0), first);
    expect((pack.clips.LoadShellOpen! + pack.clips.PumpClose!) / speed).toBeCloseTo(first, 6); // 0.8 s
    expect(speed).toBeGreaterThan(0.9); // a natural speed: the chamber time is the pump close's own 0.3 s
    expect(speed).toBeLessThan(1);
    const shellIn = clipCues(pack, "LoadShell", clipSpeed(pack, "LoadShell", reloadTime(def, 3)));
    expect(shellIn).toHaveLength(1);
    expect(shellIn[0]!.at).toBeLessThan(def.reload); // heard just before the shell counts
    expect(pack.magModel).toBeUndefined(); // nothing to drop
  });

  it("drops the tracks the game animates itself, keeps the gun's moving parts", () => {
    expect(droppedTrack("Recoil.position")).toBe(true);
    expect(droppedTrack("Recoil.quaternion")).toBe(true);
    expect(droppedTrack("EmptyCase.scale")).toBe(true);
    expect(droppedTrack("EmptyShell.position")).toBe(true);
    expect(droppedTrack("Bolt.position")).toBe(false);
    expect(droppedTrack("Pump.position")).toBe(false);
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
