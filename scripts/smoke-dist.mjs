// Distribution smoke test. Exercises the compiled ESM and CJS artifacts, a few subpath exports, and the
// compiled CLI spawned as a single Node process (never the tsx wrapper, whose signal forwarding masks exit
// codes). Run after `pnpm run build`. Every check throws on failure so the script exits non-zero in CI.

import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function assert(condition, message) {
  if (!condition) {
    throw new Error(`smoke:dist assertion failed: ${message}`);
  }
}

// --- ESM imports from the built dist via the package self-reference (resolves through exports) ---
const { ConsensusModel } = await import("@takk/bayesconsensus");
const { fitDawidSkene } = await import("@takk/bayesconsensus/dawidskene");
const { majorityVote } = await import("@takk/bayesconsensus/majority");
const { AuditChain, verifyChain } = await import("@takk/bayesconsensus/audit");
const edge = await import("@takk/bayesconsensus/edge");

assert(typeof ConsensusModel === "function", "ConsensusModel is exported from the barrel");
assert(typeof fitDawidSkene === "function", "fitDawidSkene is exported from ./dawidskene");
assert(typeof majorityVote === "function", "majorityVote is exported from ./majority");
assert(typeof edge.ConsensusModel === "function", "edge barrel re-exports ConsensusModel");

// --- run a tiny Dawid-Skene consensus end to end ---
const model = new ConsensusModel({ labels: ["yes", "no"] });
for (const agent of ["a1", "a2", "a3"]) {
  model.observe("item-1", agent, "yes");
}
model.observe("item-1", "a4", "no");
model.observe("item-2", "a1", "no");
model.observe("item-2", "a2", "no");
model.observe("item-2", "a3", "yes");
model.fit();

const c1 = model.consensus("item-1");
assert(c1.label === "yes", "item-1 consensus is yes");
assert(c1.confidence > 0.5 && c1.confidence <= 1, "item-1 confidence is a calibrated probability");
assert(
  Math.abs(Object.values(c1.distribution).reduce((s, p) => s + p, 0) - 1) < 1e-9,
  "distribution sums to 1",
);

const rel = model.reliability("a1");
assert(rel.confusionMatrix.length === 2, "reliability exposes a K x K confusion matrix");
assert(rel.accuracy >= 0 && rel.accuracy <= 1, "agent accuracy is in [0, 1]");

const report = model.aggregate();
assert(report.items.length === 2, "aggregate reports both items");
assert(Number.isFinite(report.logLikelihood), "aggregate reports a finite log-likelihood");

// --- functional core mirrors the facade ---
const direct = fitDawidSkene(
  [
    { item: "x", agent: "a", label: "yes" },
    { item: "x", agent: "b", label: "yes" },
  ],
  { labels: ["yes", "no"] },
);
assert(direct.consensus.get("x")?.label === "yes", "fitDawidSkene returns a consensus map");

// --- majority baseline ---
const mv = majorityVote([
  { item: "x", agent: "a", label: "yes" },
  { item: "x", agent: "b", label: "no" },
  { item: "x", agent: "c", label: "yes" },
]);
assert(mv.get("x")?.label === "yes", "majorityVote returns the plurality label");

// --- audit chain over Web Crypto ---
const chain = new AuditChain();
await chain.append({ kind: "consensus", item: "item-1", label: "yes" });
const verified = await verifyChain(chain.toArray());
assert(verified.valid === true, "a fresh audit chain verifies");

// --- diversity diagnostic subpath ---
const { diversityReport, temperDistribution } = await import("@takk/bayesconsensus/diversity");
assert(typeof diversityReport === "function", "diversityReport is exported from ./diversity");
const div = model.diversity();
assert(div.diversity >= 0 && div.diversity <= 1, "diversity is in [0, 1]");
assert(div.effectiveVoters > 0, "diversity reports a positive effectiveVoters");
assert(div.confidenceDiscount > 0 && div.confidenceDiscount <= 1, "confidenceDiscount is in (0, 1]");
const tempered = temperDistribution({ yes: 0.9, no: 0.1 }, 0.5);
assert(Math.abs(tempered.yes + tempered.no - 1) < 1e-9, "tempered distribution sums to 1");

// --- online incremental subpath ---
const { OnlineConsensus } = await import("@takk/bayesconsensus/online");
const online = new OnlineConsensus({ labels: ["yes", "no"], emIterationsPerBatch: 10 });
const verdicts = online.update([
  { item: "o1", agent: "a", label: "yes" },
  { item: "o1", agent: "b", label: "yes" },
  { item: "o1", agent: "c", label: "no" },
]);
assert(verdicts.length === 1 && verdicts[0].label === "yes", "online.update returns the batch verdict");
assert(online.reliability("a").observations === 1, "online tracks per-agent observations");

// --- CJS require path ---
const cjs = require("@takk/bayesconsensus");
assert(typeof cjs.ConsensusModel === "function", "CJS require exposes ConsensusModel");

// --- compiled CLI spawned as a single Node process ---
const help = execFileSync(process.execPath, ["dist/cli/index.js", "--help"], { encoding: "utf8" });
assert(help.includes("bayesconsensus"), "CLI --help mentions the binary name");
const version = execFileSync(process.execPath, ["dist/cli/index.js", "--version"], {
  encoding: "utf8",
}).trim();
assert(version === "1.0.0", "CLI --version prints 1.0.0");

console.log("smoke:dist OK");
