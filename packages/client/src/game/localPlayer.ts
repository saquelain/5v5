import { TICK_DT, stepMovement, type BoxGrid, type MoveState, type PlayerInput, type PlayerSnap } from "@echo/shared";

/**
 * Client-side prediction for the local player (TECH.md "Simulation").
 * Inputs are applied locally at once with the shared step function, sent to the authority,
 * and replayed on top of every authoritative snapshot (reconciliation by input seq).
 */
export class LocalPlayer {
  /** Predicted state after the latest input. */
  state: MoveState;
  /** State one tick earlier, for render interpolation. */
  prev: MoveState;
  private readonly pending: PlayerInput[] = [];
  private seq = 0;
  /** Distance of the last correction (m): should stay ~0 against a local worker. Shown in F3. */
  lastCorrection = 0;

  constructor(
    initial: MoveState,
    private readonly grid: BoxGrid,
  ) {
    this.state = { ...initial };
    this.prev = { ...initial };
  }

  /** Make the next input, predict it, and return it to send. */
  tick(moveX: number, moveZ: number, yaw: number, pitch: number, buttons: number): PlayerInput {
    const input: PlayerInput = { seq: ++this.seq, moveX, moveZ, yaw, pitch, buttons };
    this.prev = { ...this.state };
    stepMovement(this.state, input, this.grid, TICK_DT);
    this.pending.push(input);
    if (this.pending.length > 120) this.pending.shift(); // authority unreachable: don't grow forever
    return input;
  }

  reconcile(snap: PlayerSnap): void {
    while (this.pending.length > 0 && this.pending[0]!.seq <= snap.lastSeq) this.pending.shift();
    const replay: MoveState = { ...snap.move };
    for (const input of this.pending) stepMovement(replay, input, this.grid, TICK_DT);
    this.lastCorrection = Math.hypot(replay.x - this.state.x, replay.y - this.state.y, replay.z - this.state.z);
    // Keep render interpolation continuous: shift prev by the same correction.
    if (this.lastCorrection > 0) {
      this.prev.x += replay.x - this.state.x;
      this.prev.y += replay.y - this.state.y;
      this.prev.z += replay.z - this.state.z;
    }
    this.state = replay;
  }

  get pendingCount(): number {
    return this.pending.length;
  }
}
