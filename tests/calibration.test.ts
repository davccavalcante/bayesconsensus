import { describe, expect, it } from "vitest";
import {
  accuracyAgainstTruth,
  brierScore,
  measureCalibration,
  reliabilityBins,
  simulateConsensus,
} from "../src/calibration/index.js";
import { mulberry32 } from "../src/rng.js";
import type { ConsensusResult } from "../src/types.js";

describe("simulateConsensus", () => {
  it("is deterministic for a given seed", () => {
    const spec = { labels: ["a", "b"], agents: 4, items: 10 };
    const a = simulateConsensus(spec, mulberry32(1));
    const b = simulateConsensus(spec, mulberry32(1));
    expect(a.votes).toEqual(b.votes);
    expect([...a.truth.entries()]).toEqual([...b.truth.entries()]);
    expect(a.votes.length).toBe(40);
  });
});

describe("measureCalibration", () => {
  it("Dawid-Skene is at least as accurate as majority vote under heterogeneous reliability", () => {
    const result = measureCalibration(
      {
        labels: ["a", "b", "c"],
        agents: 7,
        items: 80,
        reliability: [0.92, 0.88, 0.82, 0.5, 0.45, 0.5, 0.4],
      },
      mulberry32(2026),
    );
    expect(result.items).toBe(80);
    expect(result.agents).toBe(7);
    expect(result.dawidSkeneAccuracy).toBeGreaterThanOrEqual(result.majorityAccuracy);
    expect(result.dawidSkeneAccuracy).toBeGreaterThan(0.5);
    expect(result.brier).toBeGreaterThanOrEqual(0);
    expect(result.bins.length).toBe(10);
  });
});

describe("calibration metrics", () => {
  const results = [
    {
      item: "i1",
      label: "a",
      confidence: 0.9,
      distribution: { a: 0.9, b: 0.1 },
      votes: 3,
      agreement: 1,
      source: "fitted",
    },
    {
      item: "i2",
      label: "b",
      confidence: 0.6,
      distribution: { a: 0.4, b: 0.6 },
      votes: 3,
      agreement: 0.66,
      source: "fitted",
    },
  ] as unknown as ConsensusResult[];
  const truth = new Map([
    ["i1", "a"],
    ["i2", "a"],
  ]);

  it("accuracyAgainstTruth counts correct consensus labels", () => {
    expect(accuracyAgainstTruth(results, truth)).toBeCloseTo(0.5, 12);
  });

  it("brierScore measures the squared posterior error", () => {
    // i1: (0.9-1)^2 + (0.1-0)^2 = 0.02; i2: (0.4-1)^2 + (0.6-0)^2 = 0.72; mean = 0.37
    expect(brierScore(results, truth)).toBeCloseTo(0.37, 12);
  });

  it("reliabilityBins bucket by confidence", () => {
    const bins = reliabilityBins(results, truth, 10);
    expect(bins.length).toBe(10);
    expect(bins.reduce((sum, b) => sum + b.count, 0)).toBe(2);
  });
});
