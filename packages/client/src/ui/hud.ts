/** Plain-DOM HUD (no framework: small download, fast). */
export class Hud {
  readonly root: HTMLDivElement;
  private readonly overlay: HTMLDivElement;
  private readonly debug: HTMLPreElement;
  private readonly zone: HTMLDivElement;
  private zoneText = "";
  debugVisible = false;

  constructor(parent: HTMLElement, onPlay: () => void) {
    this.root = el("div", "hud");
    this.root.innerHTML = `<div class="crosshair"><i></i><i></i><i></i><i></i></div>`;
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
          <b>Mouse</b> look · <b>Esc</b> pause · <b>F3</b> debug
        </div>
        <div class="build">Batch B1 greybox: movement only, no weapons yet.</div>
      </div>`;
    this.overlay.addEventListener("click", onPlay);
    this.root.append(this.zone, this.debug, this.overlay);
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
