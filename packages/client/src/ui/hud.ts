import type { Action } from "../input/input";
import type { Settings } from "../game/settings";
import { applyCrosshair } from "./settingsPanel";
import { CHARACTERS, CHARACTER_IDS, PRIMARIES, WEAPONS, type CharacterId, type FAbility, type QAbility, type WeaponId } from "@echo/shared";

/** B10a: what the HUD and the picker call each ability. */
const ABILITY_NAMES: Record<QAbility | FAbility, string> = {
  phantom: "PHANTOM",
  longPhantom: "LONG PHANTOM",
  scan: "SCAN",
  wideScan: "WIDE SCAN",
  silentRun: "SILENT RUN",
};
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
    // B16c: a left-hand panel over the live backdrop (render/menuCam.ts); the keys as a two-column card grid
    this.overlay.innerHTML = `
      <div class="mfade"></div>
      <div class="panel">
        <div class="kicker"><span class="km">THE BLACKSITE</span> <i></i> 4 SQUADS OF 2 <i></i> 7 MINUTES</div>
        <div class="logo">ECHO<span>PROTOCOL</span></div>
        <div class="tag">Every action leaves a trace. Every trace can kill you.</div>
        <div class="actions"><button class="play"><span class="pl">ENTER THE BLACKSITE</span><span class="ck">CLICK ANYWHERE</span></button><button class="setbtn">SETTINGS</button><button class="trainbtn"><span class="tl">TRAINING</span><span class="new" hidden>NEW HERE? 90 s</span></button><button class="skipbtn" hidden>SKIP STEP</button></div>
        <div class="maps" hidden></div>
        <div class="lvl"><span class="ln"></span><i><b></b></i><span class="lx"></span></div>
        <div class="chars"></div>
        <div class="chars loads"></div>
        <details class="kd"><summary>KEYS</summary><div class="keys">${keysHtml(() => "")}</div></details>
        <div class="room" hidden></div>
        <div class="alert" hidden></div>
        <details class="how"><summary>HOW TO PLAY</summary><div class="build"></div></details>
      </div>`;
    // B9a: while the settings are open, a click on the backdrop doesn't start the game
    this.overlay.addEventListener("click", () => {
      if (!this.overlay.classList.contains("setopen")) onPlay();
    });
    // B8c: selecting the invite link must not start the game
    this.overlay.querySelector(".room")!.addEventListener("click", (e) => e.stopPropagation());
    this.overlay.querySelector(".how")!.addEventListener("click", (e) => e.stopPropagation()); // B16c: reading the rules isn't a click to play
    // B10a: with the character cards the panel is tall: on a short screen the key card starts folded (one click opens it)
    const kd = this.overlay.querySelector<HTMLDetailsElement>(".kd")!;
    kd.open = window.innerHeight >= 860;
    kd.addEventListener("click", (e) => e.stopPropagation());
    this.root.prepend(this.hurt);
    this.root.append(this.zone, this.ammo, this.health, this.killfeed, this.dmgdir, this.ring, this.abil, this.death, this.status, this.ping, this.netwarn, this.debug, this.overlay);
    parent.append(this.root);
  }

  private mapName = "THE BLACKSITE";
  /**
   * B14a: the map being played names the kicker and the enter button. `choices` (offline skirmish only) adds a row
   * of map cards; picking another calls `onPick`, which reloads into it.
   */
  setMap(name: string, choices: { id: string; name: string; blurb: string }[], current: string, onPick: (id: string) => void): void {
    this.mapName = name;
    this.overlay.querySelector(".km")!.textContent = name;
    const row = this.overlay.querySelector<HTMLElement>(".maps")!;
    row.hidden = choices.length < 2;
    row.innerHTML = choices.map((c) => `<button class="mp${c.id === current ? " on" : ""}" data-id="${c.id}"><b>${c.name}</b><small>${c.blurb}</small></button>`).join("");
    row.addEventListener("click", (e) => {
      e.stopPropagation(); // picking a map isn't a click to play
      const id = (e.target as HTMLElement).closest<HTMLElement>(".mp")?.dataset.id;
      if (id && id !== current) onPick(id);
    });
    this.showOverlay(!this.overlay.hidden, this.overlay.classList.contains("paused"));
  }

  showOverlay(show: boolean, paused = false): void {
    this.overlay.hidden = !show;
    this.overlay.classList.toggle("paused", paused);
    this.overlay.querySelector(".pl")!.textContent = paused ? "PAUSED: RESUME" : this.training ? "START TRAINING" : `ENTER ${this.mapName}`;
    this.overlay.querySelector<HTMLElement>(".skipbtn")!.hidden = !(paused && this.training);
  }

  private training = false;
  /**
   * B9b: the training buttons. In a match: TRAINING (marked for a first visit). In training: the menu says so,
   * TRAINING becomes LEAVE TRAINING, and the pause screen can skip the current step.
   */
  setTraining(o: { inTraining: boolean; seen: boolean; onTrain: () => void; onSkip: () => void }): void {
    this.training = o.inTraining;
    const train = this.overlay.querySelector<HTMLElement>(".trainbtn")!;
    train.querySelector(".tl")!.textContent = o.inTraining ? "LEAVE TRAINING" : "TRAINING";
    train.querySelector<HTMLElement>(".new")!.hidden = o.inTraining || o.seen;
    train.addEventListener("click", (e) => {
      e.stopPropagation();
      o.onTrain();
    });
    this.overlay.querySelector(".skipbtn")!.addEventListener("click", (e) => {
      e.stopPropagation();
      o.onSkip();
    });
    if (o.inTraining) {
      this.overlay.querySelector(".kicker")!.innerHTML = "TRAINING <i></i> 6 STEPS <i></i> ABOUT 90 SECONDS <i></i> NOBODY SHOOTS BACK";
      this.overlay.querySelector(".pl")!.textContent = "START TRAINING";
      this.root.classList.add("training");
    }
  }

  /**
   * B10a: character select on the menu and the pause screen. Each card: name, role, and what its Q and F do.
   * A pick made mid-life is marked as coming with the next life.
   */
  mountCharacters(current: CharacterId, onPick: (c: CharacterId) => void): void {
    const box = this.overlay.querySelector<HTMLElement>(".chars")!;
    const slot = (k: string, name: string, own: boolean): string => `<span class="${own ? "sig" : ""}"><b>${k}</b> ${name}</span>`;
    box.innerHTML =
      `<div class="chd"><span>OPERATIVE</span><em></em></div><div class="chl">` +
      CHARACTER_IDS.map((id) => {
        const c = CHARACTERS[id];
        return (
          `<button class="ch" data-c="${id}"><span class="cn">${c.name}</span><span class="cr">${c.role}</span>` +
          slot("Q", ABILITY_NAMES[c.q], c.q !== "phantom") +
          slot("F", ABILITY_NAMES[c.f], c.f !== "scan") +
          `<span class="lk" hidden></span></button>`
        );
      }).join("") +
      `</div><div class="chb"></div>`;
    box.addEventListener("click", (e) => {
      e.stopPropagation();
      const b = (e.target as HTMLElement).closest<HTMLElement>(".ch");
      if (b) onPick(b.dataset.c as CharacterId);
    });
    this.setCharacter(current, current);
  }

  /**
   * B11a: the loadout: one primary from four (the Sidewinder is always the sidearm). Same rules as the
   * character: a pick mid-life comes with the next life.
   */
  mountLoadout(current: WeaponId, onPick: (w: WeaponId) => void): void {
    const box = this.overlay.querySelector<HTMLElement>(".loads")!;
    box.innerHTML =
      `<div class="chd"><span>PRIMARY <small>+ SIDEWINDER <i class="sms"></i></small></span><em></em></div><div class="chl">` +
      PRIMARIES.map((id) => {
        const w = WEAPONS[id];
        const dmg = w.pellets > 1 ? `${w.pellets}×${w.damage}` : `${w.damage}`;
        return `<button class="ch" data-w="${id}"><span class="cn">${w.name}</span><span class="cr">${w.role}</span><span><b>DMG</b> ${dmg}</span><span><b>MAG</b> ${w.mag}</span><span class="ms"></span><i class="mb"><b></b></i></button>`;
      }).join("") +
      `</div>`;
    box.addEventListener("click", (e) => {
      e.stopPropagation();
      const b = (e.target as HTMLElement).closest<HTMLElement>(".ch");
      if (b) onPick(b.dataset.w as WeaponId);
    });
    this.setLoadout(current, current);
  }

  setLoadout(picked: WeaponId, playing: WeaponId | null): void {
    const box = this.overlay.querySelector<HTMLElement>(".loads")!;
    for (const b of box.querySelectorAll<HTMLElement>(".ch")) b.classList.toggle("on", b.dataset.w === picked);
    box.querySelector(".chd em")!.textContent = playing && playing !== picked ? `${WEAPONS[picked].name} FROM YOUR NEXT LIFE` : "";
  }

  /** B13a: the menu's level chip, and which character cards are still locked (`lockedAt` > 0: the level they open at). */
  setProgress(level: number, into: number, need: number, lockedAt: (c: CharacterId) => number): void {
    const lv = this.overlay.querySelector<HTMLElement>(".lvl")!;
    lv.querySelector(".ln")!.textContent = `LEVEL ${level}`;
    lv.querySelector(".lx")!.textContent = `${into} / ${need} XP`;
    lv.querySelector<HTMLElement>("i b")!.style.width = `${Math.round((100 * into) / need)}%`;
    for (const b of this.overlay.querySelectorAll<HTMLElement>(".chars:not(.loads) .ch")) {
      const at = lockedAt(b.dataset.c as CharacterId);
      b.classList.toggle("lock", at > 0);
      const lk = b.querySelector<HTMLElement>(".lk")!;
      lk.hidden = at <= 0;
      lk.textContent = at > 0 ? `LEVEL ${at}` : "";
    }
  }

  /** B13b: each gun's mastery rank on its loadout card (and the Sidewinder's in the row's heading). */
  setMastery(rank: (w: WeaponId) => { rank: number; into: number; need: number }): void {
    const roman = ["", "I", "II", "III", "IV", "V"];
    const label = (r: { rank: number }): string => (r.rank ? `MASTERY ${roman[r.rank]}` : "MASTERY —");
    for (const b of this.overlay.querySelectorAll<HTMLElement>(".loads .ch")) {
      const r = rank(b.dataset.w as WeaponId);
      b.querySelector(".ms")!.textContent = label(r);
      b.querySelector<HTMLElement>(".mb b")!.style.width = r.need ? `${Math.round((100 * r.into) / r.need)}%` : "100%";
      b.classList.toggle("maxed", r.rank === 5);
    }
    const s = rank("sidewinder");
    this.overlay.querySelector(".loads .sms")!.textContent = s.rank ? `· ${roman[s.rank]}` : "";
  }

  /** B13b: today's three challenges, bottom right of the menu. */
  setDaily(list: { text: string; prog: number; target: number; xp: number; done: boolean }[]): void {
    let box = this.overlay.querySelector<HTMLElement>(".daily");
    if (!box) {
      box = document.createElement("div");
      box.className = "daily";
      this.overlay.append(box);
    }
    const now = new Date();
    const mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const h = Math.max(1, Math.ceil((mid.getTime() - now.getTime()) / 3600000));
    box.innerHTML = `<div class="dh"><span>DAILY CHALLENGES</span><em>NEW IN ${h}h</em></div>`;
    for (const c of list) {
      const row = document.createElement("div");
      row.className = `dc ${c.done ? "done" : ""}`;
      row.innerHTML = `<span class="dt"></span><span class="dp"></span><i><b></b></i>`;
      row.querySelector(".dt")!.textContent = c.text;
      row.querySelector(".dp")!.textContent = c.done ? `DONE · +${c.xp}` : `${c.prog} / ${c.target} · +${c.xp} XP`;
      row.querySelector<HTMLElement>("i b")!.style.width = `${Math.round((100 * Math.min(c.prog, c.target)) / c.target)}%`;
      box.append(row);
    }
  }

  /** B13a: a click on a locked card says how to open it (the pick doesn't change). */
  showLocked(c: CharacterId, at: number): void {
    this.overlay.querySelector(".chars:not(.loads) .chb")!.textContent = `${CHARACTERS[c].name} unlocks at level ${at}. Play matches to earn XP: cores count most.`;
    // the blurb is hidden on short screens: the card itself shakes and its lock label flashes
    const b = this.overlay.querySelector<HTMLElement>(`.chars:not(.loads) .ch[data-c="${c}"]`);
    if (b) {
      b.classList.remove("nope");
      void b.offsetWidth;
      b.classList.add("nope");
    }
  }

  /** B10a: `picked` is the choice; `playing` is the kit you have now (they differ until your next life). */
  setCharacter(picked: CharacterId, playing: CharacterId | null): void {
    const box = this.overlay.querySelector<HTMLElement>(".chars")!;
    for (const b of box.querySelectorAll<HTMLElement>(".ch")) b.classList.toggle("on", b.dataset.c === picked);
    box.querySelector(".chb")!.textContent = CHARACTERS[picked].blurb;
    box.querySelector(".chd em")!.textContent = playing && playing !== picked ? `${CHARACTERS[picked].name} FROM YOUR NEXT LIFE` : "";
  }

  /** B9a: the settings panel lives in the overlay; its button opens it in place of the menu panel. */
  mountSettings(panel: { el: HTMLElement; open: () => void }): void {
    this.overlay.append(panel.el);
    this.overlay.querySelector(".setbtn")!.addEventListener("click", (e) => {
      e.stopPropagation();
      this.overlay.classList.add("setopen");
      panel.open();
    });
  }

  settingsClosed(): void {
    this.overlay.classList.remove("setopen");
  }

  get settingsOpen(): boolean {
    return this.overlay.classList.contains("setopen");
  }

  /** B9a: the menu's key card shows the player's own bindings. */
  setKeyLabels(label: (a: Action) => string): void {
    this.overlay.querySelector(".keys")!.innerHTML = keysHtml(label);
  }

  private scopeEl: HTMLElement | null = null;
  /** B16f: the sniper pack's scope image is in (until then, and if it fails, the drawn B11a reticle). */
  scopeImage = false;
  private makeScope(): HTMLElement {
    if (this.scopeEl) return this.scopeEl;
    const s = el("div", "scope");
    s.innerHTML = "<i></i><i></i><b></b>";
    s.hidden = true;
    this.root.prepend(s);
    const url = `${import.meta.env.BASE_URL}fx/sniper/scope-overlay.webp`;
    const img = new Image();
    img.onload = () => {
      // absolute: a relative url() in a custom property resolves against the stylesheet (assets/), not the page
      s.style.setProperty("--scope-img", `url("${new URL(url, document.baseURI).href}")`);
      s.classList.add("img");
      this.scopeImage = true;
    };
    img.src = url;
    return (this.scopeEl = s);
  }
  /** B16f: fetch the scope image ahead of the first aim (main calls it once the Longline is in your loadout). */
  preloadScope(): void {
    this.makeScope();
  }
  /** B11a: the scope reticle (a dark ring with thin lines); the normal crosshair hides under it. */
  setScope(on: boolean): void {
    if (!this.scopeEl && !on) return;
    this.makeScope().hidden = !on;
    this.root.classList.toggle("scoped", on);
  }

  get scopeShown(): boolean {
    return !!this.scopeEl && !this.scopeEl.hidden;
  }

  /** B9a: crosshair colour, size and opacity from the settings. */
  setCrosshairStyle(s: Settings): void {
    applyCrosshair(this.cross, s);
  }

  get overlayShown(): boolean {
    return !this.overlay.hidden;
  }

  private backdrop = false;
  /** B16c: the menu over the drifting camera: the HUD hides, and `black` fades the cut between two shots. */
  setMenuBackdrop(on: boolean, black: number): void {
    if (on !== this.backdrop) {
      this.backdrop = on;
      this.root.classList.toggle("menu", on);
    }
    if (on) this.overlay.querySelector<HTMLElement>(".mfade")!.style.opacity = black.toFixed(3);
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

  // B16c: health and ammo are built once and updated in place, so their motion (CSS) isn't cut off by a rebuild
  private ammoEls: { mag: HTMLElement; n: Text; res: HTMLElement; name: HTMLElement; other: HTMLElement; fill: HTMLElement } | null = null;
  private lastMag = -1;
  private lastWeapon = "";

  setAmmo(weapon: string, mag: number, magMax: number, reserve: number, reloading: boolean, other: string): void {
    const key = `${weapon}|${mag}|${reserve}|${reloading}|${other}`;
    if (key === this.lastAmmoKey) return;
    this.lastAmmoKey = key;
    if (!this.ammoEls) {
      this.ammo.innerHTML = `<div class="mag"><b></b><span></span></div><div class="magbar"><i></i></div><div class="wname"></div><div class="other"></div>`;
      const magEl = this.ammo.querySelector<HTMLElement>(".mag")!;
      const n = document.createTextNode("");
      magEl.querySelector("b")!.append(n);
      this.ammoEls = { mag: magEl, n, res: magEl.querySelector("span")!, name: this.ammo.querySelector(".wname")!, other: this.ammo.querySelector(".other")!, fill: this.ammo.querySelector(".magbar i")! };
    }
    const e = this.ammoEls;
    const low = mag <= Math.ceil(magMax * 0.25);
    e.n.data = String(mag);
    e.res.textContent = `/ ${reserve}`;
    e.mag.classList.toggle("low", low);
    e.mag.classList.toggle("empty", mag === 0);
    this.ammo.classList.toggle("reloading", reloading);
    e.fill.style.width = `${(100 * mag) / Math.max(1, magMax)}%`;
    if (weapon !== this.lastWeapon) {
      // a switch: the name slides in
      e.name.textContent = weapon;
      this.restart(e.name, "swap");
      this.lastWeapon = weapon;
    } else if (mag < this.lastMag) this.restart(e.mag, "tick"); // a shot: the count kicks
    else if (mag > this.lastMag && this.lastMag >= 0) this.restart(e.mag, "full"); // reloaded
    this.lastMag = mag;
    e.other.textContent = other;
    this.status.textContent = reloading ? "RELOADING" : mag === 0 && reserve === 0 ? "NO AMMO" : mag === 0 ? "PRESS R TO RELOAD" : "";
  }

  showHit(kind: "hit" | "head" | "kill"): void {
    this.hitmarker.className = "hitmarker";
    void this.hitmarker.offsetWidth;
    this.hitmarker.className = `hitmarker show ${kind}`;
  }

  /** The mode's rules, behind "How to play" on the menu. */
  setBuildNote(text: string): void {
    this.overlay.querySelector(".build")!.textContent = text;
  }

  /** A message the player must see on the menu (a lost connection). */
  setAlert(text: string): void {
    const a = this.overlay.querySelector<HTMLElement>(".alert")!;
    a.textContent = text;
    a.hidden = !text;
  }

  private hpEls: { num: HTMLElement; fill: HTMLElement; chip: HTMLElement; prot: HTMLElement } | null = null;
  private lastHp = -1;

  /** Health: the bar drops at once and a pale "chip" of what was lost drains after it (B16c). */
  setHealth(hp: number, protectedNow: boolean): void {
    const key = `${hp}|${protectedNow}`;
    if (key === this.lastHealthKey) return;
    this.lastHealthKey = key;
    if (!this.hpEls) {
      this.health.innerHTML = `<div class="num"></div><div><div class="bar"><u></u><i></i></div><div class="prot" hidden>SPAWN PROTECTION</div></div>`;
      this.hpEls = { num: this.health.querySelector(".num")!, fill: this.health.querySelector(".bar i")!, chip: this.health.querySelector(".bar u")!, prot: this.health.querySelector(".prot")! };
    }
    const e = this.hpEls;
    const pct = `${Math.max(0, Math.min(100, hp))}%`;
    e.num.textContent = String(Math.ceil(hp));
    e.fill.style.width = pct;
    if (hp < this.lastHp) {
      e.chip.style.width = pct; // its CSS transition waits, then drains
      this.restart(this.health, "hit");
    } else {
      // healed or respawned: the chip snaps up with the bar, no drain
      e.chip.style.transition = "none";
      e.chip.style.width = pct;
      void e.chip.offsetWidth;
      e.chip.style.transition = "";
    }
    this.lastHp = hp;
    this.health.classList.toggle("low", hp <= 30);
    e.prot.hidden = !protectedNow;
  }

  /** Replay a one-shot CSS animation class. */
  private restart(node: HTMLElement, cls: string): void {
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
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
    setTimeout(() => row.classList.add("out"), 5600); // B16c: fades and folds away instead of vanishing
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
   */
  ringPing(angle: number, strength: number): void {
    const i = document.createElement("i");
    i.style.setProperty("--a", `${angle}rad`);
    i.style.setProperty("--s", (0.55 + 0.45 * strength).toFixed(2));
    i.addEventListener("animationend", () => i.remove());
    this.ring.append(i);
    while (this.ring.children.length > 10) this.ring.firstElementChild!.remove();
  }

  /** Q / F charges with recharge timers, and SCANNING (or SILENT) while the F ability is on. B10a: per character. */
  setAbilities(
    a: { phantomCharges: number; phantomRecharge: number; scanCharges: number; scanRecharge: number; scanT: number; character: CharacterId; silentT: number; peelable: boolean },
    maxPhantom: number,
    maxScan: number,
  ): void {
    const key = `${a.phantomCharges}|${Math.ceil(a.phantomRecharge)}|${a.scanCharges}|${Math.ceil(a.scanRecharge)}|${a.scanT > 0}|${a.character}|${a.silentT > 0}|${a.peelable}`;
    if (key === this.lastAbilKey) return;
    this.lastAbilKey = key;
    const c = CHARACTERS[a.character];
    const on = a.scanT > 0 || a.silentT > 0;
    const pips = (n: number, max: number): string => Array.from({ length: max }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("");
    const timer = (n: number, max: number, t: number): string => (n < max ? `<span class="t">${Math.ceil(t)}s</span>` : "");
    this.abil.innerHTML =
      `<div class="a ${a.phantomCharges || a.peelable ? "" : "empty"} ${a.peelable ? "active" : ""}"><b>Q</b> ${a.peelable ? "PEEL AWAY" : ABILITY_NAMES[c.q]} ${pips(a.phantomCharges, maxPhantom)}${timer(a.phantomCharges, maxPhantom, a.phantomRecharge)}</div>` +
      `<div class="a ${a.scanCharges ? "" : "empty"} ${on ? "active" : ""}"><b>F</b> ${a.scanT > 0 ? "SCANNING" : a.silentT > 0 ? "SILENT" : ABILITY_NAMES[c.f]} ${pips(a.scanCharges, maxScan)}${timer(a.scanCharges, maxScan, a.scanRecharge)}</div>`;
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
    // built once per death (B16c: the title's entrance would restart on every countdown tick otherwise)
    if (!this.lastDeathKey) this.death.innerHTML = `<div class="t">ELIMINATED</div><div class="by"></div><div class="rs">RESPAWN IN <b></b></div><div class="spec"></div>`;
    this.lastDeathKey = key;
    this.death.querySelector(".rs b")!.textContent = d.respawn.toFixed(1);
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

/** The menu's key card (B16c layout); `label` gives a rebound key's name, "" for the default. */
function keysHtml(label: (a: Action) => string): string {
  const key = (k: string, what: string): string => `<div><b>${k}</b><span>${what}</span></div>`;
  const k = (a: Action, d: string): string => label(a) || d;
  const move = (["forward", "left", "back", "right"] as const).map((a) => label(a));
  const wasd = move.every((m) => m === "") ? "WASD" : move.map((m, i) => m || "WASD"[i]).join("");
  return `
          <div class="kh">MOVE</div>
          ${key(wasd, "move")}${key(k("sprint", "Shift"), "sprint")}${key(k("jump", "Space"), "jump")}${key(k("crouch", "C"), "crouch · sprinting: slide")}${key(k("walk", "Z"), "walk, silent")}${key("Mouse", "look")}
          <div class="kh">FIGHT</div>
          ${key("LMB", "fire")}${key("RMB", "aim")}${key(k("reload", "R"), "reload")}${key(`${k("primary", "1")} ${k("secondary", "2")} / wheel`, "switch")}${key(k("cyclePrimary", "T"), "swap primary (range)")}${key(k("interact", "E"), "take core")}
          <div class="kh echo">ABILITIES</div>
          ${key(k("phantom", "Q"), "Phantom: replays your last 6 s")}${key(k("scan", "F"), "Scan: reveals phantoms and footsteps, 20 m")}
          <div class="kh">MORE</div>
          ${key(k("scoreboard", "Tab"), "scoreboard")}${key("Esc", "pause")}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}
