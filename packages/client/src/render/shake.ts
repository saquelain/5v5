/**
 * B16b screen shake, render-only: it turns the drawn camera a little and never touches aim (the camera's angles are
 * rebuilt from input each frame, and shots use the sim's own aim). Trauma model (Eiserloh, GDC 2016): events add
 * trauma (0..1), it decays linearly, and the shake is trauma² × smooth noise, so small knocks barely register.
 * `?shake=0` turns it off (a "reduce screen shake" setting comes with B9's settings menu).
 */
export const SHAKE = {
  /** Trauma added per shot, by weapon. */
  fire: { carbine: 0.09, wasp: 0.06, breacher: 0.42, sidewinder: 0.12, longline: 0.5 } as Record<string, number>,
  /** Trauma per point of damage taken (a 30-damage hit ≈ 0.36). */
  perDamage: 0.012,
  /** Trauma lost per second. */
  decay: 1.8,
  /** Angles at full trauma (radians): ~0.9°, ~0.9°, ~1.7°. */
  pitch: 0.016,
  yaw: 0.016,
  roll: 0.03,
};

export class Shake {
  trauma = 0;
  private t = 0;
  /** B9a: the settings turn it off and on at any time. */
  constructor(public enabled: boolean) {}

  add(amount: number): void {
    if (this.enabled) this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt: number): void {
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - SHAKE.decay * dt);
  }

  /** The current angular offset. Smooth: sums of sines at unrelated frequencies (cheap stand-in for noise). */
  offset(): { pitch: number; yaw: number; roll: number } {
    const k = this.trauma * this.trauma;
    if (k === 0) return { pitch: 0, yaw: 0, roll: 0 };
    const n = (a: number, b: number, c: number): number => (Math.sin(this.t * a) + Math.sin(this.t * b + 1.3) * 0.6 + Math.sin(this.t * c + 2.1) * 0.3) / 1.9;
    return { pitch: SHAKE.pitch * k * n(37, 61, 89), yaw: SHAKE.yaw * k * n(41, 67, 83), roll: SHAKE.roll * k * n(29, 53, 97) };
  }
}
