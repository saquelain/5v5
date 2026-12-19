import type { WeaponId } from "@echo/shared";

/**
 * Synthesized sounds (TECH.md: no audio downloads in the MVP). Positional audio and echo
 * variants arrive with the Echo system in B4; B2 sounds are the local player's own.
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
};

export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  volume = 0.8;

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

  private get ready(): boolean {
    return !!this.ctx && this.ctx.state === "running";
  }

  private noiseSrc(rate = 1): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = rate;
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

  /** gain < 1 for other players' shots (distance only; 3D/HRTF positioning comes in B4). */
  gunshot(w: WeaponId, gain = 1): void {
    if (!this.ready) return;
    const c = this.ctx!;
    const out = c.createGain();
    out.gain.value = gain;
    out.connect(this.master);
    const v = VOICES[w];
    const t = c.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;
    // body
    const n = this.noiseSrc(jitter);
    n.connect(this.filtered("lowpass", v.lp * jitter)).connect(this.env(v.vol, 0.002, v.decay, t)).connect(out);
    n.start(t, Math.random() * 0.5, v.decay + 0.05);
    // crack
    const cr = this.noiseSrc(1.3);
    cr.connect(this.filtered("highpass", 2500)).connect(this.env(v.crack * v.vol, 0.001, 0.03, t)).connect(out);
    cr.start(t, Math.random() * 0.5, 0.05);
    // thump
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(v.thump * jitter, t);
    o.frequency.exponentialRampToValueAtTime(v.thump * 0.35, t + 0.12);
    o.connect(this.env(v.vol * 0.9, 0.002, 0.13, t)).connect(out);
    o.start(t);
    o.stop(t + 0.16);
    // room tail
    const tail = this.noiseSrc(0.6);
    tail.connect(this.filtered("lowpass", 700)).connect(this.env(v.vol * 0.25, 0.01, v.tail, t + 0.01)).connect(out);
    tail.start(t, Math.random() * 0.5, v.tail + 0.05);
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = "sine", delay = 0, endFreq?: number): void {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    o.connect(this.env(vol, 0.002, dur, t)).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private click(freq: number, dur: number, vol: number, delay = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const n = this.noiseSrc();
    n.connect(this.filtered("bandpass", freq, 2.5)).connect(this.env(vol, 0.001, dur, t)).connect(this.master);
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
    const t = this.ctx!.currentTime;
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
