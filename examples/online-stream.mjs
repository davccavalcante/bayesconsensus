// Online streaming: reliability that evolves with the data, and adapts when an agent drifts.
//
// The batch ConsensusModel re-fits from scratch on every query. OnlineConsensus instead keeps running
// sufficient statistics and folds each batch in with a warm-started EM step, so an agent's estimated reliability
// updates incrementally. With exponential forgetting it also adapts to non-stationarity: an agent whose accuracy
// degrades is tracked down rather than averaged with its past.
//
// Run against the built artifact: node examples/online-stream.mjs

import { OnlineConsensus } from "../dist/index.js";

console.log("BayesConsensus online streaming");
console.log("===============================");

// Two anchors always vote the truth so the truth stays identifiable; one agent drifts from reliable to wrong.
const truth = { t1: "yes", t2: "no", t3: "yes", t4: "no", t5: "yes", t6: "no", t7: "yes", t8: "no" };
const items = Object.keys(truth);

function streamBatch(online, item, drifterCorrect) {
  const t = truth[item];
  const drift = drifterCorrect ? t : t === "yes" ? "no" : "yes";
  const [verdict] = online.update([
    { item, agent: "anchor-1", label: t },
    { item, agent: "anchor-2", label: t },
    { item, agent: "drifter", label: drift },
  ]);
  return verdict;
}

const online = new OnlineConsensus({ labels: ["yes", "no"], forgetting: 0.6, emIterationsPerBatch: 5 });

console.log("\nstreaming items one batch at a time (drifter reliable for the first half)");
console.log("item   verdict   confidence   drifter accuracy");
console.log("------ --------- ------------ ----------------");
items.forEach((item, i) => {
  const drifterCorrect = i < items.length / 2; // reliable, then drifts to wrong
  const verdict = streamBatch(online, item, drifterCorrect);
  const accuracy = online.reliability("drifter").accuracy;
  console.log(
    `${item.padEnd(6)} ${verdict.label.padEnd(9)} ${verdict.confidence.toFixed(3).padStart(10)}   ${accuracy.toFixed(3).padStart(14)}`,
  );
});

console.log("");
console.log("Reading: the drifter's estimated accuracy climbs while it is reliable, then falls once it flips,");
console.log("because exponential forgetting lets the recent (wrong) batches outweigh the stale (correct) ones.");
console.log(`Final reliabilities: anchor-1 ${online.reliability("anchor-1").accuracy.toFixed(2)}, drifter ${online.reliability("drifter").accuracy.toFixed(2)}.`);
