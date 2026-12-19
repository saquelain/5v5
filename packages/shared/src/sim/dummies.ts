/** Practice targets for B2 (the range). Moving ones strafe on a triangle wave, deterministic by tick. */
export interface DummyDef {
  x: number;
  y: number;
  z: number;
  /** Optional strafe: to (bx, bz) and back over `period` seconds. */
  bx?: number;
  bz?: number;
  period?: number;
  crouched?: boolean;
}

export const PRACTICE_DUMMIES: DummyDef[] = [
  { x: -18, y: 0, z: -18 }, // Yard Alpha, ~9 m from spawn
  { x: -14, y: 0, z: -27 }, // Yard Alpha, ~12 m
  { x: -29, y: 0, z: -14.5, bx: -19, bz: -14.5, period: 4 }, // Yard Alpha, strafing
  { x: -21.5, y: 0, z: -23.6, crouched: true }, // behind the low cover wall
  { x: -4, y: 0, z: 6.3, bx: 4, bz: 6.3, period: 3 }, // Reactor floor, strafing
  { x: 5, y: 4.5, z: -10.5 }, // north catwalk
  { x: 8, y: 0, z: -29 }, // far end of the Checkpoint
  { x: -6, y: 4.5, z: -28 }, // Observation Deck
  { x: 25.5, y: 0, z: -5.5 }, // Server Room
];
