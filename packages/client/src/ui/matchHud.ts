import { MATCH, type AwardKey, type MatchSnap } from "@echo/shared";

/** Squad display names and colours (CSS), in squad order. Original placeholder names. */
export const SQUAD_NAMES = ["TEAL", "EMBER", "VIOLET", "GOLD"];
export const SQUAD_CSS = ["#3ff2dc", "#ff7a3a", "#e04aff", "#ffd23f"];

export interface MarkerIn {
  kind: "core" | "terminal" | "next" | "mate" | "ping";
  label: string;
  /** Screen position (px), already clamped to the screen edge when off-screen. */
  x: number;
  y: number;
  dist: number;
}

/** B13a: the results' XP strip (unlocked: character names). */
export interface XpView {
  total: number;
  lines: { key: string; label: string; count: number; xp: number }[];
  before: { level: number; into: number; need: number };
  after: { level: number; into: number; need: number };
  unlocked: string[];
  /** B13b: the guns you killed with this match, and the day's three challenges after it. */
  mastery?: { name: string; gained: number; rank: number; up: boolean; into: number; need: number }[];
  daily?: { text: string; prog: number; target: number; xp: number; done: boolean; justDone: boolean }[];
}

export interface ResultRow {
  name: string;
  squad: number;
  score: number;
  kills: number;
  deaths: number;
  pickups: number;
  extractions: number;
  stopped: number;
  me: boolean;
}

/** One match-end award card (B6c). id < 0: nobody earned it. */
export interface AwardCard {
  key: AwardKey;
  name: string;
  squad: number;
  value: number;
  me: boolean;
}

/** Card text (original wording): title, what it's for, and the number line. */
const AWARD_TEXT: Record<AwardKey, { title: string; what: string; line: (v: number) => string }> = {
  mvp: { title: "MVP", what: "top match score", line: (v) => `${v} PTS` },
  sharpshooter: { title: "SHARPSHOOTER", what: "best accuracy, 15+ shots", line: (v) => `${Math.round(v * 100)}% ON TARGET` },
  ghost: { title: "GHOST STORY", what: "enemies fooled by phantoms", line: (v) => `${v} FOOLED` },
  courier: { title: "COURIER", what: "most cores picked up", line: (v) => `${v} ${v === 1 ? "CORE" : "CORES"}` },
  closer: { title: "CLOSER", what: "most extractions", line: (v) => `${v} EXTRACTED` },
  spoilsport: { title: "SPOILSPORT", what: "most carriers stopped", line: (v) => `${v} ${v === 1 ? "CARRIER" : "CARRIERS"} STOPPED` },
};

function fmtTime(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}

/**
 * BLACKSITE HUD (B6a, plain DOM): timer + squad scores, the objective line with the terminal warning,
 * pickup / upload bars, the hold-E prompt, objective markers, a short objective feed, and the results panel.
 */
export class MatchHud {
  private readonly bar = el("div", "mbar");
  private readonly obj = el("div", "mobj");
  private readonly prog = el("div", "mprog");
  private readonly prompt = el("div", "mprompt");
  private readonly feed = el("div", "mfeed");
  private readonly event = el("div", "mevent");
  private readonly marks = el("div", "marks");
  private readonly results = el("div", "results");
  private keys = { bar: "", obj: "", prog: "", prompt: "", results: "", event: "" };
  private eventKind = "";
  private readonly pool: HTMLDivElement[] = [];
  feedCount = 0;

