import { LAND_SPEED, footstep, newStepTracker, stepPlayer, type StepTracker, type BoxGrid, type GunState, type MoveState, type OwnSnap, type PlayerInput, type Shot } from "@echo/shared";

/** The local player's own snapshot: public move + the private part only its owner gets (B7a). */
export interface SelfSnap {
  move: MoveState;
  own: OwnSnap;
}

/** Things the local player did this tick that the client turns into sound/animation (never on replay). */
export interface TickFx {
  shots: Shot[];
  dry: boolean;
  reloadStart: boolean;
  ammoIn: boolean; // a magazine or shell went in
  switched: boolean;
  /** Own footstep this tick (the same shared detection the authority runs). */
  step: "loud" | "quiet" | null;
  land: boolean;
}

/**
 * Client-side prediction for the local player (TECH.md "Simulation").
 * Inputs are applied locally at once with the shared step function, sent to the authority,
 * and replayed on top of every authoritative snapshot (reconciliation by input seq).
 */
export class LocalPlayer {
  move: MoveState;
  gun: GunState;
  /** State one tick earlier, for render interpolation. */
  prev: MoveState;
  prevGun: GunState;
  private readonly pending: PlayerInput[] = [];
  private seq = 0;
  private readonly steps: StepTracker = newStepTracker();
  /** Distance of the last correction (m): should stay ~0 against a local worker. Shown in F3. */
  lastCorrection = 0;

  constructor(
    snap: SelfSnap,
    private readonly grid: BoxGrid,
    private readonly id: number,
  ) {
    this.move = { ...snap.move };
    this.gun = structuredClone(snap.own.gun);
    this.prev = { ...snap.move };
    this.prevGun = structuredClone(snap.own.gun);
  }

  /**
   * Make the next input, predict it, and return it to send plus what happened. `view` is the server tick the
   * others are drawn at right now (B8a): the authority judges this input's shots against that moment.
   */
  tick(moveX: number, moveZ: number, yaw: number, pitch: number, buttons: number, slot: number, view?: number): { input: PlayerInput; fx: TickFx } {
    const input: PlayerInput = { seq: ++this.seq, moveX, moveZ, yaw, pitch, buttons, slot, ...(view !== undefined ? { view } : {}) };
    this.prev = { ...this.move };
    this.prevGun = structuredClone(this.gun);
    const before = this.prevGun;
    const fallSpeed = -this.prev.vy;
    const shots = stepPlayer(this.move, this.gun, input, this.grid, this.id);
    const step = footstep(this.steps, this.prev, this.move);
    const land = !this.prev.onGround && this.move.onGround && fallSpeed > LAND_SPEED;
    const g = this.gun;
    const s = g.slot;
    const fx: TickFx = {
      shots,
      dry: (buttons & 16) !== 0 && (before.prevButtons & 16) === 0 && before.mag[before.slot] === 0 && this.move.slide === 0, // B16i: the gun is down mid-slide
      reloadStart: before.reload === 0 && g.reload > 0 && before.slot === s,
      ammoIn: before.slot === s && g.mag[s] > before.mag[s] && shots.length === 0,
      switched: before.slot !== s || before.loadout[0] !== g.loadout[0],
      step,
      land,
    };
    this.pending.push(input);
    if (this.pending.length > 120) this.pending.shift(); // authority unreachable: don't grow forever
    return { input, fx };
  }

  reconcile(snap: SelfSnap): void {
    while (this.pending.length > 0 && this.pending[0]!.seq <= snap.own.lastSeq) this.pending.shift();
    const move: MoveState = { ...snap.move };
    const gun: GunState = structuredClone(snap.own.gun);
    for (const input of this.pending) stepPlayer(move, gun, input, this.grid, this.id);
    this.lastCorrection = Math.hypot(move.x - this.move.x, move.y - this.move.y, move.z - this.move.z);
    // Keep render interpolation continuous: shift prev by the same correction.
    if (this.lastCorrection > 0) {
      this.prev.x += move.x - this.move.x;
      this.prev.y += move.y - this.move.y;
      this.prev.z += move.z - this.move.z;
    }
    this.move = move;
    this.gun = gun;
  }

  /** Respawn (or any teleport): take the authority's state as is, drop pending inputs, no interpolation across the map. */
  reset(snap: SelfSnap): void {
    this.pending.length = 0;
    Object.assign(this.steps, newStepTracker());
    this.move = { ...snap.move };
    this.gun = structuredClone(snap.own.gun);
    this.prev = { ...snap.move };
    this.prevGun = structuredClone(snap.own.gun);
    this.lastCorrection = 0;
  }

  get pendingCount(): number {
    return this.pending.length;
  }
}
