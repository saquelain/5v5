import { describe, expect, it } from "vitest";
import { AutoQuality, QUALITY, initialQuality } from "../src/render/quality";

describe("graphics quality (B16a)", () => {
  const run = (aq: AutoQuality, ms: number, n: number, playing = true): void => {
    for (let i = 0; i < n; i++) aq.frame(ms, playing);
  };
  const warm = Math.ceil((QUALITY.warmupS * 1000) / 16) + 1;

  it("drops to low once when the median frame is too slow, and only after the warm-up", () => {
    let drops = 0;
    const aq = new AutoQuality(() => drops++, true);
    run(aq, 40, Math.ceil((QUALITY.warmupS * 1000) / 40)); // warm-up frames don't count
    expect(drops).toBe(0);
    run(aq, 40, QUALITY.sampleFrames);
    expect(drops).toBe(1);
    run(aq, 40, QUALITY.sampleFrames * 2);
    expect(drops).toBe(1);
  });

  it("keeps high at 60 fps, with a few hitches; ignores time not spent playing; can be switched off", () => {
    let drops = 0;
    const ok = new AutoQuality(() => drops++, true);
    run(ok, 16, warm);
    for (let i = 0; i < QUALITY.sampleFrames; i++) ok.frame(i % 10 === 0 ? 80 : 16, true); // 10 % hitches
    expect(drops).toBe(0);
    const menu = new AutoQuality(() => drops++, true);
    run(menu, 100, 2000, false); // on the menu / tab hidden: never judged
    expect(drops).toBe(0);
    const off = new AutoQuality(() => drops++, false); // ?quality= forced it
    run(off, 100, 2000);
    expect(drops).toBe(0);
  });

  it("?quality= forces a setting; otherwise high", () => {
    expect(initialQuality(new URLSearchParams("quality=low"))).toEqual({ quality: "low", forced: true });
    expect(initialQuality(new URLSearchParams("quality=high"))).toEqual({ quality: "high", forced: true });
    expect(initialQuality(new URLSearchParams("quality=ultra"))).toEqual({ quality: "high", forced: false });
  });
});
