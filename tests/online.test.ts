import { describe, expect, it } from "vitest";
import { fitDawidSkene } from "../src/dawidskene/index.js";
import { OnlineConsensus } from "../src/online/index.js";
import type { Vote } from "../src/types.js";

const TRUTH: Record<string, "yes" | "no"> = { i1: "yes", i2: "no", i3: "yes", i4: "no", i5: "yes", i6: "no" };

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

describe("OnlineConsensus", () => {
  it("recovers the same consensus as the batch fit when one iterated batch sees all votes", () => {
    const online = new OnlineConsensus({ labels: ["yes", "no"], emIterationsPerBatch: 50 });
    const verdicts = online.update(reliableMajorityVotes());
    const byItem = new Map(verdicts.map((v) => [v.item, v.label]));
    for (const [item, truth] of Object.entries(TRUTH)) {
      expect(byItem.get(item)).toBe(truth);
    }
    expect(online.reliability("r1").accuracy).toBeGreaterThan(0.8);
    expect(online.reliability("biased").accuracy).toBeLessThan(0.7);
    expect(online.agents().sort()).toEqual(["biased", "r1", "r2", "r3"]);

    // The online class prior is close to the batch fit's class prior on the same data.
    const fit = fitDawidSkene(reliableMajorityVotes(), { labels: ["yes", "no"] });
    const onlinePrior = online.classPrior();
    const batchYes = fit.classPrior[fit.labels.indexOf("yes" as never)] as number;
    expect(Math.abs((onlinePrior["yes"] as number) - batchYes)).toBeLessThan(0.15);
  });

  it("converges across incremental batches, one item at a time", () => {
    const online = new OnlineConsensus({ labels: ["yes", "no"], emIterationsPerBatch: 5 });
    let last: string | undefined;
    for (const [item, truth] of Object.entries(TRUTH)) {
      const batch: Vote[] = [
        { item, agent: "r1", label: truth },
        { item, agent: "r2", label: truth },
        { item, agent: "r3", label: truth },
        { item, agent: "biased", label: "yes" },
      ];
      const [verdict] = online.update(batch);
      last = verdict?.label;
    }
    expect(last).toBe(TRUTH["i6"]);
    expect(online.mass()).toBeCloseTo(6, 6);
    expect(online.reliability("r1").observations).toBe(6);
  });

  it("lets recent behavior dominate under exponential forgetting", () => {
    function run(forgetting: number): number {
      const online = new OnlineConsensus({ labels: ["yes", "no"], forgetting, emIterationsPerBatch: 5 });
      // Batch 1: the drifter is reliable. Anchors r1, r2 vote truth so the truth stays identifiable.
      online.update([
        { item: "a1", agent: "r1", label: "yes" },
        { item: "a1", agent: "r2", label: "yes" },
        { item: "a1", agent: "drifter", label: "yes" },
        { item: "a2", agent: "r1", label: "no" },
        { item: "a2", agent: "r2", label: "no" },
        { item: "a2", agent: "drifter", label: "no" },
      ]);
      // Batch 2: the drifter flips and is now wrong on both items.
      online.update([
        { item: "b1", agent: "r1", label: "yes" },
        { item: "b1", agent: "r2", label: "yes" },
        { item: "b1", agent: "drifter", label: "no" },
        { item: "b2", agent: "r1", label: "no" },
        { item: "b2", agent: "r2", label: "no" },
        { item: "b2", agent: "drifter", label: "yes" },
      ]);
      return online.reliability("drifter").accuracy;
    }
    const forgetful = run(0.2);
    const remembering = run(1);
    expect(forgetful).toBeLessThan(remembering);
  });

  it("rejects an invalid configuration and an out-of-space label", () => {
    expect(() => new OnlineConsensus({ labels: [] })).toThrow();
    expect(() => new OnlineConsensus({ labels: ["a", "a"] })).toThrow();
    expect(() => new OnlineConsensus({ labels: ["a"], forgetting: 0 })).toThrow();
    expect(() => new OnlineConsensus({ labels: ["a"], emIterationsPerBatch: 0 })).toThrow();
    const online = new OnlineConsensus({ labels: ["yes", "no"] });
    expect(() => online.update([{ item: "x", agent: "a", label: "maybe" }])).toThrow();
    expect(() => online.reliability("ghost")).toThrow();
    expect(online.update([])).toEqual([]);
  });
});
