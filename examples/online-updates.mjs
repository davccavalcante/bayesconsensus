// Online updates: confidence sharpens as more votes arrive, and the model serializes for free.
//
// A consensus model is not a one-shot batch job. You observe votes as your agents report them, query the
// current verdict at any time, and the calibrated confidence tightens as evidence accumulates. The full state
// is the label space plus the votes, so a snapshot round-trips through JSON with no hidden state.
//
// Run against the built artifact: node examples/online-updates.mjs

import { ConsensusModel } from "../dist/index.js";

const model = new ConsensusModel({ labels: ["approve", "reject"] });

function report(stage) {
  const result = model.consensus("pull-request-42");
  const confidence = (result.confidence * 100).toFixed(1);
  console.log(`${stage.padEnd(28)} -> ${result.label} (confidence ${confidence}%, votes ${result.votes})`);
}

console.log("BayesConsensus online updates");
console.log("=============================");

model.observe("pull-request-42", "agent-1", "approve");
model.observe("pull-request-42", "agent-2", "reject");
report("after 2 split votes");

model.observe("pull-request-42", "agent-3", "approve");
model.observe("pull-request-42", "agent-4", "approve");
report("after 2 more approvals");

model.observe("pull-request-42", "agent-5", "approve");
report("after a fifth approval");

// Persist and restore: the snapshot is plain JSON.
const snapshot = model.snapshot();
const json = JSON.stringify(snapshot);
const restored = ConsensusModel.fromSnapshot(JSON.parse(json));
const same = restored.consensus("pull-request-42").label === model.consensus("pull-request-42").label;
console.log(`snapshot bytes: ${json.length}, restored verdict matches: ${same}`);