  constructor(root: HTMLElement, onPlayAgain: () => void) {
    this.results.hidden = true;
    this.results.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest(".again")) onPlayAgain();
    });
    this.event.hidden = true;
    root.append(this.marks, this.bar, this.obj, this.event, this.prog, this.prompt, this.feed, this.results);
  }

  /** Hide everything (practice range: no match). */
  setVisible(v: boolean): void {
    for (const e of [this.bar, this.obj, this.prog, this.prompt, this.feed, this.marks]) e.hidden = !v;
    if (!v) this.setEvent(null);
  }

  setBar(m: MatchSnap, mySquad: number): void {
    const key = `${Math.ceil(m.timeLeft)}|${m.scores.join(",")}|${mySquad}`;
    if (key === this.keys.bar) return;
    this.keys.bar = key;
    const chip = (i: number): string => `<span class="sq ${i === mySquad ? "mine" : ""}" style="--c:${SQUAD_CSS[i]}">${m.scores[i]}</span>`;
    const half = Math.ceil(m.scores.length / 2);
    const left = m.scores.slice(0, half).map((_, i) => chip(i)).join("");
    const right = m.scores.slice(half).map((_, i) => chip(half + i)).join("");
    // the clock sits between the squads' chips; "first to 5" under it
    this.bar.innerHTML = `${left}<span class="clock ${m.timeLeft <= 60 ? "low" : ""}">${fmtTime(m.timeLeft)}<small>FIRST TO ${MATCH.scoreToWin}</small></span>${right}`;
  }

  /** The line under the scores: what to do now, and the terminal warning (GDD §3: 15 s before it moves). */
  setObjective(text: string, warn: string): void {
    const key = `${text}|${warn}`;
    if (key === this.keys.obj) return;
    this.keys.obj = key;
    this.obj.innerHTML = `<div class="t"></div><div class="w"></div>`;
    this.obj.querySelector(".t")!.textContent = text;
    this.obj.querySelector(".w")!.textContent = warn;
  }

  /**
   * Map-event banner (B6b) under the objective line: the event name with its countdown, and one line on what it means.
   * `alert` turns the second line red (you were just pinged by the Alarm Sweep). null = hidden.
   */
  setEvent(e: { kind: string; title: string; sub: string; warn: boolean; alert: boolean } | null): void {
    const key = e ? `${e.kind}|${e.title}|${e.sub}|${e.warn}|${e.alert}` : "";
    if (key === this.keys.event) return;
    this.keys.event = key;
    const wasShown = !this.event.hidden;
    this.event.hidden = !e;
    if (!e) return;
    // B16c: the banner drops in when it first appears and when the warning becomes the event (not every countdown tick)
    const enter = !wasShown || this.eventKind !== `${e.kind}|${e.warn}`;
    this.eventKind = `${e.kind}|${e.warn}`;
    this.event.className = `mevent ${e.kind} ${e.warn ? "warn" : ""} ${e.alert ? "hot" : ""}`; // not "alert": the menu's .alert rule would restyle it
    if (enter) {
      void this.event.offsetWidth;
      this.event.classList.add("enter");
    }
    this.event.innerHTML = `<div class="et"></div><div class="es"></div>`;
    this.event.querySelector(".et")!.textContent = e.title;
    this.event.querySelector(".es")!.textContent = e.sub;
  }

  get eventText(): string {
    return this.event.hidden ? "" : (this.event.textContent ?? "");
  }

  /** Progress bar under the crosshair: pickup or upload. null = hidden. */
  setProgress(p: { label: string; frac: number; bad: boolean } | null): void {
    const key = p ? `${p.label}|${p.frac.toFixed(2)}|${p.bad}` : "";
    if (key === this.keys.prog) return;
    this.keys.prog = key;
    this.prog.hidden = !p;
    if (!p) return;
    this.prog.className = `mprog ${p.bad ? "bad" : ""}`;
    this.prog.innerHTML = `<div class="l">${p.label}</div><div class="b"><i style="width:${(Math.min(1, p.frac) * 100).toFixed(0)}%"></i></div>`;
  }

  setPrompt(text: string): void {
    if (text === this.keys.prompt) return;
    this.keys.prompt = text;
    this.prompt.hidden = !text;
    this.prompt.innerHTML = text ? `<b>E</b> ${text}` : "";
  }

  setMarkers(list: MarkerIn[]): void {
    while (this.pool.length < list.length) {
      const d = el("div", "mk");
      d.innerHTML = `<i></i><span></span>`;
      this.marks.append(d);
      this.pool.push(d);
    }
    this.pool.forEach((d, i) => {
      const m = list[i];
      d.hidden = !m;
      if (!m) return;
      d.className = `mk ${m.kind}`;
      d.style.transform = `translate(${m.x.toFixed(0)}px, ${m.y.toFixed(0)}px)`;
      const text = `${m.label} ${Math.round(m.dist)}m`;
      const span = d.lastElementChild!;
      if (span.textContent !== text) span.textContent = text;
    });
  }

  get markerCount(): number {
    return this.pool.filter((d) => !d.hidden).length;
  }

  /** One objective message (pickup, drop, extraction, new core, terminal moved), 4 s. */
  addFeed(text: string, squad: number, mine: boolean): void {
    this.feedCount++;
    const row = el("div", mine ? "mine" : "");
    row.style.setProperty("--c", SQUAD_CSS[squad] ?? "#e8edf2");
    row.textContent = text;
    this.feed.append(row);
    while (this.feed.children.length > 3) this.feed.firstElementChild!.remove();
    setTimeout(() => row.remove(), 4000);
  }

  /** Match-end results. null = hidden. */
  setResults(r: { winner: number; mySquad: number; scores: number[]; rows: ResultRow[]; awards: AwardCard[]; xp?: XpView | null } | null): void {
    const key = r ? JSON.stringify(r) : "";
    if (key === this.keys.results) return;
    this.keys.results = key;
    this.results.hidden = !r;
    if (!r) return;
    const title = r.winner < 0 ? "DRAW" : r.winner === r.mySquad ? "YOUR SQUAD WINS" : `SQUAD ${SQUAD_NAMES[r.winner]} WINS`;
    const rows = [...r.rows].sort((a, b) => r.scores[b.squad]! - r.scores[a.squad]! || a.squad - b.squad || b.score - a.score || b.kills - a.kills);
    this.results.innerHTML = `
      <div class="panel">
        <div class="rt ${r.winner === r.mySquad ? "win" : ""}">${title}</div>
        <div class="rs">${r.scores.map((s, i) => `<span style="--c:${SQUAD_CSS[i]}">${SQUAD_NAMES[i]} ${s}</span>`).join("")}</div>
        ${r.xp ? `<div class="xpbox"></div>` : ""}
        <div class="awards"></div>
        <table><thead><tr><th></th><th>SCORE</th><th>K</th><th>D</th><th>CORES</th><th>EXTRACTED</th><th>STOPPED</th></tr></thead><tbody></tbody></table>
        <button class="play again">PLAY AGAIN</button>
      </div>`;
    const body = this.results.querySelector("tbody")!;
    rows.forEach((x, i) => {
      const tr = el("tr", x.me ? "me" : "");
      tr.style.animationDelay = `${1.0 + i * 0.04}s`; // B16c: rows follow the cards in
      tr.style.setProperty("--c", SQUAD_CSS[x.squad] ?? "#fff");
      const name = el("td", "n");
      name.textContent = x.name;
      tr.append(name);
      for (const v of [x.score, x.kills, x.deaths, x.pickups, x.extractions, x.stopped]) tr.append(Object.assign(document.createElement("td"), { textContent: String(v) }));
      body.append(tr);
    });
    if (r.xp) this.fillXp(this.results.querySelector<HTMLElement>(".xpbox")!, r.xp);
    // award cards: deal in one after another
    const cards = this.results.querySelector(".awards")!;
    r.awards.forEach((a, i) => {
      const t = AWARD_TEXT[a.key];
      const won = a.name !== "";
      const card = el("div", `card ${a.key} ${a.me ? "me" : ""} ${won ? "" : "none"}`);
      card.style.setProperty("--c", SQUAD_CSS[a.squad] ?? "#55606b");
      card.style.animationDelay = `${0.25 + i * 0.12}s`;
      card.innerHTML = `<div class="at"></div><div class="aw"></div><div class="an"></div><div class="av"></div>`;
      card.querySelector(".at")!.textContent = t.title;
      card.querySelector(".aw")!.textContent = t.what;
      card.querySelector(".an")!.textContent = won ? (a.me ? `YOU · ${a.name}` : a.name) : "NOBODY";
      card.querySelector(".av")!.textContent = won ? t.line(a.value) : "—";
      cards.append(card);
    });
  }

  /** B13a: what the match gave: the total, its lines, the level bar filling, and any character it opened. */
  private fillXp(box: HTMLElement, x: XpView): void {
    const up = x.after.level > x.before.level;
    const pct = (v: { into: number; need: number }): string => `${Math.round((100 * v.into) / v.need)}%`;
    box.innerHTML = `<div class="xt"></div><div class="xl"></div><div class="xb"><span class="lv"></span><i><b></b></i><span class="xn"></span></div>${x.unlocked.length ? `<div class="xu"></div>` : ""}`;
    box.querySelector(".xt")!.textContent = `+${x.total} XP`;
    // B13b: rank-ups and challenges fold into one total each (the lines under the bar name them)
    const sum = (k: string): number => x.lines.filter((l) => l.key === k).reduce((t, l) => t + l.xp, 0);
    const shown = x.lines.filter((l) => l.key !== "mastery" && l.key !== "challenge").map((l) => `${l.label}${l.count > 1 ? ` ×${l.count}` : ""} +${l.xp}`);
    if (sum("mastery")) shown.push(`MASTERY +${sum("mastery")}`);
    if (sum("challenge")) shown.push(`CHALLENGES +${sum("challenge")}`);
    box.querySelector(".xl")!.textContent = shown.join(" · ");
    const lv = box.querySelector(".lv")!;
    lv.textContent = up ? `LEVEL UP · ${x.after.level}` : `LEVEL ${x.after.level}`;
    lv.classList.toggle("up", up);
    const bar = box.querySelector<HTMLElement>("i b")!;
    bar.style.setProperty("--from", up ? "0%" : pct(x.before));
    bar.style.setProperty("--to", pct(x.after));
    box.querySelector(".xn")!.textContent = `${x.after.into} / ${x.after.need}`;
    const u = box.querySelector(".xu");
    if (u) u.textContent = `UNLOCKED: ${x.unlocked.join(", ")} · PICK ${x.unlocked.length > 1 ? "THEM" : "IT"} ON THE MENU`;
    // B13b: mastery per gun used, then the day's challenges as chips
    const roman = ["—", "I", "II", "III", "IV", "V"];
    if (x.mastery?.length) {
      const m = document.createElement("div");
      m.className = "xm";
      m.textContent = x.mastery.map((g) => `${g.name} ${g.up ? "RANK UP · " : ""}MASTERY ${roman[g.rank]} +${g.gained}${g.need ? ` (${g.into}/${g.need})` : " (MAX)"}`).join("  ·  ");
      box.append(m);
    }
    if (x.daily?.length) {
      const d = document.createElement("div");
      d.className = "xc";
      for (const c of x.daily) {
        const chip = document.createElement("span");
        chip.className = `${c.done ? "done" : ""} ${c.justDone ? "now" : ""}`;
        chip.textContent = `${c.done ? "✓ " : ""}${c.text} ${Math.min(c.prog, c.target)}/${c.target}`;
        d.append(chip);
      }
      box.append(d);
    }
  }

  get xpText(): string {
    return this.results.querySelector(".xpbox")?.textContent ?? "";
  }

  get awardsText(): string[] {
    return [...this.results.querySelectorAll(".awards .card")].map((c) => [...c.children].map((x) => x.textContent).join(" | "));
  }

  get resultsVisible(): boolean {
    return !this.results.hidden;
  }
}
