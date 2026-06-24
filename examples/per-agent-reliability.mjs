// Per-agent reliability: the audit BayesConsensus produces as a side effect of reaching consensus.
//
// Dawid-Skene estimates a confusion matrix for every agent at the same time as it infers the true labels. The
// diagonal of that matrix is how often the agent agrees with the truth per class, and the weighted accuracy is
// a single reliability score. This is how you find the rubber stamp and the contrarian in your fleet.
//
// Run against the built artifact: node examples/per-agent-reliability.mjs

import { ConsensusModel } from "../dist/index.js";

const truth = { i1: "yes", i2: "no", i3: "yes", i4: "no", i5: "yes", i6: "no", i7: "yes", i8: "no" };
const votes = [];
for (const [item, answer] of Object.entries(truth)) {
  // three competent agents follow the truth
  for (const agent of ["expert-a", "expert-b", "expert-c"]) {
    votes.push({ item, agent, label: answer });
  }
  // one agent always says "yes" regardless of the truth
  votes.push({ item, agent: "always-yes", label: "yes" });
  // one agent flips a coin deterministically by item parity
  votes.push({ item, agent: "coin-flip", label: Number(item.slice(1)) % 2 === 0 ? "yes" : "no" });
}

const model = new ConsensusModel({ labels: ["yes", "no"] }).observeVotes(votes).fit();

console.log("BayesConsensus per-agent reliability");
console.log("====================================");
const ranking = model
  .agents()
  .map((agent) => ({ agent, reliability: model.reliability(agent) }))
  .sort((a, b) => b.reliability.accuracy - a.reliability.accuracy);

for (const { agent, reliability } of ranking) {
  const accuracy = (reliability.accuracy * 100).toFixed(1);
  const perClass = reliability.labels
    .map((l) => `${l} ${(reliability.perClassAccuracy[l] * 100).toFixed(0)}%`)
    .join(", ");
  console.log(`${agent.padEnd(11)} accuracy ${accuracy}%  (per class: ${perClass}, votes ${reliability.observations})`);
}
