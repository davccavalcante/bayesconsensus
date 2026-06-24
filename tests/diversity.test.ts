import { describe, expect, it } from "vitest";
import { ConsensusModel } from "../src/consensus/index.js";
import { diversityReport, temperDistribution } from "../src/diversity/index.js";
import type { Vote } from "../src/types.js";

const ITEMS = ["i1", "i2", "i3", "i4", "i5", "i6", "i7", "i8"];
const TRUTH: Record<string, "yes" | "no"> = {
  i1: "yes",
  i2: "no",
  i3: "yes",
  i4: "no",
  i5: "yes",
  i6: "no",
  i7: "yes",
  i8: "no",
};

/** An independent fleet: each agent errs on its own private set of items, uncorrelated with the others. */
function independentVotes(): { votes: Vote[]; reference: Map<string, string> } {
  const votes: Vote[] = [];
  const reference = new Map<string, string>();
  for (const item of ITEMS) {
    reference.set(item, TRUTH[item] as string);
  }
  const wrongItems: Record<string, string> = { a: "i1", b: "i4", c: "i7" };
  for (const agent of ["a", "b", "c"]) {
    for (const item of ITEMS) {
      const flip = wrongItems[agent] === item;
      const truth = TRUTH[item] as "yes" | "no";
      const label = flip ? (truth === "yes" ? "no" : "yes") : truth;
      votes.push({ item, agent, label });
    }
  }
  return { votes, reference };
}

/** A correlated fleet: every agent errs on the same items, the independence-breaking pattern. */
function correlatedVotes(): { votes: Vote[]; reference: Map<string, string> } {
  const votes: Vote[] = [];
  const reference = new Map<string, string>();
  for (const item of ITEMS) {
    reference.set(item, TRUTH[item] as string);
  }
  const sharedWrong = new Set(["i2", "i5"]);
  for (const agent of ["a", "b", "c"]) {
    for (const item of ITEMS) {
      const truth = TRUTH[item] as "yes" | "no";
      const label = sharedWrong.has(item) ? (truth === "yes" ? "no" : "yes") : truth;
      votes.push({ item, agent, label });
    }
  }
  return { votes, reference };
}

describe("diversityReport", () => {
  it("reports near-full diversity for an independent fleet", () => {
    const { votes, reference } = independentVotes();
    const report = diversityReport(votes, reference);
    expect(report.agents).toHaveLength(3);
    expect(report.meanErrorCorrelation).toBeLessThan(0.2);
    expect(report.diversity).toBeGreaterThan(0.8);
    expect(report.independenceHolds).toBe(true);
    expect(report.warning).toBeUndefined();
    expect(report.effectiveVoters).toBeGreaterThan(2.5);
    expect(report.confidenceDiscount).toBeGreaterThan(0.8);
  });

  it("flags a correlated fleet and shrinks the effective voter count", () => {
    const { votes, reference } = correlatedVotes();
    const report = diversityReport(votes, reference);
    expect(report.meanErrorCorrelation).toBeGreaterThan(0.5);
    expect(report.independenceHolds).toBe(false);
    expect(report.warning).toContain("conditional-independence");
    expect(report.effectiveVoters).toBeLessThan(3);
    expect(report.confidenceDiscount).toBeLessThan(1);
    expect(report.diversity).toBeLessThan(0.5);
  });

  it("returns a neutral report when no pair shares enough items", () => {
    const votes: Vote[] = [
      { item: "x", agent: "a", label: "yes" },
      { item: "y", agent: "b", label: "no" },
    ];
    const reference = new Map([
      ["x", "yes"],
      ["y", "no"],
    ]);
    const report = diversityReport(votes, reference);
    expect(report.pairwise).toHaveLength(0);
    expect(report.meanErrorCorrelation).toBe(0);
    expect(report.diversity).toBe(1);
    expect(report.independenceHolds).toBe(true);
  });

  it("marks a pair as non-estimable when an agent never errs", () => {
    const votes: Vote[] = [];
    const reference = new Map<string, string>();
    for (const item of ITEMS) {
      reference.set(item, TRUTH[item] as string);
      votes.push({ item, agent: "perfect", label: TRUTH[item] as string });
      votes.push({ item, agent: "noisy", label: item === "i3" ? "no" : (TRUTH[item] as string) });
    }
    const report = diversityReport(votes, reference);
    expect(report.pairwise).toHaveLength(1);
    expect(report.pairwise[0]?.errorCorrelation).toBeNull();
    expect(report.meanErrorCorrelation).toBe(0);
  });
});

describe("ConsensusModel.diversity", () => {
  it("surfaces lockstep agreement even when error-vs-consensus cannot, the documented limit", () => {
    // A unanimous correlated fleet agrees with the consensus it produces, so error correlation is invisible;
    // the reference-free meanAgreement still exposes the lockstep, and a trusted reference still catches it.
    const { votes, reference } = correlatedVotes();
    const model = new ConsensusModel({ labels: ["yes", "no"] }).observeVotes(votes);
    const viaConsensus = model.diversity();
    expect([...viaConsensus.agents].sort()).toEqual(["a", "b", "c"]);
    expect(viaConsensus.meanAgreement).toBeCloseTo(1, 12);
    expect(viaConsensus.independenceHolds).toBe(true); // honest: no correlated dissent against the consensus
    const viaTruth = diversityReport(votes, reference);
    expect(viaTruth.independenceHolds).toBe(false); // a trusted reference exposes the shared errors
  });

  it("flags a correlated dissenting bloc against the consensus", () => {
    const votes: Vote[] = [];
    for (const item of ITEMS) {
      const truth = TRUTH[item] as "yes" | "no";
      for (const agent of ["r1", "r2", "r3"]) {
        votes.push({ item, agent, label: truth });
      }
      // two agents that err together on the same items, dissenting from the reliable consensus
      const flipped =
        item === "i1" || item === "i2" || item === "i3" ? (truth === "yes" ? "no" : "yes") : truth;
      votes.push({ item, agent: "bloc-a", label: flipped });
      votes.push({ item, agent: "bloc-b", label: flipped });
    }
    const model = new ConsensusModel({ labels: ["yes", "no"] }).observeVotes(votes);
    const report = model.diversity();
    const blocPair = report.pairwise.find(
      (p) => (p.a === "bloc-a" && p.b === "bloc-b") || (p.a === "bloc-b" && p.b === "bloc-a"),
    );
    expect(blocPair?.errorCorrelation as number).toBeGreaterThan(0.5);
  });
});

describe("temperDistribution", () => {
  it("flattens an over-confident posterior toward uniform as the factor drops", () => {
    const sharp = { yes: 0.95, no: 0.05 };
    const tempered = temperDistribution(sharp, 0.4);
    expect(tempered["yes"] as number).toBeLessThan(0.95);
    expect(tempered["yes"] as number).toBeGreaterThan(0.5);
    expect((tempered["yes"] as number) + (tempered["no"] as number)).toBeCloseTo(1, 12);
  });

  it("returns the distribution unchanged at factor 1", () => {
    const dist = { a: 0.6, b: 0.3, c: 0.1 };
    const same = temperDistribution(dist, 1);
    expect(same["a"] as number).toBeCloseTo(0.6, 12);
    expect(same["b"] as number).toBeCloseTo(0.3, 12);
    expect(same["c"] as number).toBeCloseTo(0.1, 12);
  });
});
