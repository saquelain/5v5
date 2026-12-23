// B9b: the training's HUD: the current step on the left (step n of 6, what to do, a tick when it's done) and the
// finish card. Built once; each update touches only what changed (LESSONS 45).
import { STEPS, type Tutorial } from "../game/tutorial";
import type { Action } from "../input/input";

export class TutorialHud {
  private readonly box: HTMLDivElement;
  private readonly end: HTMLDivElement;
  private key = "";

  constructor(root: HTMLElement, onPlay: () => void, onAgain: () => void) {
    this.box = document.createElement("div");
    this.box.className = "tut";
    this.box.innerHTML = `<div class="tn"></div><div class="tt"></div><div class="tx"></div><div class="tp" hidden></div>
      <ol class="td">${STEPS.map((s) => `<li>${s.title}</li>`).join("")}</ol><div class="tk">Esc: pause, skip a step or leave</div>`;
    this.end = document.createElement("div");
    this.end.className = "tutend";
    this.end.hidden = true;
    this.end.innerHTML = `<div class="panel"><div class="kicker">TRAINING</div><div class="rt">COMPLETE</div><div class="tsum"></div>
      <div class="tbtns"><button class="tplay">PLAY A MATCH</button><button class="tagain">TRAIN AGAIN</button></div></div>`;
    this.end.querySelector(".tplay")!.addEventListener("click", onPlay);
    this.end.querySelector(".tagain")!.addEventListener("click", onAgain);
    root.append(this.box, this.end);
  }

  /** B13a: shown on the finish card (the first finish gives XP once). */
  reward = "";

  get finishShown(): boolean {
    return !this.end.hidden;
  }

  /** Draw the training's state; `key` gives the player's own key names. */
  update(t: Tutorial, key: (a: Action) => string): void {
    const part = t.part;
    const k = `${t.index}|${t.doneAt >= 0}|${part ?? ""}|${t.finished}|${this.reward}|${STEPS.map((s) => s.text(key)).join()}`;
    if (k === this.key) return;
    const stepChanged = this.key.split("|")[0] !== String(t.index);
    this.key = k;
    if (t.finished) {
      this.box.hidden = true;
      this.end.hidden = false;
      const secs = Math.round((t.finishedAt - t.startedAt) / 1000);
      const skipped = t.skipped.size;
      this.end.querySelector(".tsum")!.textContent = `${STEPS.length - skipped} of ${STEPS.length} done in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}${skipped ? ` · ${skipped} skipped` : ""}. Bots hear everything you just did: in a match, every sound is a clue.${this.reward ? ` ${this.reward}` : ""}`;
      return;
    }
    const s = t.step!;
    this.box.hidden = false;
    this.box.querySelector(".tn")!.textContent = `STEP ${t.index + 1} OF ${STEPS.length}`;
    this.box.querySelector(".tt")!.textContent = s.title;
    this.box.querySelector(".tx")!.textContent = s.text(key);
    const tp = this.box.querySelector<HTMLElement>(".tp")!;
    tp.hidden = !part;
    tp.textContent = part ?? "";
    this.box.classList.toggle("ok", t.doneAt >= 0);
    this.box.querySelectorAll("li").forEach((li, i) => {
      li.className = i < t.index ? (t.skipped.has(i) ? "skip" : "pass") : i === t.index ? "now" : "";
    });
    if (stepChanged) {
      // a new step slides in (one-shot class on the persistent box)
      this.box.classList.remove("enter");
      void this.box.offsetWidth;
      this.box.classList.add("enter");
    }
  }
}
