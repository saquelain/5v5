/** Plain-DOM HUD (no framework: small download, fast). */
export class Hud {
  readonly root: HTMLDivElement;
  private readonly overlay: HTMLDivElement;
  private readonly debug: HTMLPreElement;
  private readonly zone: HTMLDivElement;
  private zoneText = "";
  private readonly ammo: HTMLDivElement;
  private readonly hitmarker: HTMLDivElement;
  private readonly cross: HTMLDivElement;
  private readonly status: HTMLDivElement;
  private lastAmmoKey = "";
  private readonly health: HTMLDivElement;
  private lastHealthKey = "";
  private readonly killfeed: HTMLDivElement;
  private readonly dmgdir: HTMLDivElement;
  private readonly hurt: HTMLDivElement;
  private readonly death: HTMLDivElement;
  private readonly ring: HTMLDivElement;
  private readonly abil: HTMLDivElement;
  private lastAbilKey = "";
  private lastDeathKey = "";
  debugVisible = false;
  private readonly ping: HTMLDivElement;
  private readonly netwarn: HTMLDivElement;

  constructor(parent: HTMLElement, onPlay: () => void) {
    this.root = el("div", "hud");
    this.root.innerHTML = `<div class="crosshair"><i></i><i></i><i></i><i></i><b></b></div><div class="hitmarker"><i></i><i></i><i></i><i></i></div>`;
    this.cross = this.root.querySelector(".crosshair")!;
    this.hitmarker = this.root.querySelector(".hitmarker")!;
    this.ammo = el("div", "ammo");
    this.status = el("div", "status");
    this.zone = el("div", "zone");
    this.health = el("div", "health");
    this.killfeed = el("div", "killfeed");
    this.dmgdir = el("div", "dmgdir");
    this.hurt = el("div", "hurt");
    this.ring = el("div", "ring");
    this.abil = el("div", "abil");
    this.death = el("div", "death");
    this.death.hidden = true;
    this.debug = el("pre", "debug");
    this.debug.hidden = true;
    this.ping = el("div", "ping");
    this.ping.hidden = true;
    this.netwarn = el("div", "netwarn");
    this.netwarn.hidden = true;
    this.overlay = el("div", "overlay");
    this.overlay.innerHTML = `
      <div class="panel">
        <div class="logo">ECHO<span>PROTOCOL</span></div>
        <div class="tag">Every action leaves a trace. Every trace can kill you.</div>
        <button class="play">CLICK TO ENTER THE BLACKSITE</button>
        <div class="keys">
          <b>WASD</b> move · <b>Shift</b> sprint · <b>Space</b> jump · <b>C</b> crouch · <b>Z</b> walk (silent)<br/>
          <b>LMB</b> fire · <b>RMB</b> aim · <b>R</b> reload · <b>1 / 2</b> or <b>wheel</b> switch · <b>T</b> swap primary<br/>
          <b>Q</b> Phantom (replays your last 6 s) · <b>F</b> Scan Pulse (reveals echoes &amp; phantoms within 20 m)<br/>
          <b>Mouse</b> look · <b>Esc</b> pause · <b>F3</b> debug
        </div>
        <div class="room" hidden></div>
        <div class="build"></div>
      </div>`;
    this.overlay.addEventListener("click", onPlay);
    // B8c: selecting the invite link must not start the game
    this.overlay.querySelector(".room")!.addEventListener("click", (e) => e.stopPropagation());
    this.root.prepend(this.hurt);
    this.root.append(this.zone, this.ammo, this.health, this.killfeed, this.dmgdir, this.ring, this.abil, this.death, this.status, this.ping, this.netwarn, this.debug, this.overlay);
    parent.append(this.root);
  }

  showOverlay(show: boolean, paused = false): void {
    this.overlay.hidden = !show;
    const btn = this.overlay.querySelector<HTMLButtonElement>(".play")!;
    btn.textContent = paused ? "PAUSED: CLICK TO RESUME" : "CLICK TO ENTER THE BLACKSITE";
  }

