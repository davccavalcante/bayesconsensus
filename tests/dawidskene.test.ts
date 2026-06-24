import { describe, expect, it } from "vitest";
import { diagonalDirichletPrior } from "../src/confusion/index.js";
import { eStep, fitDawidSkene, mStep } from "../src/dawidskene/index.js";
import type { Vote } from "../src/types.js";
import { VoteSet } from "../src/vote/index.js";

const TRUTH: Record<string, "yes" | "no"> = {
  i1: "yes",
  i2: "no",
  i3: "yes",
  i4: "no",
  i5: "yes",
  i6: "no",
};

/** Three reliable agents that always vote the truth, plus one biased agent that always votes "yes". */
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

describe("fitDawidSkene", () => {
  it("recovers the true label and per-agent reliability", () => {
    const fit = fitDawidSkene(reliableMajorityVotes(), { labels: ["yes", "no"] });
    expect(fit.converged).toBe(true);
    expect(Number.isFinite(fit.logLikelihood)).toBe(true);
    for (const [item, truth] of Object.entries(TRUTH)) {
      expect(fit.consensus.get(item)?.label).toBe(truth);
      expect(fit.consensus.get(item)?.confidence as number).toBeGreaterThan(0.5);
    }
    // reliable agents end with a near-identity confusion matrix; the biased agent does not.
    const reliable = fit.agents.indexOf("r1" as never);
    const biased = fit.agents.indexOf("biased" as never);
    expect((fit.confusion[reliable] as number[][])[0]?.[0]).toBeGreaterThan(0.8);
    expect((fit.confusion[biased] as number[][])[1]?.[1]).toBeLessThan(0.5);
  });

  it("returns a confident unanimous consensus", () => {
    const fit = fitDawidSkene(
      [
        { item: "x", agent: "a", label: "yes" },
        { item: "x", agent: "b", label: "yes" },
        { item: "x", agent: "c", label: "yes" },
      ],
      { labels: ["yes", "no"] },
    );
    expect(fit.consensus.get("x")?.label).toBe("yes");
    expect(fit.consensus.get("x")?.confidence as number).toBeGreaterThan(0.9);
  });

  it("supports hard (Fast Dawid-Skene) mode", () => {
    const fit = fitDawidSkene(reliableMajorityVotes(), { labels: ["yes", "no"], mode: "hard" });
    for (const [item, truth] of Object.entries(TRUTH)) {
      expect(fit.consensus.get(item)?.label).toBe(truth);
    }
  });

  it("rejects an empty vote set and an invalid config", () => {
    expect(() => fitDawidSkene([], { labels: ["yes", "no"] })).toThrow();
    expect(() => fitDawidSkene([{ item: "x", agent: "a", label: "yes" }], { tolerance: 0 })).toThrow();
  });
});

describe("eStep and mStep", () => {
  it("the marginal log-likelihood does not decrease across an EM sweep", () => {
    const indexed = new VoteSet(["yes", "no"]).addVotes(reliableMajorityVotes()).index();
    const prior = diagonalDirichletPrior(2, 1);
    // start from a uniform soft labeling
    let soft = indexed.items.map(() => [0.5, 0.5]);
    let previous = Number.NEGATIVE_INFINITY;
    for (let sweep = 0; sweep < 5; sweep++) {
      const m = mStep(indexed, soft, prior, 1);
      const e = eStep(
        indexed,
        m.classPrior,
        m.confusion.map((c) => c.map((row) => row.map((p) => Math.log(p)))),
        "soft",
      );
      expect(e.logLikelihood).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = e.logLikelihood;
      soft = e.softLabels;
    }
  });
});
