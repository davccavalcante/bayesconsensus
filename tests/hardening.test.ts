import { describe, expect, it } from "vitest";
import { simulateConsensus } from "../src/calibration/index.js";
import { diagonalDirichletPrior } from "../src/confusion/index.js";
import { ConsensusModel } from "../src/consensus/index.js";
import { eStep, fitDawidSkene, mStep } from "../src/dawidskene/index.js";
import { OnlineConsensus } from "../src/online/index.js";
import { mulberry32 } from "../src/rng.js";
import type { Vote } from "../src/types.js";
import { VoteSet } from "../src/vote/index.js";

/** Assert the structural invariants every consensus verdict must satisfy. */
function assertValidVerdict(
  distribution: Readonly<Record<string, number>>,
  confidence: number,
  labels: string[],
): void {
  const values = Object.values(distribution);
  const sum = values.reduce((s, p) => s + p, 0);
  expect(Math.abs(sum - 1)).toBeLessThan(1e-9);
  for (const p of values) {
    expect(Number.isFinite(p)).toBe(true);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThanOrEqual(1 + 1e-12);
  }
  expect(confidence).toBeGreaterThan(0);
  expect(confidence).toBeLessThanOrEqual(1 + 1e-12);
  expect(Object.keys(distribution).every((l) => labels.includes(l))).toBe(true);
}

describe("degenerate inputs", () => {
  it("handles a single agent voting on a single item", () => {
    const fit = fitDawidSkene([{ item: "i", agent: "a", label: "yes" }], { labels: ["yes", "no"] });
    const verdict = fit.consensus.get("i");
    expect(verdict?.label).toBe("yes");
    assertValidVerdict(verdict?.distribution as Record<string, number>, verdict?.confidence as number, [
      "yes",
      "no",
    ]);
  });

  it("handles every agent disagreeing on one item", () => {
    const fit = fitDawidSkene(
      [
        { item: "i", agent: "a", label: "x" },
        { item: "i", agent: "b", label: "y" },
        { item: "i", agent: "c", label: "z" },
      ],
      { labels: ["x", "y", "z"] },
    );
    const verdict = fit.consensus.get("i");
    expect(["x", "y", "z"]).toContain(verdict?.label);
    assertValidVerdict(verdict?.distribution as Record<string, number>, verdict?.confidence as number, [
      "x",
      "y",
      "z",
    ]);
  });

  it("stays numerically stable when one agent votes thousands of times on an item", () => {
    const votes: Vote[] = [];
    for (let n = 0; n < 5000; n++) {
      votes.push({ item: "i", agent: "spammer", label: "yes" });
    }
    votes.push({ item: "i", agent: "lone", label: "no" });
    const fit = fitDawidSkene(votes, { labels: ["yes", "no"] });
    const verdict = fit.consensus.get("i");
    expect(verdict?.label).toBe("yes");
    expect(Number.isFinite(verdict?.confidence as number)).toBe(true);
    assertValidVerdict(verdict?.distribution as Record<string, number>, verdict?.confidence as number, [
      "yes",
      "no",
    ]);
  });

  it("handles a large label space", () => {
    const labels = Array.from({ length: 12 }, (_, k) => `c${k}`);
    const votes: Vote[] = [];
    for (let i = 0; i < 20; i++) {
      const truth = labels[i % labels.length] as string;
      for (const agent of ["a", "b", "c"]) {
        votes.push({ item: `i${i}`, agent, label: truth });
      }
    }
    const fit = fitDawidSkene(votes, { labels });
    expect(fit.labels).toHaveLength(12);
    for (let i = 0; i < 20; i++) {
      const verdict = fit.consensus.get(`i${i}`);
      assertValidVerdict(
        verdict?.distribution as Record<string, number>,
        verdict?.confidence as number,
        labels,
      );
    }
  });

  it("respects maxIterations of 1 without crashing", () => {
    const fit = fitDawidSkene(
      [
        { item: "i", agent: "a", label: "yes" },
        { item: "i", agent: "b", label: "no" },
      ],
      { labels: ["yes", "no"], maxIterations: 1 },
    );
    expect(fit.iterations).toBeLessThanOrEqual(1);
    expect(Number.isFinite(fit.logLikelihood)).toBe(true);
  });
});

