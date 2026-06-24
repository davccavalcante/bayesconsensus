import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadVotes, readJsonFile } from "../src/node/index.js";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bayesconsensus-node-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("loadVotes", () => {
  it("loads from a JSON array", () => {
    const path = join(dir, "votes.json");
    writeFileSync(
      path,
      JSON.stringify([
        { item: "i1", agent: "a", label: "yes" },
        { item: "i1", agent: "b", label: "no" },
      ]),
    );
    expect(loadVotes(path)).toEqual([
      { item: "i1", agent: "a", label: "yes" },
      { item: "i1", agent: "b", label: "no" },
    ]);
  });

  it("loads from a CSV file", () => {
    const path = join(dir, "votes.csv");
    writeFileSync(path, "item,agent,label\ni1,a,yes\ni1,b,no\n");
    expect(loadVotes(path)).toEqual([
      { item: "i1", agent: "a", label: "yes" },
      { item: "i1", agent: "b", label: "no" },
    ]);
  });

  it("rejects a malformed row", () => {
    const path = join(dir, "bad.json");
    writeFileSync(path, JSON.stringify([{ item: "i1", agent: "a" }]));
    expect(() => loadVotes(path)).toThrow();
  });
});

describe("readJsonFile", () => {
  it("throws a typed error on invalid JSON and on a missing file", () => {
    const path = join(dir, "broken.json");
    writeFileSync(path, "{not json");
    expect(() => readJsonFile(path)).toThrow();
    expect(() => readJsonFile(join(dir, "absent.json"))).toThrow();
  });
});
