import { MATCH, type MatchSnap } from "@echo/shared";
import { SQUAD_CSS, SQUAD_NAMES } from "./matchHud";

export interface BoardRow {
  id: number;
  name: string;
  squad: number;
  score: number;
  kills: number;
  deaths: number;
  pickups: number;
  extractions: number;
  stopped: number;
  alive: boolean;
  me: boolean;
}

/**
 * Hold-Tab scoreboard (B6c, plain DOM): squads in standing order (most extractions first), each with its players
 * by match score. Kills and deaths are shown: the killfeed already tells everyone who died, so the board leaks
 * nothing new (Squad hides K/D for that reason, but it has no killfeed).
 */
export class Scoreboard {
  private readonly root = document.createElement("div");
  private key = "";

  /** B14a: the map's short name heads the board ("THE BLACKSITE" → "BLACKSITE"). */
  private readonly mapName: string;

  constructor(parent: HTMLElement, mapName = "THE BLACKSITE") {
    this.mapName = mapName.replace(/^THE /, "");
    this.root.className = "board";
    this.root.hidden = true;
    parent.append(this.root);
  }

  set(m: MatchSnap | null, rows: BoardRow[], mySquad: number): void {
    if (!m) {
      this.root.hidden = true;
      this.key = "";
      return;
    }
    const key = JSON.stringify([Math.ceil(m.timeLeft), m.scores, rows]);
    this.root.hidden = false;
    if (key === this.key) return;
    this.key = key;
    const squads = m.scores.map((s, i) => i).sort((a, b) => m.scores[b]! - m.scores[a]! || a - b);
    const t = Math.max(0, Math.ceil(m.timeLeft));
    const head = `<div class="bh"><span>${this.mapName} · FIRST TO ${MATCH.scoreToWin}</span><span>${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}</span></div>`;
    const cols = `<tr><th></th><th>SCORE</th><th>K</th><th>D</th><th>CORES</th><th>EXTRACTED</th><th>STOPPED</th></tr>`;
    let body = "";
    for (const sq of squads) {
      const mine = sq === mySquad ? " mine" : "";
      body += `<tbody class="sq${mine}" style="--c:${SQUAD_CSS[sq]}"><tr class="sqh"><td colspan="7">${SQUAD_NAMES[sq]} <b>${m.scores[sq]}</b></td></tr>`;
      for (const r of rows.filter((x) => x.squad === sq).sort((a, b) => b.score - a.score || b.kills - a.kills || a.id - b.id)) {
        body += `<tr class="${r.me ? "me" : ""} ${r.alive ? "" : "dead"}"><td class="n" data-id="${r.id}"></td><td>${r.score}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${r.pickups}</td><td>${r.extractions}</td><td>${r.stopped}</td></tr>`;
      }
      body += "</tbody>";
    }
    this.root.innerHTML = `${head}<table><thead>${cols}</thead>${body}</table>`;
    // names are user text: set them as text, never as HTML
    for (const td of this.root.querySelectorAll<HTMLTableCellElement>("td.n")) {
      const r = rows.find((x) => x.id === Number(td.dataset.id))!;
      td.textContent = r.alive ? r.name : `${r.name} · DEAD`;
    }
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  get rowCount(): number {
    return this.root.querySelectorAll("td.n").length;
  }

  /** Names top to bottom, for the smoke test. */
  get order(): string[] {
    return [...this.root.querySelectorAll("td.n")].map((td) => td.textContent ?? "");
  }
}
