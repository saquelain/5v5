import { MAX_INPUTS_PER_TICK, TICK_DT } from "../constants.js";
import { BoxGrid } from "../math/aabb.js";
import type { GameMap } from "../map/types.js";
import { newMoveState, stepMovement, type MoveState, type PlayerInput } from "./movement.js";

export interface SimPlayer {
  id: number;
  name: string;
  squad: number;
  isBot: boolean;
  move: MoveState;
  /** Last input seq applied: the client reconciles from here. */
  lastSeq: number;
  inputs: PlayerInput[];
}

/**
 * The one authoritative simulation (TECH.md). Runs in a Web Worker offline and in Node online.
 * No DOM, no Node APIs, no wall-clock time: the host calls step() at TICK_RATE.
 */
export class World {
  readonly grid: BoxGrid;
  tick = 0;
  readonly players = new Map<number, SimPlayer>();
  private nextId = 1;

  constructor(readonly map: GameMap) {
    this.grid = new BoxGrid(map.boxes);
  }

  addPlayer(name: string, squad: number, isBot = false): SimPlayer {
    const id = this.nextId++;
    const squadSpawns = this.map.spawns[squad % this.map.spawns.length]!;
    const sp = squadSpawns[(id - 1) % squadSpawns.length]!;
    const p: SimPlayer = { id, name, squad, isBot, move: newMoveState(sp.x, sp.y, sp.z, sp.yaw ?? 0), lastSeq: 0, inputs: [] };
    this.players.set(id, p);
    return p;
  }

  removePlayer(id: number): void {
    this.players.delete(id);
  }

  queueInput(id: number, input: PlayerInput): void {
    const p = this.players.get(id);
    if (!p || input.seq <= p.lastSeq) return;
    p.inputs.push(input);
  }

  step(): void {
    for (const p of this.players.values()) {
      // Each input is exactly one movement step (same as the client's prediction).
      // A capped number per tick stops input flooding; a backlog carries over.
      let n = 0;
      while (p.inputs.length > 0 && n < MAX_INPUTS_PER_TICK) {
        const input = p.inputs.shift()!;
        if (input.seq <= p.lastSeq) continue;
        stepMovement(p.move, input, this.grid, TICK_DT);
        p.lastSeq = input.seq;
        n++;
      }
    }
    this.tick++;
  }
}
