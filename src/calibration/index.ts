// Calibration measurement. Dawid-Skene is only trustworthy if its consensus is more accurate than a blind
// majority and its confidence means what it says, so this module MEASURES both by simulation rather than
// asserting them: it draws true labels from a known prior, has simulated agents of known reliability vote, fits
// the model, and compares recovered accuracy against the truth plus the empirical calibration of the confidence.

import { ConsensusModel } from "../consensus/index.js";
import { invariant } from "../errors.js";
import { majorityVote } from "../majority/index.js";
import { sampleCategorical } from "../rng.js";
import type { ConsensusResult, Vote } from "../types.js";

/** A simulated multi-agent voting scenario with known ground truth. */
export interface SimulationSpec {
  readonly labels: readonly string[];
  readonly agents: number;
  readonly items: number;
  /** Class prevalence; defaults to uniform. */
  readonly classPrior?: readonly number[];
  /** Per-agent diagonal accuracy (probability of voting the true label); a number applies to all. Default 0.7. */
  readonly reliability?: number | readonly number[];
}

/** A simulated dataset: the votes and the hidden true label of each item. */
export interface Simulation {
  readonly votes: Vote[];
  readonly truth: Map<string, string>;
}

function agentConfusion(reliability: number, k: number): number[][] {
  const off = k > 1 ? (1 - reliability) / (k - 1) : 0;
  const theta: number[][] = [];
  for (let c = 0; c < k; c++) {
    const row = new Array<number>(k).fill(off);
    row[c] = reliability;
    theta.push(row);
  }
  return theta;
}

/** Draw a simulated voting scenario from a known prior and known per-agent reliabilities. */
export function simulateConsensus(spec: SimulationSpec, rng: () => number): Simulation {
  const k = spec.labels.length;
  invariant(k >= 1, "INVALID_CONFIG", "simulation needs at least one label");
  invariant(
    spec.agents >= 1 && spec.items >= 1,
    "INVALID_CONFIG",
    "simulation needs at least one agent and item",
  );
  const prior = spec.classPrior ?? new Array<number>(k).fill(1 / k);
  const reliabilities =
    typeof spec.reliability === "number"
      ? new Array<number>(spec.agents).fill(spec.reliability)
      : (spec.reliability ?? new Array<number>(spec.agents).fill(0.7));
  const confusion = Array.from({ length: spec.agents }, (_, j) =>
    agentConfusion(reliabilities[j] as number, k),
  );

  const votes: Vote[] = [];
  const truth = new Map<string, string>();
  for (let i = 0; i < spec.items; i++) {
    const item = `item-${i}`;
    const trueClass = sampleCategorical(rng, prior);
    truth.set(item, spec.labels[trueClass] as string);
    for (let j = 0; j < spec.agents; j++) {
      const voted = sampleCategorical(rng, (confusion[j] as number[][])[trueClass] as number[]);
      votes.push({ item, agent: `agent-${j}`, label: spec.labels[voted] as string });
    }
  }
  return { votes, truth };
}

/** Fraction of items whose consensus label matches the known true label. */
export function accuracyAgainstTruth(results: Iterable<ConsensusResult>, truth: Map<string, string>): number {
  let correct = 0;
  let total = 0;
  for (const result of results) {
    if (result.label === truth.get(result.item)) {
      correct += 1;
    }
    total += 1;
  }
  return total === 0 ? 0 : correct / total;
}

/** Multi-class Brier score of the posterior against the truth, lower is better calibrated. */
export function brierScore(results: Iterable<ConsensusResult>, truth: Map<string, string>): number {
  let sum = 0;
  let total = 0;
  for (const result of results) {
    const trueLabel = truth.get(result.item);
    for (const [labelValue, p] of Object.entries(result.distribution)) {
      const target = labelValue === trueLabel ? 1 : 0;
      sum += (p - target) * (p - target);
    }
    total += 1;
  }
  return total === 0 ? 0 : sum / total;
}

/** One bin of a reliability diagram: the items whose confidence fell in a range, and how often they were right. */
export interface ReliabilityBin {
  readonly lower: number;
  readonly upper: number;
  readonly meanConfidence: number;
  readonly accuracy: number;
  readonly count: number;
}

/** Bin the consensus results by confidence and report mean confidence versus empirical accuracy per bin. */
export function reliabilityBins(
  results: Iterable<ConsensusResult>,
  truth: Map<string, string>,
  bins = 10,
): ReliabilityBin[] {
  invariant(Number.isInteger(bins) && bins >= 1, "INVALID_CONFIG", "bins must be a positive integer");
  const sums = new Array<number>(bins).fill(0);
  const correct = new Array<number>(bins).fill(0);
  const counts = new Array<number>(bins).fill(0);
  for (const result of results) {
    let b = Math.floor(result.confidence * bins);
    if (b >= bins) {
      b = bins - 1;
    }
    sums[b] = (sums[b] as number) + result.confidence;
    counts[b] = (counts[b] as number) + 1;
    if (result.label === truth.get(result.item)) {
      correct[b] = (correct[b] as number) + 1;
    }
  }
  return Array.from({ length: bins }, (_, b) => {
    const count = counts[b] as number;
    return {
      lower: b / bins,
      upper: (b + 1) / bins,
      meanConfidence: count === 0 ? 0 : (sums[b] as number) / count,
      accuracy: count === 0 ? 0 : (correct[b] as number) / count,
      count,
    };
  });
}

/** The full calibration measurement of one simulated scenario. */
export interface CalibrationResult {
  readonly items: number;
  readonly agents: number;
  readonly dawidSkeneAccuracy: number;
  readonly majorityAccuracy: number;
  readonly brier: number;
  readonly bins: ReliabilityBin[];
}

/** Simulate a scenario, fit Dawid-Skene, and measure accuracy against the truth and confidence calibration. */
export function measureCalibration(spec: SimulationSpec, rng: () => number): CalibrationResult {
  const { votes, truth } = simulateConsensus(spec, rng);
  const model = new ConsensusModel({ labels: spec.labels });
  model.observeVotes(votes);
  const report = model.aggregate();
  const majority = majorityVote(votes);
  let majorityCorrect = 0;
  for (const [item, result] of majority) {
    if (result.label === truth.get(item)) {
      majorityCorrect += 1;
    }
  }
  return {
    items: spec.items,
    agents: spec.agents,
    dawidSkeneAccuracy: accuracyAgainstTruth(report.items, truth),
    majorityAccuracy: majority.size === 0 ? 0 : majorityCorrect / majority.size,
    brier: brierScore(report.items, truth),
    bins: reliabilityBins(report.items, truth),
  };
}
