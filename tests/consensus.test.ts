import { describe, expect, it } from "vitest";
import { ConsensusModel } from "../src/consensus/index.js";
import type { BayesConsensusError } from "../src/errors.js";
import type { Vote } from "../src/types.js";

const TRUTH: Record<string, "yes" | "no"> = { i1: "yes", i2: "no", i3: "yes", i4: "no", i5: "yes", i6: "no" };

function reliableMajorityVotes(): Vote[] {
  const votes: Vote[] = [];
  for (const [item, truth] of Object.entries(TRUTH)) {
    for (const agent of ["r1", "r2", "r3"]) {
      votes.push({ item, agent, label: truth });
    }
    votes.push({ item, agent: "biased", label: "yes" });
  }
  return votes;
}

function fitted(): ConsensusModel {
  const model = new ConsensusModel({ labels: ["yes", "no"] }).observeVotes(reliableMajorityVotes());
  return model.fit();
}

describe("ConsensusModel", () => {
  it("returns a calibrated consensus per item", () => {
    const model = fitted();
    const c2 = model.consensus("i2");
    expect(c2.label).toBe("no");
    expect(c2.votes).toBe(4);
    expect(c2.agreement).toBeCloseTo(0.75, 6);
    expect(c2.confidence).toBeGreaterThan(0.5);
    expect(c2.confidence).toBeLessThanOrEqual(1);
    expect(Math.abs(Object.values(c2.distribution).reduce((s, p) => s + p, 0) - 1)).toBeLessThan(1e-9);
    expect(c2.source).toBe("fitted");
  });

  it("exposes per-agent reliability", () => {
    const model = fitted();
    const reliable = model.reliability("r1");
    expect(reliable.confusionMatrix.length).toBe(2);
    expect(reliable.observations).toBe(6);
    expect(reliable.accuracy).toBeGreaterThan(0.8);
    expect(model.reliability("biased").accuracy).toBeLessThan(0.7);
  });

  it("aggregates the whole fleet", () => {
    const report = fitted().aggregate();
    expect(report.items.length).toBe(6);
    expect(report.agents.length).toBe(4);
    expect(report.converged).toBe(true);
    expect(Number.isFinite(report.logLikelihood)).toBe(true);
    expect(Math.abs(Object.values(report.classPrior).reduce((s, p) => s + p, 0) - 1)).toBeLessThan(1e-9);
  });

  it("fits lazily and round-trips through a snapshot", () => {
    const model = new ConsensusModel({ labels: ["yes", "no"] }).observeVotes(reliableMajorityVotes());
    const lazy = model.consensus("i1").label; // no explicit fit() call
    const restored = ConsensusModel.fromSnapshot(model.snapshot());
    expect(restored.consensus("i1").label).toBe(lazy);
    expect(restored.agents().sort()).toEqual(model.agents().sort());
  });

  it("throws for an unknown item, agent, or empty model", () => {
    const model = fitted();
    try {
      model.consensus("ghost");
      throw new Error("expected an invalid-item error");
    } catch (error) {
      expect((error as BayesConsensusError).code).toBe("INVALID_ITEM");
    }
    expect(() => model.reliability("ghost")).toThrow();
    expect(() => new ConsensusModel().consensus("x")).toThrow();
  });
});
