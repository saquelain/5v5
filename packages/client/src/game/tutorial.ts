// B9b: the 90-second training run. Pure (no DOM): the steps, what finishes each, and the progress. main.ts feeds
// it counters from the game (facts) every frame; ui/tutorialHud.ts draws it. The world is the practice range plus a
// match's cores and terminal, no bots and no map event (sim.worker.ts, mode "tutorial").
import type { Action } from "../input/input";

export const TUTORIAL = {
  /** A match seed whose route spawn → nearest core → terminal is short: 48 m on the nav graph (tests check it). */
  seed: 41,
  /** Metres walked that finish the first step, part of it sprinting. */
  moveM: 10,
  sprintM: 3,
  /** Metres walked quietly (walk key or crouched) that finish the QUIET step. */
  quietM: 4,
  /** A finished step shows its tick this long before the next one. */
  tickMs: 900,
  storageKey: "echo.tutorial",
};

/** What the game has counted so far (totals since the training began; each step looks at the change). */
export interface TutFacts {
  walked: number;
  sprinted: number;
  dummyHits: number;
  /** Metres moved quietly (walking or crouched: footsteps heard only 4 m away). */
  quiet: number;
  phantoms: number;
  scans: number;
  carrying: boolean;
  extractions: number;
}

export interface TutStep {
  id: "move" | "shoot" | "quiet" | "phantom" | "scan" | "core";
  title: string;
  /** The instruction; `{key}` names the player's own binding. */
  text: (key: (a: Action) => string) => string;
  /** Finished, given the facts now and at the step's start. */
  done: (now: TutFacts, start: TutFacts) => boolean;
  /** A second line while the step is partly done (the core step: carrying). */
  part?: (now: TutFacts, start: TutFacts) => string | null;
}

export const STEPS: readonly TutStep[] = [
  {
    id: "move",
    title: "MOVE",
    text: (k) => `Walk with ${k("forward")}${k("left")}${k("back")}${k("right")}, hold ${k("sprint")} to sprint, ${k("jump")} to jump.`,
    done: (n, s) => n.walked - s.walked >= TUTORIAL.moveM && n.sprinted - s.sprinted >= TUTORIAL.sprintM,
  },
  {
    id: "shoot",
    title: "SHOOT",
    text: () => "Hit an orange practice dummy. Right mouse aims down the sights.",
    done: (n, s) => n.dummyHits > s.dummyHits,
  },
  {
    id: "quiet",
    title: "MOVE QUIETLY",
    text: (k) => `Running footsteps carry 18 m: enemies hear you coming. Hold ${k("walk")} (walk) or ${k("crouch")} and move: quiet steps carry only 4 m.`,
    done: (n, s) => n.quiet - s.quiet >= TUTORIAL.quietM,
  },
  {
    id: "phantom",
    title: "PHANTOM",
    text: (k) => `Press ${k("phantom")}: a Phantom replays your last 6 s of movement. Enemies can't tell it from you.`,
    done: (n, s) => n.phantoms > s.phantoms,
  },
  {
    id: "scan",
    title: "SCAN PULSE",
    text: (k) => `Press ${k("scan")}: a Scan Pulse marks phantoms and real running footsteps within 20 m, so you can see through a fake.`,
    done: (n, s) => n.scans > s.scans,
  },
  {
    id: "core",
    title: "EXTRACT A CORE",
    text: (k) => `Find a Data Core (the white marker), hold ${k("interact")} on it, then carry it to the amber terminal and stay 4 s.`,
    done: (n, s) => n.extractions > s.extractions,
    part: (n) => (n.carrying ? "You have the core: get to the amber terminal. It hums, so others can hear you carry it." : null),
  },
];

export const ZERO_FACTS: TutFacts = { walked: 0, sprinted: 0, dummyHits: 0, quiet: 0, phantoms: 0, scans: 0, carrying: false, extractions: 0 };

/** The training's progress. `update` once per frame with the latest facts. */
export class Tutorial {
  /** Index of the current step; STEPS.length when finished. */
  index = 0;
  /** Steps the player skipped (they still count as passed). */
  readonly skipped = new Set<number>();
  private start: TutFacts = ZERO_FACTS;
  private last: TutFacts = ZERO_FACTS;
  /** When the current step was finished (the tick shows until tickMs later), or -1. */
  doneAt = -1;
  startedAt = -1;
  finishedAt = -1;

  get finished(): boolean {
    return this.index >= STEPS.length;
  }

  get step(): TutStep | null {
    return STEPS[this.index] ?? null;
  }

  /** Feed the facts at time `now` (ms). Returns true on the frame a step finishes. */
  update(f: TutFacts, now: number): boolean {
    this.last = f;
    if (this.startedAt < 0) {
      this.startedAt = now;
      this.start = f;
    }
    if (this.finished) return false;
    if (this.doneAt >= 0) {
      if (now - this.doneAt >= TUTORIAL.tickMs) this.advance(now);
      return false;
    }
    if (this.step!.done(f, this.start)) {
      this.doneAt = now;
      return true;
    }
    return false;
  }

  /** Skip the current step (it counts as passed). */
  skip(now: number): void {
    if (this.finished) return;
    this.skipped.add(this.index);
    this.advance(now);
  }

  /** The second line for the current step, if any. */
  get part(): string | null {
    return this.step?.part?.(this.last, this.start) ?? null;
  }

  private advance(now: number): void {
    this.index++;
    this.doneAt = -1;
    this.start = this.last; // the next step counts from here: doing it early doesn't finish it
    if (this.finished) this.finishedAt = now;
  }
}

/** Whether this browser finished (or skipped) the training once; the menu stops offering it then. */
export function tutorialSeen(storage: Pick<Storage, "getItem"> | null): boolean {
  try {
    return storage?.getItem(TUTORIAL.storageKey) === "done";
  } catch {
    return false;
  }
}

export function markTutorialSeen(storage: Pick<Storage, "setItem"> | null): void {
  try {
    storage?.setItem(TUTORIAL.storageKey, "done");
  } catch {
    /* not remembered */
  }
}

/** The training's address: this page in tutorial mode, offline (no server, room or match settings). */
export function tutorialUrl(href: string, on: boolean): string {
  const u = new URL(href);
  for (const k of ["mode", "server", "online", "room", "event", "bots", "lag", "jitter", "loss"]) u.searchParams.delete(k);
  if (on) u.searchParams.set("mode", "tutorial");
  return u.href;
}