  setZone(name: string): void {
    if (name === this.zoneText) return;
    this.zoneText = name;
    this.zone.textContent = name.toUpperCase();
    this.zone.classList.remove("flash");
    void this.zone.offsetWidth; // restart the CSS animation
    this.zone.classList.add("flash");
  }

  /** Crosshair gap from the weapon spread (px), dot only while aimed. */
  setCrosshair(gapPx: number, aimed: boolean): void {
    this.cross.style.setProperty("--gap", `${Math.round(Math.max(3, gapPx))}px`);
    this.cross.classList.toggle("aimed", aimed);
  }

  setAmmo(weapon: string, mag: number, magMax: number, reserve: number, reloading: boolean, other: string): void {
    const key = `${weapon}|${mag}|${reserve}|${reloading}|${other}`;
    if (key === this.lastAmmoKey) return;
    this.lastAmmoKey = key;
    const low = mag <= Math.ceil(magMax * 0.25);
    this.ammo.innerHTML = `<div class="mag ${low ? "low" : ""}">${mag}<span>/ ${reserve}</span></div><div class="wname">${weapon}</div><div class="other">${other}</div>`;
    this.status.textContent = reloading ? "RELOADING" : mag === 0 && reserve === 0 ? "NO AMMO" : mag === 0 ? "PRESS R TO RELOAD" : "";
  }

  showHit(kind: "hit" | "head" | "kill"): void {
    this.hitmarker.className = "hitmarker";
    void this.hitmarker.offsetWidth;
    this.hitmarker.className = `hitmarker show ${kind}`;
  }

  setBuildNote(text: string): void {
    this.overlay.querySelector(".build")!.textContent = text;
  }

  setHealth(hp: number, protectedNow: boolean): void {
    const key = `${hp}|${protectedNow}`;
    if (key === this.lastHealthKey) return;
    this.lastHealthKey = key;
    this.health.classList.toggle("low", hp <= 30);
    this.health.innerHTML = `<div class="num">${Math.ceil(hp)}</div><div><div class="bar"><i style="width:${Math.max(0, Math.min(100, hp))}%"></i></div>${protectedNow ? `<div class="prot">SPAWN PROTECTION</div>` : ""}</div>`;
  }

  /** One killfeed line. `mine` = I got the kill, `me` = I died. Lines expire after 6 s; at most 5. */
  addKill({ killer, victim, weapon, head, mine, me }: { killer: string; victim: string; weapon: string; head: boolean; mine: boolean; me: boolean }): void {
    const row = el("div", mine ? "mine" : me ? "me" : "");
    const k = document.createElement("span");
    k.textContent = killer;
    const w = el("span", "w");
    w.textContent = weapon;
    const v = document.createElement("span");
    v.textContent = victim;
    row.append(k, w, v);
    if (head) row.append(Object.assign(el("span", "hs"), { textContent: "HEAD" }));
    this.killfeed.append(row);
    while (this.killfeed.children.length > 5) this.killfeed.firstElementChild!.remove();
    setTimeout(() => row.remove(), 6000);
  }

  get killfeedCount(): number {
    return this.killfeed.children.length;
  }

  /** Red arc pointing at where the damage came from. `angle` 0 = straight ahead, positive = to the right. */
  showDamage(angle: number): void {
    const i = document.createElement("i");
    i.style.setProperty("--a", `${angle}rad`);
    i.addEventListener("animationend", () => i.remove());
    this.dmgdir.append(i);
    while (this.dmgdir.children.length > 4) this.dmgdir.firstElementChild!.remove();
    this.hurt.className = "hurt";
    void this.hurt.offsetWidth;
    this.hurt.className = "hurt show";
  }

