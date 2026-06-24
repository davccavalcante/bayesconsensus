import { describe, expect, it } from "vitest";
import { BayesConsensusError } from "../src/errors.js";
import { agentId, itemId, label, VoteSet } from "../src/vote/index.js";

describe("branded identifiers", () => {
  it("brand non-empty strings and reject empties", () => {
    expect(agentId("a1")).toBe("a1");
    expect(itemId("i1")).toBe("i1");
    expect(label("yes")).toBe("yes");
    expect(() => agentId("")).toThrow();
    expect(() => itemId("")).toThrow();
    expect(() => label("")).toThrow();
  });
});

describe("VoteSet", () => {
  it("indexes votes into per-item sparse count vectors, missing votes first-class", () => {
    const set = new VoteSet(["yes", "no"]);
    set.add("i1", "a1", "yes").add("i1", "a2", "no").add("i2", "a1", "yes");
    expect(set.size).toBe(3);
    expect(set.labels()).toEqual(["yes", "no"]);
    expect(set.agents()).toEqual(["a1", "a2"]);
    expect(set.items()).toEqual(["i1", "i2"]);

    const indexed = set.index();
    expect(indexed.agentObservations).toEqual([2, 1]);
    // item i1: a1 -> yes, a2 -> no
    expect(indexed.observations[0]).toEqual([
      { agent: 0, counts: [1, 0] },
      { agent: 1, counts: [0, 1] },
    ]);
    // item i2: only a1 voted (a2 missing, no factor)
    expect(indexed.observations[1]).toEqual([{ agent: 0, counts: [1, 0] }]);
  });

  it("accumulates repeated votes from the same agent on the same item", () => {
    const set = new VoteSet(["yes", "no"]);
    set.add("i1", "a1", "yes").add("i1", "a1", "yes").add("i1", "a1", "no");
    const indexed = set.index();
    expect(indexed.observations[0]).toEqual([{ agent: 0, counts: [2, 1] }]);
  });

  it("discovers and sorts the label space when none is configured", () => {
    const set = new VoteSet();
    set.add("i1", "a1", "yes").add("i1", "a2", "maybe").add("i2", "a1", "no");
    expect(set.labels()).toEqual(["maybe", "no", "yes"]);
  });

  it("rejects a vote outside a configured label space", () => {
    const set = new VoteSet(["yes", "no"]);
    try {
      set.add("i1", "a1", "maybe");
      throw new Error("expected an invalid-label error");
    } catch (error) {
      expect(error).toBeInstanceOf(BayesConsensusError);
      expect((error as BayesConsensusError).code).toBe("INVALID_LABEL");
    }
  });

  it("rejects a duplicate configured label and an empty set", () => {
    expect(() => new VoteSet(["yes", "yes"])).toThrow();
    expect(() => new VoteSet().index()).toThrow();
  });
});
