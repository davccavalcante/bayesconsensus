// Value benchmark: how much accuracy does Dawid-Skene buy over majority vote, and when.
//
// Majority vote is the free baseline. Dawid-Skene pays a small compute cost to learn per-agent reliability. The
// payoff grows with the spread of reliability across the fleet and shrinks when every agent is equally good. We
// sweep several regimes, average over many seeds for a stable estimate, and report the accuracy of both methods
// against the known ground truth plus the calibration (Brier) of the Dawid-Skene posterior.
//
// Run against the built artifact: node benchmarks/value-benchmark.mjs

import { measureCalibration, mulberry32 } from "../dist/index.js";

const SEEDS = 25;

const regimes = [
  {
    name: "uniform-strong",
    note: "every agent is competent; little room to improve",
    spec: { labels: ["a", "b"], agents: 7, items: 150, reliability: 0.85 },
  },
  {
    name: "uniform-weak",
    note: "every agent is barely better than chance",
    spec: { labels: ["a", "b"], agents: 7, items: 150, reliability: 0.6 },
  },
  {
    name: "mixed-binary",
    note: "reliable minority against an unreliable majority bloc",
    spec: { labels: ["a", "b"], agents: 7, items: 150, reliability: [0.92, 0.88, 0.85, 0.5, 0.5, 0.45, 0.4] },
  },
  {
    name: "mixed-ternary",
    note: "three classes, heterogeneous reliability",
    spec: { labels: ["a", "b", "c"], agents: 7, items: 150, reliability: [0.9, 0.86, 0.82, 0.5, 0.45, 0.5, 0.4] },
  },
];

function mean(values) {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

console.log("BayesConsensus value benchmark");
console.log("==============================");
console.log(`averaged over ${SEEDS} seeds per regime`);
console.log("");
console.log("regime          majority   dawid-skene   advantage   brier");
console.log("--------------- ---------- ------------- ----------- -------");

for (const regime of regimes) {
  const dsScores = [];
  const mvScores = [];
  const brierScores = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const result = measureCalibration(regime.spec, mulberry32(seed * 7919));
    dsScores.push(result.dawidSkeneAccuracy);
    mvScores.push(result.majorityAccuracy);
    brierScores.push(result.brier);
  }
  const mv = mean(mvScores);
  const ds = mean(dsScores);
  const advantage = (ds - mv) * 100;
  const sign = advantage >= 0 ? "+" : "";
  console.log(
    `${regime.name.padEnd(15)} ${(mv * 100).toFixed(1).padStart(8)}%  ${(ds * 100).toFixed(1).padStart(10)}%  ${`${sign}${advantage.toFixed(1)}`.padStart(8)} pp  ${mean(brierScores).toFixed(4)}`,
  );
}

console.log("");
console.log("Reading: the advantage is largest in the mixed regimes, where reliability varies across the fleet");
console.log("and Dawid-Skene can down-weight the unreliable agents. When every agent is equally competent");
console.log("(uniform-strong) there is no reliability signal and the two methods tie. When every agent is");
console.log("equally weak (uniform-weak) there is still no signal to learn, and Dawid-Skene can latch onto");
console.log("noise and underperform plain majority: use the simple baseline when you expect a uniform fleet.");
