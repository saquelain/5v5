import { BTN } from "@echo/shared";

/** Default bindings (KeyboardEvent.code). Rebinding UI comes in B9. Ctrl is avoided: Ctrl+W closes the tab. */
export const BINDINGS = {
  forward: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  jump: ["Space"],
  sprint: ["ShiftLeft", "ShiftRight"],
  crouch: ["KeyC"],
  walk: ["KeyZ"],
  debug: ["F3"],
} as const;

type Action = keyof typeof BINDINGS;

export class Input {
  yaw = 0;
  pitch = 0;
  sensitivity = 0.0022; // radians per pixel
  locked = false;
  private readonly down = new Set<string>();
  private readonly pressedOnce = new Set<string>();
  onLockChange: (locked: boolean) => void = () => {};

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      if (isBound(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) this.pressedOnce.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.down.delete(e.code));
    window.addEventListener("blur", () => this.down.clear()); // never get stuck running after alt-tab
    document.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch -= e.movementY * this.sensitivity;
      const lim = Math.PI / 2 - 0.01;
      this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    });
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.down.clear();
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

  held(a: Action): boolean {
    return BINDINGS[a].some((c) => this.down.has(c));
  }

  /** True once per key press. */
  pressed(a: Action): boolean {
    const hit = BINDINGS[a].some((c) => this.pressedOnce.has(c));
    return hit;
  }

  endFrame(): void {
    this.pressedOnce.clear();
  }

  axes(): { moveX: number; moveZ: number } {
    return {
      moveX: (this.held("right") ? 1 : 0) - (this.held("left") ? 1 : 0),
      moveZ: (this.held("forward") ? 1 : 0) - (this.held("back") ? 1 : 0),
    };
  }

  buttons(): number {
    let b = 0;
    if (this.held("jump")) b |= BTN.JUMP;
    if (this.held("sprint")) b |= BTN.SPRINT;
    if (this.held("crouch")) b |= BTN.CROUCH;
    if (this.held("walk")) b |= BTN.WALK;
    return b;
  }
}

const ALL_CODES = new Set<string>(Object.values(BINDINGS).flat());
function isBound(code: string): boolean {
  return ALL_CODES.has(code);
}