  /**
   * Sound ring marker (GDD §4.1 accessibility). `angle` 0 = ahead, + = right. `strength` 0..1 from distance.
   * Echoes get the same marker with a hollow centre.
   */
  ringPing(angle: number, echo: boolean, strength: number): void {
    const i = document.createElement("i");
    if (echo) i.className = "echo";
    i.style.setProperty("--a", `${angle}rad`);
    i.style.setProperty("--s", (0.55 + 0.45 * strength).toFixed(2));
    i.addEventListener("animationend", () => i.remove());
    this.ring.append(i);
    while (this.ring.children.length > 10) this.ring.firstElementChild!.remove();
  }

  /** Q / F charges with recharge timers, and SCANNING while the pulse is active. */
  setAbilities(a: { phantomCharges: number; phantomRecharge: number; scanCharges: number; scanRecharge: number; scanT: number }, maxPhantom: number, maxScan: number): void {
    const key = `${a.phantomCharges}|${Math.ceil(a.phantomRecharge)}|${a.scanCharges}|${Math.ceil(a.scanRecharge)}|${a.scanT > 0}`;
    if (key === this.lastAbilKey) return;
    this.lastAbilKey = key;
    const pips = (n: number, max: number): string => Array.from({ length: max }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("");
    const timer = (n: number, max: number, t: number): string => (n < max ? `<span class="t">${Math.ceil(t)}s</span>` : "");
    this.abil.innerHTML =
      `<div class="a ${a.phantomCharges ? "" : "empty"}"><b>Q</b> PHANTOM ${pips(a.phantomCharges, maxPhantom)}${timer(a.phantomCharges, maxPhantom, a.phantomRecharge)}</div>` +
      `<div class="a ${a.scanCharges ? "" : "empty"} ${a.scanT > 0 ? "active" : ""}"><b>F</b> ${a.scanT > 0 ? "SCANNING" : "SCAN"} ${pips(a.scanCharges, maxScan)}${timer(a.scanCharges, maxScan, a.scanRecharge)}</div>`;
  }

  get ringCount(): number {
    return this.ring.children.length;
  }

  /** Death screen. null = alive. */
  setDeath(d: { by: string; respawn: number; spectating: string } | null): void {
    this.root.classList.toggle("dead", !!d);
    this.death.hidden = !d;
    if (!d) {
      this.lastDeathKey = "";
      return;
    }
    const key = `${d.by}|${d.respawn.toFixed(1)}|${d.spectating}`;
    if (key === this.lastDeathKey) return;
    this.lastDeathKey = key;
    this.death.innerHTML = `<div class="t">ELIMINATED</div><div class="by"></div><div class="rs">RESPAWN IN <b>${d.respawn.toFixed(1)}</b></div><div class="spec"></div>`;
    this.death.querySelector(".by")!.textContent = d.by;
    this.death.querySelector(".spec")!.textContent = d.spectating ? `SPECTATING ${d.spectating.toUpperCase()}` : "";
  }

  toggleDebug(): void {
    this.debugVisible = !this.debugVisible;
    this.debug.hidden = !this.debugVisible;
  }

  /** B7c: round-trip time, online (or with the lag simulator). null = hide. Amber from 100 ms, red from 180. */
  setPing(ms: number | null): void {
    this.ping.hidden = ms === null;
    if (ms === null) return;
    const t = `PING ${Math.round(ms)} ms`;
    if (this.ping.textContent !== t) this.ping.textContent = t;
    this.ping.dataset.level = ms >= 180 ? "bad" : ms >= 100 ? "warn" : "ok";
  }

  /** B8c: the online room on the menu (its code; for a private room, the link to send friends). null = hide. */
  setRoom(text: string | null): void {
    const r = this.overlay.querySelector<HTMLElement>(".room")!;
    r.hidden = text === null;
    r.textContent = text ?? "";
  }

  /** B8b: a connection problem the client is handling (reconnecting). null = hide. */
  setNetwork(text: string | null): void {
    this.netwarn.hidden = text === null;
    if (text !== null && this.netwarn.textContent !== text) this.netwarn.textContent = text;
  }

  setDebug(text: string): void {
    if (this.debugVisible) this.debug.textContent = text;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}
