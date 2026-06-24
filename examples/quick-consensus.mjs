// Quick consensus: resolve disagreement across a small fleet of agents in a few lines.
//
// Four agents label whether each code snippet is "safe" or "unsafe". Three are competent; one is a rubber stamp
// that always says "safe". BayesConsensus does not trust agents equally: it estimates each agent's reliability
// from the votes alone and returns a calibrated verdict per item.
//
// Run against the built artifact: node examples/quick-consensus.mjs

import { ConsensusModel } from "../dist/index.js";

const votes = [
  { item: "snippet-1", agent: "reviewer-a", label: "unsafe" },
  { item: "snippet-1", agent: "reviewer-b", label: "unsafe" },
  { item: "snippet-1", agent: "reviewer-c", label: "unsafe" },
  { item: "snippet-1", agent: "rubber-stamp", label: "safe" },

  { item: "snippet-2", agent: "reviewer-a", label: "safe" },
  { item: "snippet-2", agent: "reviewer-b", label: "safe" },
  { item: "snippet-2", agent: "reviewer-c", label: "safe" },
  { item: "snippet-2", agent: "rubber-stamp", label: "safe" },

  { item: "snippet-3", agent: "reviewer-a", label: "unsafe" },
  { item: "snippet-3", agent: "reviewer-b", label: "unsafe" },
  { item: "snippet-3", agent: "reviewer-c", label: "safe" },
  { item: "snippet-3", agent: "rubber-stamp", label: "safe" },
];

const model = new ConsensusModel({ labels: ["safe", "unsafe"] }).observeVotes(votes);

console.log("BayesConsensus quick consensus");
console.log("==============================");
for (const item of model.items()) {
  const result = model.consensus(item);
  const confidence = (result.confidence * 100).toFixed(1);
  const agreement = (result.agreement * 100).toFixed(0);
  console.log(
    `${item}: ${result.label} (confidence ${confidence}%, raw agreement ${agreement}%, votes ${result.votes})`,
  );
}
