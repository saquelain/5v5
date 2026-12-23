import { ECHO_VOLUME, soundRadius, type SoundEvent, type WeaponId } from "@echo/shared";

/**
 * Synthesized sounds (TECH.md: no audio downloads in the MVP).
 * Every voice plays through a "route": straight to the mix (your own sounds), or through a 3D panner
 * (other players), optionally muffled by walls, optionally as a residual echo with the tell (GDD §4.1).
 */
interface GunVoice {
  lp: number; // body lowpass cutoff (Hz)
  thump: number; // low "punch" start frequency
  decay: number; // body decay (s)
  vol: number;
  tail: number; // room tail length (s)
  crack: number; // high crack level
}

const VOICES: Record<WeaponId, GunVoice> = {
  carbine: { lp: 2600, thump: 115, decay: 0.15, vol: 0.55, tail: 0.32, crack: 0.35 },
  wasp: { lp: 3900, thump: 150, decay: 0.085, vol: 0.38, tail: 0.18, crack: 0.25 },
  breacher: { lp: 1400, thump: 68, decay: 0.3, vol: 0.85, tail: 0.55, crack: 0.3 },
  sidewinder: { lp: 3100, thump: 125, decay: 0.12, vol: 0.5, tail: 0.25, crack: 0.45 },
  // B11a: a deep boom with a long rolling tail (GDD §5: "loud with long echo")
  longline: { lp: 2000, thump: 58, decay: 0.34, vol: 0.95, tail: 1.4, crack: 0.6 },
};

/** HRTF costs ~10x equal-power (TECH.md Sources): HRTF for the first few voices, equal-power beyond. */
const MAX_HRTF = 12;
const MAX_WORLD_VOICES = 32;
/** The echo tell: a short comb filter, a slight detune, and a reversed-reverb swell before the sound. */
const ECHO_COMB_S = 0.009;
const ECHO_COMB_FB = 0.55;
const ECHO_DETUNE = 0.985;
const ECHO_SWELL_S = 0.18;

interface Route {
  out: AudioNode;
  delay: number;
  rate: number;
}

export interface WorldSoundStats {
  heard: number;
  echoes: number;
  /** Out of hearing range (TECH.md tiers). */
  culled: number;
  /** Dropped because too many voices were playing. */
  capped: number;
  occluded: number;
  hrtf: number;
  voices: number;
}

