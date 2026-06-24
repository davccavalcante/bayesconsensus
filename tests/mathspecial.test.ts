import { describe, expect, it } from "vitest";
import { argmax, clamp, EPSILON, logSumExp, safeLog, softmaxFromLog } from "../src/mathspecial.js";

describe("clamp", () => {
  it("clamps into the interval", () => {
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(clamp(2, 0, 1)).toBe(1);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });
});

describe("safeLog", () => {
  it("floors a zero probability instead of returning -Infinity", () => {
    expect(safeLog(0)).toBeCloseTo(Math.log(EPSILON), 12);
    expect(safeLog(0.5)).toBeCloseTo(Math.log(0.5), 12);
    expect(Number.isFinite(safeLog(0))).toBe(true);
  });
});

describe("logSumExp", () => {
  it("matches log of the summed exponentials", () => {
    expect(logSumExp([0, 0, 0])).toBeCloseTo(Math.log(3), 12);
    expect(logSumExp([Number.NEGATIVE_INFINITY, 0])).toBeCloseTo(0, 12);
    expect(logSumExp([])).toBe(Number.NEGATIVE_INFINITY);
  });

  it("is stable for large magnitudes", () => {
    expect(logSumExp([1000, 1000])).toBeCloseTo(1000 + Math.log(2), 9);
  });
});

describe("softmaxFromLog", () => {
  it("normalizes log-weights to a distribution", () => {
    const p = softmaxFromLog([0, 0, 0]);
    expect(p[0]).toBeCloseTo(1 / 3, 12);
    expect(p[1]).toBeCloseTo(1 / 3, 12);
    expect(p[2]).toBeCloseTo(1 / 3, 12);
    expect(p.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 12);
    const q = softmaxFromLog([Math.log(1), Math.log(3)]);
    expect(q[0]).toBeCloseTo(0.25, 12);
    expect(q[1]).toBeCloseTo(0.75, 12);
  });

  it("falls back to uniform when every weight is -Infinity", () => {
    expect(softmaxFromLog([Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY])).toEqual([0.5, 0.5]);
  });
});

describe("argmax", () => {
  it("returns the index of the largest element, ties to the lowest index", () => {
    expect(argmax([1, 3, 2])).toBe(1);
    expect(argmax([5, 5, 1])).toBe(0);
  });
});
