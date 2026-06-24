// Diversity check: the independence test Dawid-Skene needs but does not perform.
//
// Dawid-Skene assumes agents err independently given the true label. A fleet of near-identical models breaks
// that assumption: they fail together, their agreement overstates the evidence, and the confidence is inflated.
// This example contrasts a diverse fleet with a correlated one, reads the diversity report, and shows how to
// discount an over-confident verdict back toward honesty with the effective number of independent voters.
//
// Run against the built artifact: node examples/diversity-check.mjs

import { ConsensusModel, diversityReport, temperDistribution } from "../dist/index.js";

const ITEMS = ["i1", "i2", "i3", "i4", "i5", "i6", "i7", "i8"];
const TRUTH = { i1: "yes", i2: "no", i3: "yes", i4: "no", i5: "yes", i6: "no", i7: "yes", i8: "no" };
const flip = (label) => (label === "yes" ? "no" : "yes");

// A diverse fleet: each agent makes its own independent mistakes.
const diverseWrong = { a: "i1", b: "i4", c: "i7" };
const diverse = [];
for (const agent of ["a", "b", "c"]) {
  for (const item of ITEMS) {
    diverse.push({ item, agent, label: diverseWrong[agent] === item ? flip(TRUTH[item]) : TRUTH[item] });
  }
}

// A correlated fleet: every agent makes the same mistakes (similar models, shared training data).
const sharedWrong = new Set(["i2", "i5", "i7"]);
const correlated = [];
for (const agent of ["a", "b", "c"]) {
  for (const item of ITEMS) {
    correlated.push({ item, agent, label: sharedWrong.has(item) ? flip(TRUTH[item]) : TRUTH[item] });
  }
}

const truthRef = new Map(Object.entries(TRUTH));

console.log("BayesConsensus diversity check");
console.log("==============================");

for (const [name, votes] of [
  ["diverse fleet", diverse],
  ["correlated fleet", correlated],
]) {
  const report = diversityReport(votes, truthRef);
  console.log(`\n${name}`);
  console.log(`  mean agreement       : ${report.meanAgreement.toFixed(2)}`);
  console.log(`  mean error correlation: ${report.meanErrorCorrelation.toFixed(2)}`);
  console.log(`  diversity            : ${report.diversity.toFixed(2)}`);
  console.log(`  effective voters     : ${report.effectiveVoters.toFixed(1)} of ${report.agents.length}`);
  console.log(`  independence holds   : ${report.independenceHolds}`);
  if (report.warning) {
    console.log(`  warning              : ${report.warning}`);
  }
}

// On the correlated fleet, the raw consensus confidence is inflated; discount it by the effective-voter ratio.
const model = new ConsensusModel({ labels: ["yes", "no"] }).observeVotes(correlated);
const verdict = model.consensus("i2");
const diag = diversityReport(correlated, truthRef);
const honest = temperDistribution(verdict.distribution, diag.confidenceDiscount);
console.log("\nDiscounting an over-confident verdict (correlated fleet, item i2)");
console.log(`  raw consensus        : ${verdict.label} at confidence ${verdict.confidence.toFixed(3)}`);
console.log(`  discount factor      : ${diag.confidenceDiscount.toFixed(2)}`);
console.log(`  discounted confidence: ${(honest[verdict.label]).toFixed(3)}`);
