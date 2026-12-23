// B9a: the settings panel, opened from the menu and the pause screen. Built once (LESSONS 45): every control is a
// persistent element, and a change updates only what it touches. main.ts applies each change live.
import type { Action } from "../input/input";
import type { Quality } from "../render/mapMesh";
import { CROSS_COLORS, DEFAULTS, REBINDABLE, SETTINGS, keyLabel, primaryKey, rebind, reservedKey, type CrossColor, type Settings } from "../game/settings";

const ACTION_NAMES: Record<Action, string> = {
  forward: "Forward",
  back: "Back",
  left: "Left",
  right: "Right",
  jump: "Jump",
  sprint: "Sprint",
  crouch: "Crouch",
  walk: "Walk (silent)",
  reload: "Reload",
  primary: "Primary weapon",
  secondary: "Sidearm",
  cyclePrimary: "Swap primary",
  phantom: "Phantom",
  scan: "Scan Pulse",
  interact: "Take core",
  scoreboard: "Scoreboard",
  debug: "Debug",
};

export class SettingsPanel {
  readonly el: HTMLDivElement;
  private s: Settings;
  private quality: Quality;
  /** The action waiting for its new key, if any. */
  private waiting: Action | null = null;
  private readonly keyButtons = new Map<Action, HTMLButtonElement>();

