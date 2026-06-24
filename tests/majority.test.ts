import { describe, expect, it } from "vitest";
import { initialSoftLabels, majorityVote, weightedVote } from "../src/majority/index.js";
import { VoteSet } from "../src/vote/index.js";

const votes = [
  { item: "i1", agent: "a", label: "yes" },
  { item: "i1", agent: "b", label: "yes" },
  { item: "i1", agent: "c", label: "no" },
  { item: "i2", agent: "a", label: "no" },
  { item: "i2", agent: "b", label: "no" },
];

describe("majorityVote", () => {
  it("returns the plurality label with its agreement and distribution", () => {
    const result = majorityVote(votes);
    const i1 = result.get("i1");
    expect(i1?.label).toBe("yes");
    expect(i1?.votes).toBe(3);
    expect(i1?.agreement).toBeCloseTo(2 / 3, 12);
    expect(i1?.distribution["yes"]).toBeCloseTo(2 / 3, 12);
    expect(result.get("i2")?.label).toBe("no");
  });

  it("breaks ties toward the lexicographically smaller label", () => {
    const tied = majorityVote([
      { item: "x", agent: "a", label: "yes" },
      { item: "x", agent: "b", label: "no" },
    ]);
    expect(tied.get("x")?.label).toBe("no");
  });
});

describe("weightedVote", () => {
  it("weights agents by their given reliability", () => {
    const result = weightedVote(votes, { c: 5 });
    // i1: yes weight 2, no weight 5 -> no wins
    expect(result.get("i1")?.label).toBe("no");
  });
});

describe("initialSoftLabels", () => {
  it("normalizes per-item total vote counts", () => {
    const indexed = new VoteSet(["yes", "no"]).addVotes(votes).index();
    const soft = initialSoftLabels(indexed);
    // i1: 2 yes, 1 no -> [2/3, 1/3]
    expect(soft[0]?.[0]).toBeCloseTo(2 / 3, 12);
    expect(soft[0]?.[1]).toBeCloseTo(1 / 3, 12);
    // i2: 0 yes, 2 no -> [0, 1]
    expect(soft[1]).toEqual([0, 1]);
  });
});
