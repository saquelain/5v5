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
  debugVisible = false;

  constructor(parent: HTMLElement, onPlay: () => void) {
    this.root = el("div", "hud");
    this.root.innerHTML = `<div class="crosshair"><i></i><i></i><i></i><i></i><b></b></div><div class="hitmarker"><i></i><i></i><i></i><i></i></div>`;
    this.cross = this.root.querySelector(".crosshair")!;
    this.hitmarker = this.root.querySelector(".hitmarker")!;
    this.ammo = el("div", "ammo");
    this.status = el("div", "status");
    this.zone = el("div", "zone");
    this.debug = el("pre", "debug");
    this.debug.hidden = true;
    this.overlay = el("div", "overlay");
    this.overlay.innerHTML = `
      <div class="panel">
        <div class="logo">ECHO<span>PROTOCOL</span></div>
        <div class="tag">Every action leaves a trace. Every trace can kill you.</div>
        <button class="play">CLICK TO ENTER THE BLACKSITE</button>
        <div class="keys">
          <b>WASD</b> move · <b>Shift</b> sprint · <b>Space</b> jump · <b>C</b> crouch · <b>Z</b> walk (silent)<br/>
          <b>LMB</b> fire · <b>RMB</b> aim · <b>R</b> reload · <b>1 / 2</b> or <b>wheel</b> switch · <b>T</b> swap primary<br/>
          <b>Mouse</b> look · <b>Esc</b> pause · <b>F3</b> debug
        </div>
        <div class="build">Practice range (B2): find the orange dummies around the facility. No enemies yet.</div>
      </div>`;
    this.overlay.addEventListener("click", onPlay);
    this.root.append(this.zone, this.ammo, this.status, this.debug, this.overlay);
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

  toggleDebug(): void {
    this.debugVisible = !this.debugVisible;
    this.debug.hidden = !this.debugVisible;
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
