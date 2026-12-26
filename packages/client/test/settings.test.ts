import { describe, expect, it } from "vitest";
import { BINDINGS } from "../src/input/input";
import { DEFAULTS, REBINDABLE, SETTINGS, bindingsFor, cleanSettings, keyLabel, loadSettings, primaryKey, rebind, saveSettings, verticalFov } from "../src/game/settings";

describe("settings (B9a)", () => {
  it("defaults keep the pre-B9a look: 112° across at 16:9 is the old vertical 80°", () => {
    expect(verticalFov(DEFAULTS.fov)).toBeCloseTo(80, 0);
    expect(cleanSettings({})).toEqual(DEFAULTS);
  });

  it("junk in storage is cleaned: numbers clamped, wrong types defaulted, bad keys dropped", () => {
    const s = cleanSettings({ sens: 99, fov: "wide", volume: -1, shake: "no", crossColor: "red", crossSize: 0, crossOpacity: NaN, invertY: true, keys: { forward: "KeyI", back: "Escape", left: "KeyI", jump: { x: 1 }, nonsense: "KeyP" }, extra: 1 });
    expect(s.sens).toBe(SETTINGS.sens.max);
    expect(s.fov).toBe(DEFAULTS.fov);
    expect(s.volume).toBe(0);
    expect(s.shake).toBe(true);
    expect(s.crossColor).toBe("white");
    expect(s.crossSize).toBe(SETTINGS.crossSize.min);
    expect(s.crossOpacity).toBe(DEFAULTS.crossOpacity);
    expect(s.invertY).toBe(true);
    expect(s.keys).toEqual({ forward: "KeyI" }); // Esc reserved, KeyI already taken, objects and unknown actions dropped
    expect("extra" in s).toBe(false);
  });

  it("load/save round-trips, and blocked or broken storage falls back to defaults", () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const s = { ...DEFAULTS, sens: 1.5, fov: 100, keys: { reload: "KeyG" } };
    saveSettings(store, s);
    expect(loadSettings(store)).toEqual(s);
    mem.set(SETTINGS.storageKey, "{not json");
    expect(loadSettings(store)).toEqual(DEFAULTS);
    const blocked = { getItem: () => { throw new Error("blocked"); } };
    expect(loadSettings(blocked)).toEqual(DEFAULTS);
    expect(() => saveSettings({ setItem: () => { throw new Error("full"); } }, s)).not.toThrow();
  });

  it("rebinding to a key in use swaps the two, so no action loses its key", () => {
    let keys = rebind({}, "reload", "KeyT"); // T was cycle primary
    expect(primaryKey(keys, "reload")).toBe("KeyT");
    expect(primaryKey(keys, "cyclePrimary")).toBe("KeyR");
    const all = REBINDABLE.map((a) => primaryKey(keys, a));
    expect(new Set(all).size).toBe(all.length); // every action has its own key
    keys = rebind(keys, "reload", "KeyR"); // back: swaps again, and defaults go implicit
    expect(keys).toEqual({});
    expect(rebind(keys, "jump", "Escape")).toBe(keys); // reserved: nothing changes
    expect(rebind(keys, "jump", "ControlLeft")).toBe(keys);
  });

  it("bindings keep the arrow keys as extras unless one becomes another action's key", () => {
    expect(bindingsFor({})).toEqual(Object.fromEntries(Object.entries(BINDINGS).map(([a, c]) => [a, [...c]])));
    const b = bindingsFor(rebind({}, "jump", "ArrowUp"));
    expect(b.jump).toEqual(["ArrowUp"]);
    expect(b.forward).toEqual(["KeyW"]); // ArrowUp went to jump
    expect(b.back).toEqual(["KeyS", "ArrowDown"]);
    const esdf = bindingsFor({ forward: "KeyE", left: "KeyS", back: "KeyD", right: "KeyF", reload: "KeyG", cyclePrimary: "KeyH" });
    const codes = Object.values(esdf).flat();
    expect(new Set(codes).size).toBe(codes.length); // no key does two jobs
  });

  it("key labels are short", () => {
    expect(["KeyW", "Digit1", "ShiftLeft", "ArrowUp", "Space", "Tab", "Numpad4"].map(keyLabel)).toEqual(["W", "1", "Shift", "↑", "Space", "Tab", "Num 4"]);
  });
});