describe("determinism", () => {
  it("produces bit-identical fits on the same votes", () => {
    const votes = simulateConsensus(
      { labels: ["a", "b", "c"], agents: 6, items: 40, reliability: [0.9, 0.8, 0.7, 0.6, 0.5, 0.5] },
      mulberry32(7),
    ).votes;
    const first = fitDawidSkene(votes, { labels: ["a", "b", "c"] });
    const second = fitDawidSkene(votes, { labels: ["a", "b", "c"] });
    expect(first.logLikelihood).toBe(second.logLikelihood);
    expect(first.iterations).toBe(second.iterations);
    for (const item of first.items) {
      expect(first.consensus.get(item)?.label).toBe(second.consensus.get(item)?.label);
      expect(first.consensus.get(item)?.confidence).toBe(second.consensus.get(item)?.confidence);
    }
  });

  it("round-trips a model through a snapshot identically", () => {
    const votes = simulateConsensus(
      { labels: ["yes", "no"], agents: 5, items: 30, reliability: 0.75 },
      mulberry32(11),
    ).votes;
    const model = new ConsensusModel({ labels: ["yes", "no"] }).observeVotes(votes);
    const restored = ConsensusModel.fromSnapshot(JSON.parse(JSON.stringify(model.snapshot())));
    for (const item of model.items()) {
      expect(restored.consensus(item).label).toBe(model.consensus(item).label);
      expect(restored.consensus(item).confidence).toBeCloseTo(model.consensus(item).confidence, 12);
    }
  });
});

describe("invariants over many random scenarios", () => {
  it("every verdict is a valid probability distribution and the log-likelihood is finite", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const labelCount = 2 + (seed % 4);
      const labels = Array.from({ length: labelCount }, (_, k) => `L${k}`);
      const agents = 3 + (seed % 5);
      const reliability = Array.from({ length: agents }, (_, j) => 0.4 + ((j * 7 + seed) % 50) / 100);
      const { votes } = simulateConsensus({ labels, agents, items: 25, reliability }, mulberry32(seed * 101));
      const fit = fitDawidSkene(votes, { labels });
      expect(Number.isFinite(fit.logLikelihood)).toBe(true);
      expect(Math.abs(fit.classPrior.reduce((s, p) => s + p, 0) - 1)).toBeLessThan(1e-9);
      for (const item of fit.items) {
        const verdict = fit.consensus.get(item);
        assertValidVerdict(
          verdict?.distribution as Record<string, number>,
          verdict?.confidence as number,
          labels,
        );
      }
      // confusion matrix rows are valid distributions
      for (const matrix of fit.confusion) {
        for (const row of matrix) {
          expect(Math.abs(row.reduce((s, p) => s + p, 0) - 1)).toBeLessThan(1e-9);
        }
      }
    }
  });

  it("keeps the marginal log-likelihood non-decreasing across EM sweeps on random data", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const labels = ["a", "b", "c"];
      const { votes } = simulateConsensus(
        { labels, agents: 5, items: 30, reliability: [0.9, 0.7, 0.6, 0.5, 0.45] },
        mulberry32(seed * 37),
      );
      const indexed = new VoteSet(labels).addVotes(votes).index();
      const prior = diagonalDirichletPrior(3, 1);
      let soft = indexed.items.map(() => [1 / 3, 1 / 3, 1 / 3]);
      let previous = Number.NEGATIVE_INFINITY;
      for (let sweep = 0; sweep < 8; sweep++) {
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
    }
  });

  it("online inference keeps verdicts valid under random batches and forgetting", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const labels = ["yes", "no"];
      const { votes } = simulateConsensus(
        { labels, agents: 4, items: 24, reliability: [0.85, 0.7, 0.6, 0.5] },
        mulberry32(seed * 53),
      );
      const online = new OnlineConsensus({ labels, forgetting: 0.8, emIterationsPerBatch: 3 });
      const byItem = new Map<string, Vote[]>();
      for (const vote of votes) {
        const list = byItem.get(vote.item) ?? [];
        list.push(vote);
        byItem.set(vote.item, list);
      }
      for (const batch of byItem.values()) {
        for (const verdict of online.update(batch)) {
          assertValidVerdict(verdict.distribution, verdict.confidence, labels);
        }
      }
      for (const agent of online.agents()) {
        const rel = online.reliability(agent);
        expect(rel.accuracy).toBeGreaterThanOrEqual(0);
        expect(rel.accuracy).toBeLessThanOrEqual(1);
      }
    }
  });
});
