// Per-agent confusion matrices, the reliability model. A confusion matrix theta has theta[c][k] = P(an agent
// outputs label k | the true label is c); each row is a distribution over the label space and the diagonal is
// the agent's per-class accuracy. Rows are smoothed with a Dirichlet prior so no entry is ever zero (one
// disagreeing vote must not zero out a whole class posterior), and a slightly dominant diagonal encodes the
// prior belief that an agent is better than random.

import { invariant } from "../errors.js";
import { safeLog } from "../mathspecial.js";

/** A K x K matrix of unnormalized soft counts, indexed `[trueClass][observedLabel]`. */
export type ConfusionCounts = number[][];
/** A row-stochastic K x K confusion matrix, indexed `[trueClass][observedLabel]`. */
export type ConfusionMatrix = number[][];

/**
 * The Dirichlet pseudocount matrix `beta[c][k] = 1 + (c === k ? diagonalPrior : 0)`. The flat base of one is a
 * uniform prior; the extra weight on the diagonal says agents are likelier right than wrong before any data.
 */
export function diagonalDirichletPrior(k: number, diagonalPrior: number): ConfusionCounts {
  invariant(Number.isInteger(k) && k >= 1, "INVALID_CONFIG", "label count must be a positive integer");
  invariant(
    diagonalPrior >= 0 && Number.isFinite(diagonalPrior),
    "INVALID_CONFIG",
    "diagonalPrior must be >= 0",
  );
  const prior: ConfusionCounts = [];
  for (let c = 0; c < k; c++) {
    const row = new Array<number>(k).fill(1);
    row[c] = 1 + diagonalPrior;
    prior.push(row);
  }
  return prior;
}

/** An all-zero K x K soft-count matrix. */
export function zeroCounts(k: number): ConfusionCounts {
  const counts: ConfusionCounts = [];
  for (let c = 0; c < k; c++) {
    counts.push(new Array<number>(k).fill(0));
  }
  return counts;
}

/**
 * Row-normalize soft counts plus a Dirichlet prior into a confusion matrix. Each row `c` becomes
 * `(prior[c][k] + counts[c][k]) / sum_k(prior[c][k] + counts[c][k])`, a proper distribution over labels.
 */
export function normalizeConfusion(counts: ConfusionCounts, prior: ConfusionCounts): ConfusionMatrix {
  const k = prior.length;
  const matrix: ConfusionMatrix = [];
  for (let c = 0; c < k; c++) {
    const countRow = counts[c] as number[];
    const priorRow = prior[c] as number[];
    let rowSum = 0;
    const row = new Array<number>(k);
    for (let j = 0; j < k; j++) {
      const value = (priorRow[j] as number) + (countRow[j] as number);
      row[j] = value;
      rowSum += value;
    }
    for (let j = 0; j < k; j++) {
      row[j] = (row[j] as number) / rowSum;
    }
    matrix.push(row);
  }
  return matrix;
}

/** The elementwise natural log of a confusion matrix, floored so every entry is finite. */
export function logConfusion(theta: ConfusionMatrix): number[][] {
  return theta.map((row) => row.map((p) => safeLog(p)));
}

/** The diagonal of a confusion matrix: the per-true-class accuracy. */
export function diagonal(theta: ConfusionMatrix): number[] {
  return theta.map((row, c) => row[c] as number);
}

/**
 * Overall accuracy: the confusion-matrix diagonal averaged over the class prior, the probability the agent is
 * right on a randomly drawn item.
 */
export function weightedAccuracy(theta: ConfusionMatrix, classPrior: readonly number[]): number {
  let accuracy = 0;
  for (let c = 0; c < theta.length; c++) {
    accuracy += (classPrior[c] as number) * ((theta[c] as number[])[c] as number);
  }
  return accuracy;
}
