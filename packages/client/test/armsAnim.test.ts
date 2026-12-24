import { describe, expect, it } from "vitest";
import { SCOPE_UP, animFile, armLoop, hipTwin, armReload, armShot, armsFile, gunStarts, shellSteps, shotSpeed, stepsSpeed, MIN_ARM_SPEED, type ArmClip } from "../src/render/armsAnim";

// the README's lengths for the shotgun's shell moves and the AR's reloads
const LEN: Partial<Record<ArmClip, number>> = { ReloadStart: 0.35, LoadShell: 0.46, ReloadStartOpen: 0.35, LoadShellOpen: 0.46, PumpClose: 0.66, Reload: 1.68, ReloadEmpty: 2.38 };
const len = (c: ArmClip): number => LEN[c] ?? 0;

describe("B16h first-person arms", () => {
  it("you wear your character's arms; the operative wears blue (your own squad)", () => {
    expect(armsFile("operative")).toBe("arms-operator-blue");
    expect(armsFile("ghost")).toBe("arms-ghost");
    expect(armsFile("spectre")).toBe("arms-spectre");
    expect(armsFile("wraith")).toBe("arms-wraith");
  });

  it("each gun pack has its animation file", () => {
    expect(animFile("rifle")).toBe("anim-ar");
    expect(animFile("smg")).toBe("anim-smg");
    expect(animFile("sniper")).toBe("anim-sniper");
    expect(animFile("shotgun")).toBe("anim-shotgun");
    expect(animFile("pistol")).toBe("anim-pistol");
  });

  it("loops follow how you move, played at the speed they were made for", () => {
    expect(armLoop({ speed: 0, sprinting: false, pumpBack: false })).toMatchObject({ hip: "Idle", aim: "Aim" });
    const walk = armLoop({ speed: 1.88, sprinting: false, pumpBack: false });
    expect(walk).toMatchObject({ hip: "Walk", aim: "AimWalk" });
    expect(walk.hipRate).toBeCloseTo(1);
    expect(armLoop({ speed: 5.86, sprinting: false, pumpBack: false })).toMatchObject({ hip: "Run", hipRate: 1 });
    expect(armLoop({ speed: 7, sprinting: true, pumpBack: false }).hip).toBe("Sprint");
    // the shotgun fired dry holds the pump back until loaded (README)
    expect(armLoop({ speed: 3, sprinting: false, pumpBack: true })).toMatchObject({ hip: "IdleEmpty", aim: "AimEmpty" });
  });

  it("shots: aimed from halfway in, the last round locks back, full auto kicks with the held-trigger loop", () => {
    expect(armShot(5, 0, false)).toBe("Fire");
    expect(armShot(5, 1, false)).toBe("AimFire");
    expect(armShot(0, 0, true)).toBe("FireLast");
    expect(armShot(0, 0.9, false)).toBe("AimFireLast");
    expect(armShot(10, 0.2, true)).toBe("FireLoop");
    expect(armShot(10, 0.6, true)).toBe("AimFireLoop");
    // a loop fills the gap between shots exactly; a pump gun's shot fits it; a pistol's plays as made
    expect(shotSpeed("FireLoop", 0.09, 0.1, false)).toBeCloseTo(0.9);
    expect(shotSpeed("Fire", 0.95, 0.8, true)).toBeCloseTo(0.95 / 0.8);
    expect(shotSpeed("Fire", 1.3, 1.3, true)).toBe(1);
    expect(shotSpeed("Fire", 0.5, 0.16, false)).toBe(1);
    expect(armReload(0)).toBe("ReloadEmpty");
    expect(armReload(3)).toBe("Reload");
  });

  it("a reload fits the game's time, and the gun's clip starts 0.30 s in, stretched alike", () => {
    const sp = stepsSpeed(["Reload"], len, 1.6); // the carbine's 1.6 s with rounds left
    expect(sp).toBeCloseTo(1.68 / 1.6);
    expect(gunStarts(["Reload"], len, sp)).toEqual([{ clip: "Reload", at: 0.3 / sp }]);
    // never slower than the floor: a long game time holds the last pose instead
    expect(stepsSpeed(["Reload"], len, 10)).toBe(MIN_ARM_SPEED);
  });

  it("the shotgun goes shell by shell: hand to the port first; from empty the pump closes after the shell", () => {
    expect(shellSteps(true, 3)).toEqual(["ReloadStart", "LoadShell"]);
    expect(shellSteps(false, 4)).toEqual(["LoadShell"]);
    expect(shellSteps(true, 0)).toEqual(["ReloadStartOpen", "LoadShellOpen", "PumpClose"]);
    // from empty, in 0.8 s (0.5 shell + 0.3 chamber): the gun's shell clip starts when the hand is at the port,
    // its pump 0.22 s into the arms' PumpClose
    const steps = shellSteps(true, 0);
    const sp = stepsSpeed(steps, len, 0.8);
    expect(sp).toBeCloseTo((0.35 + 0.46 + 0.66) / 0.8);
    const g = gunStarts(steps, len, sp);
    expect(g.map((x) => x.clip)).toEqual(["LoadShellOpen", "PumpClose"]);
    expect(g[0]!.at).toBeCloseTo(0.35 / sp);
    expect(g[1]!.at).toBeCloseTo((0.35 + 0.46 + 0.22) / sp);
  });
});

describe("aimed shot → hip twin when the aim drops (2026-12-24 playtest: the sniper's bolt mid-screen)", () => {
  it("a scoped gun hands over as soon as the scope picture goes; others at the hip/aim line", () => {
    expect(hipTwin("AimFire", 1, true)).toBeNull(); // scope up: stays aimed (the gun isn't drawn anyway)
    expect(hipTwin("AimFire", SCOPE_UP - 0.01, true)).toBe("Fire");
    expect(hipTwin("AimFire", 0.7, false)).toBeNull();
    expect(hipTwin("AimFire", 0.4, false)).toBe("Fire");
    expect(hipTwin("AimFireLast", 0.2, true)).toBe("FireLast");
    expect(hipTwin("AimFireLoop", 0.2, false)).toBe("FireLoop");
    expect(hipTwin("AimDryFire", 0.2, false)).toBe("DryFire");
  });
  it("hip moves and nothing at all stay as they are", () => {
    for (const m of ["Fire", "Reload", "Slide", "Jump"] as ArmClip[]) expect(hipTwin(m, 0, true)).toBeNull();
    expect(hipTwin(null, 0, true)).toBeNull();
  });
});
