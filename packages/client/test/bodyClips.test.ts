import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { mergeClips } from "../src/render/models";

const track = (name: string, v: number): THREE.KeyframeTrack => new THREE.NumberKeyframeTrack(name, [0, 1], [v, v]);

describe("body clips ship once (B16g)", () => {
  it("a file's own tracks lay over the shared clip; every other track and clip comes from the shared file", () => {
    const base = [
      new THREE.AnimationClip("RifleWalk", 1, [track("mixamorigHips.position", 1), track("mixamorigSpine.quaternion", 1)]),
      new THREE.AnimationClip("Death", 3, [track("mixamorigHips.position", 1)]),
    ];
    const own = [new THREE.AnimationClip("RifleWalk", 1, [track("mixamorigHips.position", 2), track("mixamorigCoatFL1.quaternion", 2)])];
    const out = mergeClips(base, own);
    expect(out.map((c) => c.name)).toEqual(["RifleWalk", "Death"]);
    const walk = out[0]!;
    expect(walk.tracks.map((t) => t.name).sort()).toEqual(["mixamorigCoatFL1.quaternion", "mixamorigHips.position", "mixamorigSpine.quaternion"]);
    expect(walk.tracks.find((t) => t.name === "mixamorigHips.position")!.values[0]).toBe(2); // its own wins
    expect(walk.tracks.find((t) => t.name === "mixamorigSpine.quaternion")!.values[0]).toBe(1);
    expect(out[1]).toBe(base[1]); // nothing of its own: the shared clip itself
  });
});
