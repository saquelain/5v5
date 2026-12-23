import { BTN, BTN_ABILITY, BTN_COMBAT, BTN_INTERACT } from "@echo/shared";

/** Default bindings (KeyboardEvent.code); B9a settings rebind the first key of each. Ctrl is avoided: Ctrl+W closes the tab. */
export const BINDINGS = {
  forward: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  jump: ["Space"],
  sprint: ["ShiftLeft", "ShiftRight"],
  crouch: ["KeyC"],
  walk: ["KeyZ"],
  reload: ["KeyR"],
  primary: ["Digit1"],
  secondary: ["Digit2"],
  cyclePrimary: ["KeyT"],
  phantom: ["KeyQ"],
  scan: ["KeyF"],
  interact: ["KeyE"],
  scoreboard: ["Tab"], // held; bound, so the browser never moves focus with it
  debug: ["F3"],
} as const;

export type Action = keyof typeof BINDINGS;

export class Input {
  yaw = 0;
  pitch = 0;
  sensitivity = 0.0022; // radians per pixel (B9a: base × the settings multiplier)
  /** B9a setting: mouse up looks down. */
  invertY = false;
  /** The keys each action answers to (B9a: settings can rebind them). */
  private binds: Record<Action, readonly string[]> = BINDINGS;
  private allCodes = new Set<string>(Object.values(BINDINGS).flat());
  /** Multiplier while aiming (set from the zoom each frame), so ADS doesn't feel twitchy. */
  sensScale = 1;
  locked = false;
  slot = 0;
  fireHeld = false;
  /** A click shorter than one tick (33 ms) must still fire: latched until the next input is built. */
  private fireLatch = false;
  adsHeld = false;
  /** Mouse movement since the last frame (for weapon sway). */
  lookDX = 0;
  lookDY = 0;
  private readonly down = new Set<string>();
  private readonly pressedOnce = new Set<string>();
  /** Keys pressed since the last input was built: a tap shorter than one tick must still count. */
  private readonly tapLatch = new Set<string>();
  onLockChange: (locked: boolean) => void = () => {};

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      if (this.allCodes.has(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) {
        this.pressedOnce.add(e.code);
        this.tapLatch.add(e.code);
      }
      this.down.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.down.delete(e.code));
    window.addEventListener("blur", () => {
      this.down.clear(); // never get stuck running (or firing) after alt-tab
      this.fireHeld = this.adsHeld = false;
    });
    document.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      // Browsers can report one bogus jump right after pointer lock (and headless test drivers do):
      // no human moves >400 px in a single event, so drop it rather than snap the view.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.yaw -= e.movementX * this.sensitivity * this.sensScale;
      this.pitch -= (this.invertY ? -1 : 1) * e.movementY * this.sensitivity * this.sensScale;
      this.lookDX += e.movementX;
      this.lookDY += e.movementY;
      const lim = Math.PI / 2 - 0.01;
      this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    });
    window.addEventListener("mousedown", (e) => {
      if (e.button === 0) this.fireHeld = this.fireLatch = true;
      if (e.button === 2) this.adsHeld = true;
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.fireHeld = false;
      if (e.button === 2) this.adsHeld = false;
    });
    window.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("wheel", () => {
      if (this.locked) this.slot = this.slot === 0 ? 1 : 0;
    });
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) {
        this.down.clear();
        this.fireHeld = this.adsHeld = false;
      }
      this.onLockChange(this.locked);
    });
  }

  requestLock(): void {
    // unadjustedMovement gives raw mouse input where supported; fall back silently.
    const req = this.canvas.requestPointerLock as (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
    try {
      const p = req.call(this.canvas, { unadjustedMovement: true });
      if (p && typeof (p as Promise<void>).catch === "function") {
        (p as Promise<void>).catch(() => {
          try {
            const p2 = this.canvas.requestPointerLock() as unknown;
            if (p2 && typeof (p2 as Promise<void>).catch === "function") (p2 as Promise<void>).catch(() => {});
          } catch {
            /* headless or denied: keyboard still works */
          }
        });
      }
    } catch {
      /* ignore */
    }
  }

  /** B9a: new key bindings (settings); a key held now is let go, so nothing sticks on. */
  setBindings(b: Record<Action, readonly string[]>): void {
    this.binds = b;
    this.allCodes = new Set(Object.values(b).flat());
    this.down.clear();
  }

  held(a: Action): boolean {
    return this.binds[a].some((c) => this.down.has(c));
  }

  private heldOrTapped(a: Action): boolean {
    return this.binds[a].some((c) => this.down.has(c) || this.tapLatch.has(c));
  }

  /** True once per key press. */
  pressed(a: Action): boolean {
    return this.binds[a].some((c) => this.pressedOnce.has(c));
  }

  endFrame(): void {
    if (this.pressed("primary")) this.slot = 0;
    if (this.pressed("secondary")) this.slot = 1;
    this.pressedOnce.clear();
    this.lookDX = this.lookDY = 0;
  }

  axes(): { moveX: number; moveZ: number } {
    return {
      moveX: (this.held("right") ? 1 : 0) - (this.held("left") ? 1 : 0),
      moveZ: (this.held("forward") ? 1 : 0) - (this.held("back") ? 1 : 0),
    };
  }

  buttons(): number {
    let b = 0;
    if (this.heldOrTapped("jump")) b |= BTN.JUMP;
    if (this.held("sprint")) b |= BTN.SPRINT;
    if (this.held("crouch")) b |= BTN.CROUCH;
    if (this.held("walk")) b |= BTN.WALK;
    if (this.fireHeld || this.fireLatch) b |= BTN_COMBAT.FIRE;
    this.fireLatch = false;
    if (this.adsHeld) b |= BTN_COMBAT.ADS;
    if (this.heldOrTapped("reload")) b |= BTN_COMBAT.RELOAD;
    if (this.heldOrTapped("cyclePrimary")) b |= BTN_COMBAT.CYCLE_PRIMARY;
    if (this.heldOrTapped("phantom")) b |= BTN_ABILITY.PHANTOM;
    if (this.heldOrTapped("scan")) b |= BTN_ABILITY.SCAN;
    if (this.held("interact")) b |= BTN_INTERACT; // held, not latched: a pickup is a 1.5 s hold
    this.tapLatch.clear();
    return b;
  }
}

