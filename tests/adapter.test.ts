import { describe, expect, it } from "vitest";
import {
  bayesConsensusTool,
  describeTool,
  parseConsensusInput,
  runTool,
  TOOL_NAME,
  toJsonSafe,
} from "../src/adapter/index.js";
import type { ConsensusReport, ConsensusResult } from "../src/types.js";

const votes = [
  { item: "i1", agent: "a", label: "yes" },
  { item: "i1", agent: "b", label: "yes" },
  { item: "i1", agent: "c", label: "no" },
];

describe("toJsonSafe", () => {
  it("replaces non-finite numbers with null and recurses", () => {
    expect(toJsonSafe({ a: Number.NaN, b: [1, Number.POSITIVE_INFINITY], c: "x" })).toEqual({
      a: null,
      b: [1, null],
      c: "x",
    });
  });
});

describe("parseConsensusInput", () => {
  it("parses votes and options", () => {
    const parsed = parseConsensusInput({ votes, labels: ["yes", "no"], query: "i1", mode: "soft" });
    expect(parsed.votes).toHaveLength(3);
    expect(parsed.labels).toEqual(["yes", "no"]);
    expect(parsed.query).toBe("i1");
    expect(parsed.mode).toBe("soft");
  });

  it("rejects malformed input", () => {
    expect(() => parseConsensusInput(null)).toThrow();
    expect(() => parseConsensusInput({ votes: [] })).toThrow();
    expect(() => parseConsensusInput({ votes: [{ item: "i", agent: "a" }] })).toThrow();
    expect(() => parseConsensusInput({ votes, mode: "fuzzy" })).toThrow();
  });
});

describe("runTool", () => {
  it("returns one item's consensus when a query is supplied", () => {
    const result = runTool({ votes, labels: ["yes", "no"], query: "i1" }) as ConsensusResult;
    expect(result.item).toBe("i1");
    expect(result.label).toBe("yes");
    expect(result.votes).toBe(3);
  });

  it("returns the full report without a query", () => {
    const result = runTool({ votes, labels: ["yes", "no"] }) as ConsensusReport;
    expect(result.items).toHaveLength(1);
    expect(result.agents).toHaveLength(3);
  });
});

describe("tool descriptor", () => {
  it("exposes a stable name and a JSON-safe handler", () => {
    expect(TOOL_NAME).toBe("bayes_consensus");
    expect(describeTool().name).toBe(TOOL_NAME);
    expect(bayesConsensusTool.name).toBe(TOOL_NAME);
    const output = bayesConsensusTool.handler({ votes, labels: ["yes", "no"], query: "i1" });
    expect(JSON.stringify(output)).toContain('"item":"i1"');
  });
});
