// B9a: player settings. Pure (no DOM): defaults, a clamped load that survives junk in storage, and key rebinding.
// The panel (ui/settingsPanel.ts) edits them; main.ts applies them live. Saved in localStorage per browser.
import { BINDINGS, type Action } from "../input/input";

export const CROSS_COLORS = { white: "#e8eef2", teal: "#4fe3d0", yellow: "#ffd84a", magenta: "#ff5ad0" } as const;
export type CrossColor = keyof typeof CROSS_COLORS;

export interface Settings {
  /** Mouse sensitivity, a multiplier on the base 0.0022 rad per pixel. */
  sens: number;
  invertY: boolean;
  /** Horizontal field of view in degrees, measured on a 16:9 screen (wider screens see more, never less). */
  fov: number;
  /** Master volume, 0..1. */
  volume: number;
  shake: boolean;
  crossColor: CrossColor;
  crossSize: number;
  crossOpacity: number;
  /** The first key of each action the player rebound (KeyboardEvent.code); the rest keep their defaults. */
  keys: Partial<Record<Action, string>>;
}

export const SETTINGS = {
  storageKey: "echo.settings",
  sens: { min: 0.2, max: 4, step: 0.05 },
  fov: { min: 90, max: 120, step: 1 },
  crossSize: { min: 0.6, max: 1.8, step: 0.1 },
  crossOpacity: { min: 0.3, max: 1, step: 0.05 },
};

/** The game's look before B9a: vertical 80° is 112° across at 16:9. */
export const DEFAULTS: Settings = {
  sens: 1,
  invertY: false,
  fov: 112,
  volume: 0.8,
  shake: true,
  crossColor: "white",
  crossSize: 1,
  crossOpacity: 1,
  keys: {},
};

/** Actions the panel lists, in its order. F3 (debug) stays where it is. */
export const REBINDABLE: readonly Action[] = ["forward", "back", "left", "right", "jump", "sprint", "crouch", "walk", "reload", "primary", "secondary", "cyclePrimary", "phantom", "scan", "interact", "scoreboard"];

/** Keys that can't be bound: Esc frees the mouse, and Ctrl/Alt/Meta combos close or switch tabs. */
export function reservedKey(code: string): boolean {
  return code === "Escape" || code === "F3" || /^(Control|Alt|Meta|OS)/.test(code);
}

const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);

/** Clean whatever was stored: unknown fields dropped, numbers clamped, a bad value back to its default. */
export function cleanSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const keys: Partial<Record<Action, string>> = {};
  const used = new Set<string>();
  const k = r.keys && typeof r.keys === "object" ? (r.keys as Record<string, unknown>) : {};
  for (const a of REBINDABLE) {
    const c = k[a];
    if (typeof c === "string" && /^[A-Za-z0-9]{1,24}$/.test(c) && !reservedKey(c) && !used.has(c)) {
      keys[a] = c;
      used.add(c);
    }
  }
  return {
    sens: num(r.sens, SETTINGS.sens.min, SETTINGS.sens.max, DEFAULTS.sens),
    invertY: bool(r.invertY, DEFAULTS.invertY),
    fov: Math.round(num(r.fov, SETTINGS.fov.min, SETTINGS.fov.max, DEFAULTS.fov)),
    volume: num(r.volume, 0, 1, DEFAULTS.volume),
    shake: bool(r.shake, DEFAULTS.shake),
    crossColor: typeof r.crossColor === "string" && r.crossColor in CROSS_COLORS ? (r.crossColor as CrossColor) : DEFAULTS.crossColor,
    crossSize: num(r.crossSize, SETTINGS.crossSize.min, SETTINGS.crossSize.max, DEFAULTS.crossSize),
    crossOpacity: num(r.crossOpacity, SETTINGS.crossOpacity.min, SETTINGS.crossOpacity.max, DEFAULTS.crossOpacity),
    keys,
  };
}

export function loadSettings(storage: Pick<Storage, "getItem"> | null): Settings {
  try {
    const s = storage?.getItem(SETTINGS.storageKey);
    return cleanSettings(s ? JSON.parse(s) : {});
  } catch {
    return cleanSettings({}); // blocked storage (some embeds) or broken JSON
  }
}

export function saveSettings(storage: Pick<Storage, "setItem"> | null, s: Settings): void {
  try {
    storage?.setItem(SETTINGS.storageKey, JSON.stringify(s));
  } catch {
    /* not remembered: the settings still apply this session */
  }
}

/** The key an action answers to first. */
export function primaryKey(keys: Settings["keys"], a: Action): string {
  return keys[a] ?? BINDINGS[a][0];
}

/**
 * Bind `code` to `action`. A key already doing another job swaps with it (that action gets this one's old key),
 * so no action is ever left without a key. Returns the new keys; a reserved key changes nothing.
 */
export function rebind(keys: Settings["keys"], action: Action, code: string): Settings["keys"] {
  if (reservedKey(code)) return keys;
  const next = { ...keys };
  const old = primaryKey(keys, action);
  for (const other of REBINDABLE) if (other !== action && primaryKey(keys, other) === code) next[other] = old;
  next[action] = code;
  for (const a of REBINDABLE) if (next[a] === BINDINGS[a][0]) delete next[a]; // a default stays implicit
  return next;
}

/**
 * Every action's keys: the primary (rebound or default) first, then the default extras (arrows, right Shift) unless
 * one of them is now another action's primary.
 */
export function bindingsFor(keys: Settings["keys"]): Record<Action, string[]> {
  const out = {} as Record<Action, string[]>;
  const primaries = new Set((Object.keys(BINDINGS) as Action[]).map((a) => primaryKey(keys, a)));
  for (const a of Object.keys(BINDINGS) as Action[]) {
    const p = primaryKey(keys, a);
    out[a] = [p, ...BINDINGS[a].slice(1).filter((c) => c !== p && !primaries.has(c))];
  }
  return out;
}

/** A short label for a key code: KeyW → W, Digit1 → 1, ShiftLeft → Shift, ArrowUp → ↑. */
export function keyLabel(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  const arrows: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
  if (arrows[code]) return arrows[code]!;
  return code.replace(/(Left|Right)$/, "").replace(/^Bracket/, "") || code;
}

/** Vertical FOV (what three.js takes) for a horizontal FOV measured at 16:9. */
export function verticalFov(horizontalDeg: number): number {
  const h = (horizontalDeg * Math.PI) / 180;
  return (2 * Math.atan(Math.tan(h / 2) / (16 / 9)) * 180) / Math.PI;
}
