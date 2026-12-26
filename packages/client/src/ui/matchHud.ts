import type { AwardKey, MatchSnap } from "@echo/shared";

/** Team names and colours (CSS), in team order (R1: team 0 wears blue, team 1 tan). */
export const SQUAD_NAMES = ["BLUE", "TAN"];
export const SQUAD_CSS = ["#4aa3ff", "#e0a96a"];

/** B13a: the results' XP strip. */
export interface XpView {
  total: number;
  lines: { key: string; label: string; count: number; xp: number }[];
  before: { level: number; into: number; need: number };
  after: { level: number; into: number; need: number };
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
  headhunter: { title: "HEADHUNTER", what: "most headshot kills", line: (v) => `${v} ${v === 1 ? "HEADSHOT" : "HEADSHOTS"}` },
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
 * Team deathmatch HUD (R1, plain DOM; R2 restyles it): the two team scores round the clock and the kill target,
 * a short match feed (overtime), and the results panel.
 */
export class MatchHud {
  private readonly bar = el("div", "mbar");
  private readonly feed = el("div", "mfeed");
  private readonly results = el("div", "results");
  private keys = { bar: "", results: "" };
  feedCount = 0;

  constructor(root: HTMLElement, onPlayAgain: () => void) {
    this.results.hidden = true;
    this.results.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest(".again")) onPlayAgain();
    });
    root.append(this.bar, this.feed, this.results);
  }

  /** Hide everything (practice range: no match). */
  setVisible(v: boolean): void {
    for (const e of [this.bar, this.feed]) e.hidden = !v;
  }

  /** Blue's kills, the clock (with the target under it, or OVERTIME), tan's kills; your team's chip is marked. */
  setBar(m: MatchSnap, mySquad: number): void {
    const key = `${Math.ceil(m.timeLeft)}|${m.scores.join(",")}|${mySquad}|${m.target}|${m.overtime}`;
    if (key === this.keys.bar) return;
    this.keys.bar = key;
    const chip = (i: number): string => `<span class="sq ${i === mySquad ? "mine" : ""}" style="--c:${SQUAD_CSS[i]}">${m.scores[i]}</span>`;
    const sub = m.overtime ? "OVERTIME · NEXT KILL WINS" : `FIRST TO ${m.target}`;
    this.bar.innerHTML = `${chip(0)}<span class="clock ${m.timeLeft <= 60 ? "low" : ""}">${fmtTime(m.timeLeft)}<small>${sub}</small></span>${chip(1)}`;
  }

  get barText(): string {
    return this.bar.textContent ?? "";
  }

  /** One match message (overtime), 4 s. */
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
    const title = r.winner < 0 ? "DRAW" : r.winner === r.mySquad ? "YOUR TEAM WINS" : `${SQUAD_NAMES[r.winner]} WINS`;
    const rows = [...r.rows].sort((a, b) => r.scores[b.squad]! - r.scores[a.squad]! || a.squad - b.squad || b.score - a.score || b.kills - a.kills);
    this.results.innerHTML = `
      <div class="panel">
        <div class="rt ${r.winner === r.mySquad ? "win" : ""}">${title}</div>
        <div class="rs">${r.scores.map((s, i) => `<span style="--c:${SQUAD_CSS[i]}">${SQUAD_NAMES[i]} ${s}</span>`).join("")}</div>
        ${r.xp ? `<div class="xpbox"></div>` : ""}
        <div class="awards"></div>
        <table><thead><tr><th></th><th>SCORE</th><th>K</th><th>D</th></tr></thead><tbody></tbody></table>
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
      for (const v of [x.score, x.kills, x.deaths]) tr.append(Object.assign(document.createElement("td"), { textContent: String(v) }));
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

  /** B13a: what the match gave: the total, its lines, and the level bar filling. */
  private fillXp(box: HTMLElement, x: XpView): void {
    const up = x.after.level > x.before.level;
    const pct = (v: { into: number; need: number }): string => `${Math.round((100 * v.into) / v.need)}%`;
    box.innerHTML = `<div class="xt"></div><div class="xl"></div><div class="xb"><span class="lv"></span><i><b></b></i><span class="xn"></span></div>`;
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
