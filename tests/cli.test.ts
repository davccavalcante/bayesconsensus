import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditChain } from "../src/audit/index.js";
import { type CliIO, run } from "../src/cli/commands.js";

let dir: string;
let votesPath: string;

function capture(): { io: CliIO; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { write: (line) => out.push(line), error: (line) => err.push(line) }, out, err };
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bayesconsensus-cli-"));
  votesPath = join(dir, "votes.json");
  const votes = [];
  for (const item of ["i1", "i2", "i3", "i4"]) {
    const truth = item === "i1" || item === "i3" ? "yes" : "no";
    for (const agent of ["r1", "r2", "r3"]) {
      votes.push({ item, agent, label: truth });
    }
    votes.push({ item, agent: "biased", label: "yes" });
  }
  writeFileSync(votesPath, JSON.stringify(votes));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("BayesConsensus CLI", () => {
  it("prints help and version", async () => {
    const help = capture();
    expect(await run(["--help"], help.io)).toBe(0);
    expect(help.out.join("\n")).toContain("bayesconsensus <command>");

    const version = capture();
    expect(await run(["--version"], version.io)).toBe(0);
    expect(version.out).toEqual(["1.0.0"]);

    const bare = capture();
    expect(await run([], bare.io)).toBe(0);
    expect(bare.out.join("\n")).toContain("Commands:");
  });

  it("aggregates a votes file", async () => {
    const { io, out } = capture();
    expect(await run(["aggregate", votesPath, "--labels", "yes,no"], io)).toBe(0);
    expect(out.join("\n")).toContain("class prior");
    expect(out.join("\n")).toContain("item i2: no");
  });

  it("prints one item consensus as JSON", async () => {
    const { io, out } = capture();
    expect(await run(["consensus", votesPath, "i1", "--labels", "yes,no", "--json"], io)).toBe(0);
    const parsed = JSON.parse(out.join("\n")) as { item: string; label: string };
    expect(parsed.item).toBe("i1");
    expect(parsed.label).toBe("yes");
  });

  it("prints per-agent reliability", async () => {
    const { io, out } = capture();
    expect(await run(["reliability", votesPath, "--labels", "yes,no"], io)).toBe(0);
    expect(out.join("\n")).toContain("agent r1: accuracy");
  });

  it("exits 2 on an unknown command and an invalid mode", async () => {
    const unknown = capture();
    expect(await run(["frobnicate"], unknown.io)).toBe(2);
    expect(unknown.err.join("\n")).toContain("unknown command");

    const badMode = capture();
    expect(await run(["aggregate", votesPath, "--mode", "fuzzy"], badMode.io)).toBe(2);
  });

  it("verifies a valid audit chain and rejects a broken one", async () => {
    const chain = new AuditChain();
    await chain.append({ event: "consensus" });
    await chain.append({ event: "decision" });
    const validPath = join(dir, "chain.json");
    writeFileSync(validPath, JSON.stringify(chain.toArray()));
    const ok = capture();
    expect(await run(["audit-verify", validPath], ok.io)).toBe(0);
    expect(ok.out.join("\n")).toContain("valid");

    const entries = chain.toArray();
    const brokenPath = join(dir, "broken-chain.json");
    writeFileSync(
      brokenPath,
      JSON.stringify([{ ...entries[0], payload: { event: "tampered" } }, entries[1]]),
    );
    const broken = capture();
    expect(await run(["audit-verify", brokenPath], broken.io)).toBe(20);
    expect(broken.out.join("\n")).toContain("BROKEN");
  });
});