export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private route: Route | null = null;
  private hrtfActive = 0;
  private voicesActive = 0;
  volume = 0.8;
  readonly stats: WorldSoundStats = { heard: 0, echoes: 0, culled: 0, capped: 0, occluded: 0, hrtf: 0, voices: 0 };

  /** B9a: master volume from the settings (0..1); before the first click it is kept for unlock. */
  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** Must be called from a user gesture (browser autoplay rules). */
  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    void this.ctx.resume();
  }

  /** AudioContext state ("none" before the first click). For the smoke test and F3. */
  get state(): string {
    return this.ctx?.state ?? "none";
  }

  private get ready(): boolean {
    return !!this.ctx && this.ctx.state === "running";
  }

  // ---- routing: voices read these instead of master / currentTime
  private get out(): AudioNode {
    return this.route?.out ?? this.master;
  }

  private get now(): number {
    return this.ctx!.currentTime + (this.route?.delay ?? 0);
  }

  private get rate(): number {
    return this.route?.rate ?? 1;
  }

  /** The ears follow the camera (also while spectating). */
  setListener(x: number, y: number, z: number, yaw: number, pitch: number): void {
    if (!this.ready) return;
    const l = this.ctx!.listener;
    const fx = -Math.sin(yaw) * Math.cos(pitch);
    const fy = Math.sin(pitch);
    const fz = -Math.cos(yaw) * Math.cos(pitch);
    if (l.positionX) {
      l.positionX.value = x;
      l.positionY.value = y;
      l.positionZ.value = z;
      l.forwardX.value = fx;
      l.forwardY.value = fy;
      l.forwardZ.value = fz;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(x, y, z); // Firefox
      l.setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  /** Hearing radius of a sound event (TECH.md loudness tiers). */
  static radius(ev: Pick<SoundEvent, "kind" | "echo" | "quiet">): number {
    return soundRadius(ev);
  }

  /**
   * Another player's sound, or any echo, at its world position. `dist` from the listener,
   * `occluded` = a wall between. Returns false if it was out of range or the voice cap was hit.
   */
  world(ev: SoundEvent, dist: number, occluded: boolean): boolean {
    const radius = Sfx.radius(ev);
    if (dist > radius) {
      this.stats.culled++;
      return false;
    }
    // Footsteps give way first: they may only use part of the voice budget; shots get the rest.
    if (this.voicesActive >= (ev.kind === "shot" ? MAX_WORLD_VOICES : MAX_WORLD_VOICES * 0.6)) {
      this.stats.capped++;
      return false;
    }
    this.stats.heard++;
    if (ev.echo) this.stats.echoes++;
    if (occluded) this.stats.occluded++;
    if (!this.ready) return true;
    const c = this.ctx!;
    const t = c.currentTime;
    const hrtf = this.hrtfActive < MAX_HRTF;
    const p = c.createPanner();
    p.panningModel = hrtf ? "HRTF" : "equalpower";
    p.distanceModel = "linear";
    p.refDistance = 1.5;
    p.maxDistance = radius;
    p.rolloffFactor = 0.95;
    p.positionX.value = ev.x;
    p.positionY.value = ev.y + (ev.kind === "step" || ev.kind === "land" ? 0.1 : 0);
    p.positionZ.value = ev.z;
    p.connect(this.master);
    let head: AudioNode = p;
    const nodes: AudioNode[] = [p];
    if (occluded) {
      const lp = this.filtered("lowpass", 900);
      const g = c.createGain();
      g.gain.value = 0.55;
      lp.connect(g).connect(head);
      head = lp;
      nodes.push(lp, g);
    }
    if (ev.echo) {
      // comb: dry + a 9 ms delay line fed back into itself (the metallic "phase shimmer")
      const inp = c.createGain();
      const dl = c.createDelay(0.05);
      dl.delayTime.value = ECHO_COMB_S;
      const fb = c.createGain();
      fb.gain.value = ECHO_COMB_FB;
      inp.connect(head);
      inp.connect(dl).connect(fb).connect(dl);
      fb.connect(head);
      head = inp;
      nodes.push(inp, dl, fb);
      // reversed-reverb pre-swell, then the sound itself
      const sw = this.noiseSrc(0.7);
      const swEnv = c.createGain();
      swEnv.gain.setValueAtTime(0.0001, t);
      swEnv.gain.exponentialRampToValueAtTime(0.22 * ECHO_VOLUME, t + ECHO_SWELL_S);
      swEnv.gain.setValueAtTime(0.0001, t + ECHO_SWELL_S + 0.005);
      sw.connect(this.filtered("bandpass", 1300, 0.9)).connect(swEnv).connect(head);
      sw.start(t, Math.random() * 0.5, ECHO_SWELL_S + 0.02);
      const vol = c.createGain();
      vol.gain.value = ECHO_VOLUME;
      vol.connect(head);
      head = vol;
      nodes.push(vol);
    }
    this.voicesActive++;
    if (hrtf) this.hrtfActive++;
    this.stats.voices = this.voicesActive;
    this.stats.hrtf = this.hrtfActive;
    this.route = { out: head, delay: ev.echo ? ECHO_SWELL_S : 0, rate: ev.echo ? ECHO_DETUNE : 1 };
    try {
      if (ev.kind === "shot") this.gunshot(ev.weapon ?? "carbine");
      else if (ev.kind === "step") this.step(ev.quiet);
      else if (ev.kind === "land") this.land();
      else if (ev.kind === "hum") this.hum();
      else this.magOut();
    } finally {
      this.route = null;
    }
    // longest voice: breacher tail 0.6 s, + the echo swell 0.18 s and comb ring-out
    const life = (ev.kind === "shot" ? Math.max(0.9, VOICES[ev.weapon ?? "carbine"].tail + 0.4) : ev.kind === "hum" ? 0.7 : 0.4) + (ev.echo ? 0.3 : 0);
    setTimeout(() => {
      for (const n of nodes) n.disconnect();
      this.voicesActive--;
      if (hrtf) this.hrtfActive--;
    }, life * 1000);
    return true;
  }

  private noiseSrc(rate = 1): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = rate * this.rate;
    return s;
  }

  private env(peak: number, attack: number, decay: number, t0: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    return g;
  }

  private filtered(type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  gunshot(w: WeaponId): void {
    if (!this.ready) return;
    const c = this.ctx!;
    const out = this.out;
    const v = VOICES[w];
    const t = this.now;
    const jitter = 0.94 + Math.random() * 0.12; // noiseSrc applies the route's rate itself
    const fr = jitter * this.rate; // filter and oscillator frequencies need it applied here
    // body
    const n = this.noiseSrc(jitter);
    n.connect(this.filtered("lowpass", v.lp * fr)).connect(this.env(v.vol, 0.002, v.decay, t)).connect(out);
    n.start(t, Math.random() * 0.5, v.decay + 0.05);
    // crack
    const cr = this.noiseSrc(1.3);
    cr.connect(this.filtered("highpass", 2500)).connect(this.env(v.crack * v.vol, 0.001, 0.03, t)).connect(out);
    cr.start(t, Math.random() * 0.5, 0.05);
    // thump
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(v.thump * fr, t);
    o.frequency.exponentialRampToValueAtTime(v.thump * 0.35, t + 0.12);
    o.connect(this.env(v.vol * 0.9, 0.002, 0.13, t)).connect(out);
    o.start(t);
    o.stop(t + 0.16);
    // room tail
    const tail = this.noiseSrc(0.6);
    tail.connect(this.filtered("lowpass", 700)).connect(this.env(v.vol * 0.25, 0.01, v.tail, t + 0.01)).connect(out);
    tail.start(t, Math.random() * 0.5, v.tail + 0.05);
  }

  /** A footstep: heel thump + a scuff. Quiet steps (walk/crouch) are much softer. */
  step(quiet = false, own = false): void {
    if (!this.ready) return;
    const t = this.now;
    const k = (quiet ? 0.3 : 1) * (own ? 0.45 : 1);
    const pitch = 0.9 + Math.random() * 0.2;
    const fr = pitch * this.rate;
    const n = this.noiseSrc(0.8 * pitch);
    n.connect(this.filtered("lowpass", 520 * fr)).connect(this.env(0.5 * k, 0.003, 0.07, t)).connect(this.out);
    n.start(t, Math.random() * 0.5, 0.1);
    const sc = this.noiseSrc(1.4 * pitch);
    sc.connect(this.filtered("bandpass", 2600 * fr, 1.2)).connect(this.env(0.12 * k, 0.004, 0.05, t + 0.02)).connect(this.out);
    sc.start(t + 0.02, Math.random() * 0.5, 0.08);
  }

  land(own = false): void {
    if (!this.ready) return;
    const t = this.now;
    const k = own ? 0.5 : 1;
    const n = this.noiseSrc(0.6);
    n.connect(this.filtered("lowpass", 380 * this.rate)).connect(this.env(0.8 * k, 0.003, 0.16, t)).connect(this.out);
    n.start(t, Math.random() * 0.5, 0.2);
    this.tone(85, 0.14, 0.4 * k, "sine", 0, 45);
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = "sine", delay = 0, endFreq?: number): void {
    const c = this.ctx!;
    const t = this.now + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq * this.rate, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq * this.rate, t + dur);
    o.connect(this.env(vol, 0.002, dur, t)).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private click(freq: number, dur: number, vol: number, delay = 0): void {
    const t = this.now + delay;
    const n = this.noiseSrc();
    n.connect(this.filtered("bandpass", freq * this.rate, 2.5)).connect(this.env(vol, 0.001, dur, t)).connect(this.out);
    n.start(t, Math.random() * 0.5, dur + 0.03);
  }

  hit(): void {
    if (this.ready) this.tone(1900, 0.045, 0.22, "triangle");
  }

  headshot(): void {
    if (!this.ready) return;
    this.tone(1500, 0.2, 0.25, "sine");
    this.tone(3000, 0.16, 0.12, "sine");
  }

  kill(): void {
    if (!this.ready) return;
    this.tone(220, 0.18, 0.35, "sine", 0, 80);
    this.tone(1200, 0.25, 0.18, "triangle", 0.03);
    this.tone(1800, 0.25, 0.12, "triangle", 0.09);
  }

  /** Taking damage: a dull body thud. */
  hurt(): void {
    if (!this.ready) return;
    this.tone(140, 0.14, 0.4, "sine", 0, 60);
    const t = this.now;
    const n = this.noiseSrc(0.5);
    n.connect(this.filtered("lowpass", 500)).connect(this.env(0.35, 0.002, 0.08, t)).connect(this.master);
    n.start(t, Math.random() * 0.5, 0.1);
  }

  death(): void {
    if (!this.ready) return;
    this.tone(300, 0.7, 0.3, "sawtooth", 0, 50);
    this.tone(90, 0.8, 0.35, "sine", 0.05, 40);
  }

  spawn(): void {
    if (!this.ready) return;
    this.tone(500, 0.12, 0.12, "triangle", 0, 900);
    this.tone(900, 0.18, 0.1, "triangle", 0.08, 1400);
  }

  /** Your Phantom starts (only you hear this: enemies must not get an audio tell). */
  phantom(): void {
    if (!this.ready) return;
    const t = this.now;
    const n = this.noiseSrc(1.2);
    const bp = this.filtered("bandpass", 900, 1.5);
    bp.frequency.setValueAtTime(400, t);
    bp.frequency.exponentialRampToValueAtTime(3200, t + 0.35);
    n.connect(bp).connect(this.env(0.3, 0.05, 0.35, t)).connect(this.out);
    n.start(t, Math.random() * 0.5, 0.45);
    this.tone(660, 0.3, 0.08, "sine", 0.05, 990);
  }

  /** Data Core hum (B6a): a low two-tone drone, only ever heard as a residual echo of a carrier's trail. */
  hum(): void {
    if (!this.ready) return;
    this.tone(98, 0.55, 0.3, "sine", 0, 104);
    this.tone(147, 0.5, 0.16, "triangle", 0.02, 155);
  }

  /** Map event coming (B6b): three short beeps. */
  eventWarn(): void {
    if (!this.ready) return;
    for (let i = 0; i < 3; i++) this.tone(880, 0.09, 0.14, "square", i * 0.18);
  }

  /** Power Failure: the grid winds down with a thump. */
  powerDown(): void {
    if (!this.ready) return;
    this.tone(180, 1.4, 0.35, "sawtooth", 0, 30);
    this.tone(60, 0.5, 0.4, "sine", 0.05, 35);
    this.click(300, 0.25, 0.4);
  }

  /** Lockdown: a two-tone klaxon, then the doors slam. */
  klaxon(): void {
    if (!this.ready) return;
    for (let i = 0; i < 3; i++) {
      this.tone(420, 0.22, 0.16, "square", i * 0.5);
      this.tone(320, 0.22, 0.16, "square", i * 0.5 + 0.25);
    }
    this.tone(70, 0.3, 0.45, "sine", 0.3, 40);
    this.click(200, 0.2, 0.45, 0.3);
  }

  /** Alarm Sweep: a rising siren. */
  siren(): void {
    if (!this.ready) return;
    this.tone(500, 0.8, 0.16, "sawtooth", 0, 1100);
    this.tone(500, 0.8, 0.16, "sawtooth", 0.85, 1100);
  }

  /** The alarm pinged you: a sharp chirp (only you hear it). */
  pinged(): void {
    if (!this.ready) return;
    this.tone(1600, 0.07, 0.16, "square");
    this.tone(1600, 0.07, 0.16, "square", 0.1);
  }

  /** The event is over: power hum back / doors open. */
  eventEnd(): void {
    if (!this.ready) return;
    this.tone(120, 0.6, 0.2, "sine", 0, 240);
  }

  /** Scan Pulse: a sonar ping. */
  scan(): void {
    if (!this.ready) return;
    this.tone(1250, 0.5, 0.22, "sine", 0, 1180);
    this.tone(2500, 0.25, 0.06, "sine", 0.01);
  }

  /** Your bullet went through a phantom: a glassy shimmer instead of a hit sound. */
  ripple(): void {
    if (!this.ready) return;
    this.tone(2200, 0.12, 0.1, "sine", 0, 2600);
    this.tone(3300, 0.1, 0.05, "sine", 0.03, 3900);
  }

  dry(): void {
    if (this.ready) this.click(3200, 0.02, 0.35);
  }

  magOut(): void {
    if (!this.ready) return;
    this.click(1800, 0.03, 0.35);
    this.click(900, 0.06, 0.2, 0.05);
  }

  magIn(): void {
    if (!this.ready) return;
    this.click(1400, 0.035, 0.45);
    this.click(2600, 0.02, 0.3, 0.12); // bolt
  }

  shell(): void {
    if (this.ready) this.click(1100, 0.05, 0.4);
  }

  draw(): void {
    if (!this.ready) return;
    this.click(700, 0.08, 0.18);
    this.click(2200, 0.025, 0.2, 0.07);
  }
}
