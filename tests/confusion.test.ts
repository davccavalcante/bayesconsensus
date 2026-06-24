import { describe, expect, it } from "vitest";
import {
  diagonal,
  diagonalDirichletPrior,
  logConfusion,
  normalizeConfusion,
  weightedAccuracy,
  zeroCounts,
} from "../src/confusion/index.js";

describe("diagonalDirichletPrior", () => {
  it("is uniform with a dominant diagonal", () => {
    const prior = diagonalDirichletPrior(2, 1);
    expect(prior).toEqual([
      [2, 1],
      [1, 2],
    ]);
    expect(() => diagonalDirichletPrior(0, 1)).toThrow();
    expect(() => diagonalDirichletPrior(2, -1)).toThrow();
  });
});

describe("normalizeConfusion", () => {
  it("row-normalizes counts plus the prior into a stochastic matrix", () => {
    const counts = [
      [8, 0],
      [0, 8],
    ];
    const theta = normalizeConfusion(counts, diagonalDirichletPrior(2, 1));
    // row 0: (2+8, 1+0) / 11 = [10/11, 1/11]
    expect(theta[0]?.[0]).toBeCloseTo(10 / 11, 12);
    expect(theta[0]?.[1]).toBeCloseTo(1 / 11, 12);
    for (const row of theta) {
      expect(row.reduce((s, p) => s + p, 0)).toBeCloseTo(1, 12);
    }
  });

  it("never yields a zero entry, so a log is finite", () => {
    const theta = normalizeConfusion(zeroCounts(2), diagonalDirichletPrior(2, 1));
    for (const row of logConfusion(theta)) {
      for (const v of row) {
        expect(Number.isFinite(v)).toBe(true);
      }
    }
  });
});

describe("diagonal and weightedAccuracy", () => {
  it("reads the diagonal and the prior-weighted accuracy", () => {
    const theta = [
      [0.9, 0.1],
      [0.2, 0.8],
    ];
    expect(diagonal(theta)).toEqual([0.9, 0.8]);
    expect(weightedAccuracy(theta, [0.5, 0.5])).toBeCloseTo(0.85, 12);
    expect(weightedAccuracy(theta, [1, 0])).toBeCloseTo(0.9, 12);
  });
});
