import { describe, expect, it } from "vitest";
import { mulberry32, sampleCategorical, sampleInt } from "../src/rng.js";

describe("mulberry32", () => {
  it("is deterministic for a given seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = [a(), a(), a()];
    const seqB = [b(), b(), b()];
    expect(seqA).toEqual(seqB);
    for (const value of seqA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe("sampleCategorical", () => {
  it("respects the distribution over many draws", () => {
    const rng = mulberry32(7);
    const counts = [0, 0, 0];
    for (let i = 0; i < 6000; i++) {
      const idx = sampleCategorical(rng, [0.2, 0.3, 0.5]);
      counts[idx] = (counts[idx] ?? 0) + 1;
    }
    expect((counts[0] as number) / 6000).toBeGreaterThan(0.15);
    expect((counts[2] as number) / 6000).toBeGreaterThan(0.42);
    expect((counts[2] as number) / 6000).toBeLessThan(0.58);
  });

  it("always returns a valid index", () => {
    const rng = mulberry32(1);
    for (let i = 0; i < 100; i++) {
      const k = sampleCategorical(rng, [0.5, 0.5]);
      expect(k === 0 || k === 1).toBe(true);
    }
    expect(sampleInt(() => 0.99, 4)).toBe(3);
  });
});