  constructor(
    initial: Settings,
    quality: Quality,
    private readonly onChange: (s: Settings) => void,
    private readonly onQuality: (q: Quality) => void,
    private readonly onClose: () => void,
  ) {
    this.s = initial;
    this.quality = quality;
    this.el = document.createElement("div");
    this.el.className = "settings";
    this.el.hidden = true;
    const range = (id: string, label: string, r: { min: number; max: number; step: number }): string =>
      `<label class="row"><span>${label}</span><input type="range" data-k="${id}" min="${r.min}" max="${r.max}" step="${r.step}"><output data-o="${id}"></output></label>`;
    const toggle = (id: string, label: string): string => `<div class="row"><span>${label}</span><button class="tog" data-t="${id}"></button></div>`;
    this.el.innerHTML = `
      <div class="shead"><div class="stitle">SETTINGS</div><button class="sdone">DONE</button></div>
      <div class="scols">
        <section>
          <h3>MOUSE</h3>
          ${range("sens", "Sensitivity", SETTINGS.sens)}
          ${toggle("invertY", "Invert look up/down")}
          <h3>VIEW</h3>
          ${range("fov", "Field of view", SETTINGS.fov)}
          ${toggle("shake", "Screen shake")}
          <div class="row"><span>Graphics</span><span class="seg"><button data-q="high">HIGH</button><button data-q="low">LOW</button></span></div>
          <h3>AUDIO</h3>
          ${range("volume", "Volume", { min: 0, max: 1, step: 0.05 })}
          <h3>CROSSHAIR</h3>
          <div class="row"><span>Colour</span><span class="swatches">${Object.entries(CROSS_COLORS)
            .map(([k, c]) => `<button data-c="${k}" style="--sw:${c}" aria-label="${k}"></button>`)
            .join("")}</span></div>
          ${range("crossSize", "Size", SETTINGS.crossSize)}
          ${range("crossOpacity", "Opacity", SETTINGS.crossOpacity)}
          <div class="xprev"><div class="crosshair"><i></i><i></i><i></i><i></i><b></b></div></div>
        </section>
        <section class="skeys">
          <h3>KEYS <small>click, then press a key · Esc cancels</small></h3>
          <div class="klist">${REBINDABLE.map((a) => `<div class="row"><span>${ACTION_NAMES[a]}</span><button class="kb" data-a="${a}"></button></div>`).join("")}</div>
          <div class="kfix">Mouse: fire, aim and the wheel stay on the mouse. Esc always pauses.</div>
        </section>
      </div>
      <div class="sfoot"><button class="sreset">RESET TO DEFAULTS</button><span class="ssaved">Saved in this browser.</span></div>`;
    // nothing in here is a click to play
    this.el.addEventListener("click", (e) => e.stopPropagation());
    for (const inp of this.el.querySelectorAll<HTMLInputElement>("input[type=range]")) {
      inp.addEventListener("input", () => this.set(inp.dataset.k as keyof Settings, parseFloat(inp.value)));
    }
    for (const b of this.el.querySelectorAll<HTMLButtonElement>(".tog")) {
      b.addEventListener("click", () => {
        const k = b.dataset.t as "invertY" | "shake";
        this.set(k, !this.s[k]);
      });
    }
    for (const b of this.el.querySelectorAll<HTMLButtonElement>("[data-q]")) {
      b.addEventListener("click", () => {
        this.quality = b.dataset.q as Quality;
        this.onQuality(this.quality);
        this.sync();
      });
    }
    for (const b of this.el.querySelectorAll<HTMLButtonElement>("[data-c]")) b.addEventListener("click", () => this.set("crossColor", b.dataset.c as CrossColor));
    for (const b of this.el.querySelectorAll<HTMLButtonElement>(".kb")) {
      this.keyButtons.set(b.dataset.a as Action, b);
      b.addEventListener("click", () => {
        this.waiting = this.waiting === b.dataset.a ? null : (b.dataset.a as Action);
        this.sync();
      });
    }
    this.el.querySelector(".sreset")!.addEventListener("click", () => {
      this.s = { ...DEFAULTS, keys: {} };
      this.waiting = null;
      this.onChange(this.s);
      this.sync();
    });
    this.el.querySelector(".sdone")!.addEventListener("click", () => this.close());
    // capture phase: a key meant for the panel never reaches the game's input
    window.addEventListener(
      "keydown",
      (e) => {
        if (this.el.hidden) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.waiting) {
          const a = this.waiting;
          this.waiting = null;
          if (e.code !== "Escape" && !reservedKey(e.code)) {
            this.s = { ...this.s, keys: rebind(this.s.keys, a, e.code) };
            this.onChange(this.s);
          }
          this.sync();
        } else if (e.code === "Escape") this.close();
      },
      true,
    );
    this.sync();
  }

  get shown(): boolean {
    return !this.el.hidden;
  }

  get settings(): Settings {
    return this.s;
  }

  /** The panel's quality marker follows the game's (an automatic drop to Low happens outside it). */
  setQuality(q: Quality): void {
    this.quality = q;
    this.sync();
  }

  open(): void {
    this.el.hidden = false;
    this.sync();
  }

  close(): void {
    if (this.el.hidden) return;
    this.waiting = null;
    this.el.hidden = true;
    this.onClose();
  }

  private set<K extends keyof Settings>(k: K, v: Settings[K]): void {
    this.s = { ...this.s, [k]: v };
    this.onChange(this.s);
    this.sync();
  }

  /** Every control shows the current value. */
  private sync(): void {
    const s = this.s;
    const shown: Record<string, string> = {
      sens: s.sens.toFixed(2),
      fov: `${s.fov}°`,
      volume: `${Math.round(s.volume * 100)}%`,
      crossSize: `${s.crossSize.toFixed(1)}×`,
      crossOpacity: `${Math.round(s.crossOpacity * 100)}%`,
    };
    for (const inp of this.el.querySelectorAll<HTMLInputElement>("input[type=range]")) {
      const k = inp.dataset.k as keyof typeof shown;
      const v = String(s[k as keyof Settings]);
      if (inp.value !== v) inp.value = v;
      this.el.querySelector(`[data-o="${k}"]`)!.textContent = shown[k] ?? "";
    }
    for (const b of this.el.querySelectorAll<HTMLButtonElement>(".tog")) {
      const on = s[b.dataset.t as "invertY" | "shake"];
      b.classList.toggle("on", on);
      b.textContent = on ? "ON" : "OFF";
    }
    for (const b of this.el.querySelectorAll<HTMLButtonElement>("[data-q]")) b.classList.toggle("on", b.dataset.q === this.quality);
    for (const b of this.el.querySelectorAll<HTMLButtonElement>("[data-c]")) b.classList.toggle("on", b.dataset.c === s.crossColor);
    for (const [a, b] of this.keyButtons) {
      const wait = this.waiting === a;
      b.classList.toggle("wait", wait);
      b.classList.toggle("changed", primaryKey(s.keys, a) !== primaryKey({}, a));
      b.textContent = wait ? "PRESS A KEY" : keyLabel(primaryKey(s.keys, a));
    }
    applyCrosshair(this.el.querySelector<HTMLElement>(".xprev .crosshair")!, s);
  }
}

/** Crosshair colour, size and opacity as CSS variables (the HUD's crosshair and the panel's preview). */
export function applyCrosshair(cross: HTMLElement, s: Settings): void {
  cross.style.setProperty("--xc", CROSS_COLORS[s.crossColor]);
  cross.style.setProperty("--xs", String(s.crossSize));
  cross.style.setProperty("--xo", String(s.crossOpacity));
}
