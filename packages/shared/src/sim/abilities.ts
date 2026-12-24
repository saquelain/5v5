import { CHARACTERS, GHOST, PHANTOM, SCAN, SPECTRE, TICK_RATE, WRAITH, type CharacterId, type SoundKind, type WeaponId } from "../constants.js";

/** A sound made during one tick, kept so a phantom can make it again (GDD §4.2: "movement and gunshots"). */
export interface RecordedSound {
  kind: SoundKind;
  x: number;
  y: number;
  z: number;
  quiet: boolean;
  weapon: WeaponId | null;
  /** Shots: the first ray's direction, for the phantom's tracer. */
  dir: [number, number, number] | null;
}

/** One tick of a player's history. */
export interface PoseSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouched: boolean;
  carrying: boolean;
  /** B16i: mid-slide (a phantom replays the slide too). */
  sliding: boolean;
  sounds: RecordedSound[];
}

/** Fixed-size ring buffer: push is O(1), the oldest sample falls out when full. */
export class RingBuffer<T> {
  private readonly buf: (T | undefined)[];
  private head = 0; // next write slot
  size = 0;

  constructor(readonly capacity: number) {
    this.buf = new Array<T | undefined>(capacity);
  }

  push(v: T): void {
    this.buf[this.head] = v;
    this.head = (this.head + 1) % this.capacity;
    if (this.size < this.capacity) this.size++;
  }

  /** Oldest first. */
  toArray(): T[] {
    const out: T[] = [];
    const start = (this.head - this.size + this.capacity) % this.capacity;
    for (let i = 0; i < this.size; i++) out.push(this.buf[(start + i) % this.capacity]!);
    return out;
  }

  clear(): void {
    this.buf.fill(undefined);
    this.head = 0;
    this.size = 0;
  }
}

export const PHANTOM_SAMPLES = PHANTOM.seconds * TICK_RATE;

/** Per-player ability state. */
export interface Abilities {
  /** B10a: whose kit this is (the Q and F slots follow from it). */
  character: CharacterId;
  phantomCharges: number;
  /** Seconds until the next phantom charge (0 when full). */
  phantomRecharge: number;
  /** The F slot's charges and recharge: Scan Pulse, Wide Scan or (WRAITH) Silent Run. */
  scanCharges: number;
  scanRecharge: number;
  /** Seconds of Scan Pulse left (0 = not scanning). */
  scanT: number;
  /** B10a WRAITH: seconds of Silent Run left (0 = off). */
  silentT: number;
  /** B10a GHOST: the id of your Long Phantom that can still peel away (0 = none). */
  peelable: number;
  /** Buttons of the last applied input, for press edges. */
  prevButtons: number;
  history: RingBuffer<PoseSample>;
  /** Sounds made during the current tick (moved into the next history sample). */
  tickSounds: RecordedSound[];
}

/** Seconds of history a character's phantom replays. */
export function phantomSeconds(c: CharacterId): number {
  return CHARACTERS[c].q === "longPhantom" ? GHOST.seconds : PHANTOM.seconds;
}

/** The F slot's charges and recharge time. */
export function fSlot(c: CharacterId): { charges: number; recharge: number } {
  return CHARACTERS[c].f === "silentRun" ? WRAITH : SCAN;
}

/** Scan Pulse radius for a character (SPECTRE's is wider; WRAITH has none). */
export function scanRadius(c: CharacterId): number {
  const f = CHARACTERS[c].f;
  return f === "wideScan" ? SPECTRE.radius : f === "scan" ? SCAN.radius : 0;
}

export function newAbilities(character: CharacterId = "operative"): Abilities {
  return {
    character,
    phantomCharges: PHANTOM.charges,
    phantomRecharge: 0,
    scanCharges: fSlot(character).charges,
    scanRecharge: 0,
    scanT: 0,
    silentT: 0,
    peelable: 0,
    prevButtons: 0,
    history: new RingBuffer<PoseSample>(phantomSeconds(character) * TICK_RATE),
    tickSounds: [],
  };
}

/** Charges refill one at a time. Returns [charges, recharge] after `dt`. */
function refill(charges: number, recharge: number, max: number, time: number, dt: number): [number, number] {
  if (charges >= max) return [max, 0];
  recharge -= dt;
  if (recharge <= 1e-9) {
    charges++;
    recharge = charges < max ? recharge + time : 0;
  }
  return [charges, recharge];
}

export function stepAbilities(a: Abilities, dt: number): void {
  [a.phantomCharges, a.phantomRecharge] = refill(a.phantomCharges, a.phantomRecharge, PHANTOM.charges, PHANTOM.recharge, dt);
  const f = fSlot(a.character);
  [a.scanCharges, a.scanRecharge] = refill(a.scanCharges, a.scanRecharge, f.charges, f.recharge, dt);
  a.scanT = Math.max(0, a.scanT - dt);
  a.silentT = Math.max(0, a.silentT - dt);
}

/** Spend a phantom charge; the recharge timer starts if it wasn't running. */
export function usePhantomCharge(a: Abilities): boolean {
  if (a.phantomCharges <= 0) return false;
  if (a.phantomCharges === PHANTOM.charges) a.phantomRecharge = PHANTOM.recharge;
  a.phantomCharges--;
  return true;
}

/** Spend the F slot: a Scan Pulse (SCAN.duration) or, for WRAITH, Silent Run (WRAITH.duration). */
export function useScanCharge(a: Abilities): boolean {
  if (a.scanCharges <= 0) return false;
  const f = fSlot(a.character);
  if (a.scanCharges === f.charges) a.scanRecharge = f.recharge;
  a.scanCharges--;
  if (CHARACTERS[a.character].f === "silentRun") a.silentT = WRAITH.duration;
  else a.scanT = SCAN.duration;
  return true;
}

/**
 * A phantom: plays back its owner's recorded history, one sample per tick, then is gone.
 * Never reacts, deals no damage, bullets pass through it (with a ripple).
 */
export interface Phantom {
  id: number;
  owner: number;
  squad: number;
  /** B10c: the owner's character when it was made: it wears that look (a phantom must pass for its owner). */
  character: CharacterId;
  samples: PoseSample[];
  /** Index of the sample shown this tick. */
  i: number;
  /**
   * B10a GHOST: peeled away from the recorded path: from here on it is driven by the movement code, walking
   * straight on (steps and all) until its samples would have run out. Never sent: enemies can't tell.
   */
  peel?: { move: import("./movement.js").MoveState; steps: import("./sound.js").StepTracker; seq: number };
  alive: true;
  move: { x: number; y: number; z: number; yaw: number; pitch: number; crouched: boolean; carrying: boolean; sliding: boolean };
}
