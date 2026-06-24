// Majority vote vs Dawid-Skene, the honest comparison.
//
// Plain majority vote weights every agent equally, so a bloc of unreliable agents can outvote the competent
// ones. Dawid-Skene learns who is reliable and down-weights the noise. The fair way to show the gap is on a
// fleet with mixed reliability and independent errors: this example simulates such a fleet with a fixed seed,
// then reports the accuracy of each method against the known ground truth.
//
// Run against the built artifact: node examples/majority-vs-dawidskene.mjs

import { measureCalibration, mulberry32 } from "../dist/index.js";

const spec = {
  labels: ["a", "b", "c"],
  agents: 7,
  items: 200,
  // three reliable agents, four near-random ones: the majority bloc is the unreliable side
  reliability: [0.9, 0.86, 0.82, 0.5, 0.45, 0.5, 0.4],
};

const result = measureCalibration(spec, mulberry32(2026));
const ds = (result.dawidSkeneAccuracy * 100).toFixed(1);
const mv = (result.majorityAccuracy * 100).toFixed(1);
const gain = ((result.dawidSkeneAccuracy - result.majorityAccuracy) * 100).toFixed(1);

console.log("BayesConsensus: majority vote vs Dawid-Skene");
console.log("============================================");
console.log(`fleet: ${spec.agents} agents, ${spec.items} items, labels ${spec.labels.join("/")}`);
console.log(`majority vote accuracy : ${mv}%`);
console.log(`Dawid-Skene accuracy   : ${ds}%`);
console.log(`Dawid-Skene advantage  : ${gain} percentage points`);
console.log(`Brier score (lower is better): ${result.brier.toFixed(4)}`);
