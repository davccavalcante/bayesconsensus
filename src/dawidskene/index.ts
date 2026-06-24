// The Dawid and Skene (1979) EM algorithm, the inference core. It estimates, from the votes alone and with no
// ground truth, the latent true label of every item AND each agent's confusion matrix, by alternating an
// E-step (the posterior over true labels given the current confusion matrices, in log-space) with an M-step
// (re-estimate the confusion matrices and class prior from the soft labels). The marginal log-likelihood is
// monotone non-decreasing across iterations and is the convergence signal.

import {
  type ConfusionCounts,
  diagonalDirichletPrior,
  logConfusion as logOf,
  normalizeConfusion,
  zeroCounts,
} from "../confusion/index.js";
import { invariant } from "../errors.js";
import { initialSoftLabels } from "../majority/index.js";
import { argmax, logSumExp, safeLog, softmaxFromLog } from "../mathspecial.js";
import type { AgentId, ItemId, Label, Vote } from "../types.js";
import { type IndexedVotes, VoteSet } from "../vote/index.js";

/** How the E-step turns log-weights into soft labels: full posterior, or a one-hot argmax (Fast Dawid-Skene). */
export type InferenceMode = "soft" | "hard";

/** Options for {@link fitDawidSkene}. */
export interface DawidSkeneOptions {
  /** Fixed label space; if omitted, the labels are discovered from the votes (sorted for determinism). */
  readonly labels?: readonly string[];
  /** Extra Dirichlet pseudocount on each confusion-matrix diagonal (agents start better than random). Default 1. */
  readonly diagonalPrior?: number;
  /** Total Dirichlet pseudocount spread across the class prior, keeping every class probability positive. Default 1. */
  readonly classPriorStrength?: number;
  /** Maximum EM iterations. Default 100. */
  readonly maxIterations?: number;
  /** Convergence tolerance on the marginal log-likelihood. Default 1e-5. */
  readonly tolerance?: number;
  /** "soft" (default, calibrated) or "hard" (Fast Dawid-Skene, faster, less calibrated). */
  readonly mode?: InferenceMode;
}

/** One item's posterior from the fit. */
export interface ItemPosterior {
  readonly item: ItemId;
  readonly label: Label;
  readonly confidence: number;
  readonly distribution: Readonly<Record<string, number>>;
}

/** The raw result of running Dawid-Skene EM. */
export interface DawidSkeneFit {
  readonly labels: Label[];
  readonly agents: AgentId[];
  readonly items: ItemId[];
  /** The estimated class prior (prevalence), length K, summing to 1. */
  readonly classPrior: number[];
  /** Per agent (index j), the K x K confusion matrix. */
  readonly confusion: number[][][];
  /** Per item (index i), the posterior over labels, length K. */
  readonly softLabels: number[][];
  readonly consensus: Map<string, ItemPosterior>;
  readonly logLikelihood: number;
  readonly iterations: number;
  readonly converged: boolean;
}

/** The E-step output: the new soft labels and the marginal observed-data log-likelihood under the current model. */
export interface EStepResult {
  readonly softLabels: number[][];
  readonly logLikelihood: number;
}

/**
 * E-step. For each item, combine the class prior with the log-likelihood of every observed vote under the
 * current per-agent log confusion matrices, normalize per item with log-sum-exp (no raw-probability products),
 * and accumulate the marginal log-likelihood. In "hard" mode the posterior collapses to a one-hot argmax.
 */
export function eStep(
  indexed: IndexedVotes,
  classPrior: readonly number[],
  logConfusion: readonly number[][][],
  mode: InferenceMode,
): EStepResult {
  const k = indexed.labels.length;
  const logPrior = classPrior.map((p) => safeLog(p));
  const softLabels: number[][] = [];
  let logLikelihood = 0;

  for (const perItem of indexed.observations) {
    const logL = new Array<number>(k);
    for (let c = 0; c < k; c++) {
      let acc = logPrior[c] as number;
      for (const { agent, counts } of perItem) {
        const logTheta = (logConfusion[agent] as number[][])[c] as number[];
        for (let kk = 0; kk < k; kk++) {
          const n = counts[kk] as number;
          if (n !== 0) {
            acc += n * (logTheta[kk] as number);
          }
        }
      }
      logL[c] = acc;
    }
    logLikelihood += logSumExp(logL);
    if (mode === "hard") {
      const winner = argmax(logL);
      const oneHot = new Array<number>(k).fill(0);
      oneHot[winner] = 1;
      softLabels.push(oneHot);
    } else {
      softLabels.push(softmaxFromLog(logL));
    }
  }

  return { softLabels, logLikelihood };
}

/** The M-step output: the re-estimated per-agent confusion matrices and class prior. */
export interface MStepResult {
  readonly confusion: number[][][];
  readonly classPrior: number[];
}

/**
 * M-step. Accumulate, per agent, the soft-count matrix `C_j[c][k] = sum_i T_ic * counts_ijk`, row-normalize it
 * with the Dirichlet prior into a confusion matrix, and set the class prior to the smoothed mean of the soft
 * labels.
 */
export function mStep(
  indexed: IndexedVotes,
  softLabels: readonly number[][],
  prior: ConfusionCounts,
  classPriorStrength: number,
): MStepResult {
  const k = indexed.labels.length;
  const j = indexed.agents.length;
  const counts: ConfusionCounts[] = [];
  for (let a = 0; a < j; a++) {
    counts.push(zeroCounts(k));
  }
  const classCounts = new Array<number>(k).fill(0);

  for (let i = 0; i < indexed.observations.length; i++) {
    const t = softLabels[i] as number[];
    for (let c = 0; c < k; c++) {
      classCounts[c] = (classCounts[c] as number) + (t[c] as number);
    }
    for (const { agent, counts: voteCounts } of indexed.observations[i] as Array<{
      agent: number;
      counts: number[];
    }>) {
      const agentCounts = counts[agent] as ConfusionCounts;
      for (let c = 0; c < k; c++) {
        const tc = t[c] as number;
        if (tc === 0) {
          continue;
        }
        const row = agentCounts[c] as number[];
        for (let kk = 0; kk < k; kk++) {
          const n = voteCounts[kk] as number;
          if (n !== 0) {
            row[kk] = (row[kk] as number) + tc * n;
          }
        }
      }
    }
  }

  const confusion = counts.map((c) => normalizeConfusion(c, prior));
  const items = indexed.observations.length;
  const perClass = classPriorStrength / k;
  const denom = classPriorStrength + items;
  const classPrior = classCounts.map((c) => (perClass + c) / denom);
  return { confusion, classPrior };
}

/**
 * Fit Dawid-Skene to a set of votes by EM. Deterministically initialized from the soft majority vote, it
 * alternates E and M steps until the marginal log-likelihood change falls below the tolerance or the iteration
 * cap is reached, then returns the per-item posteriors (consensus label plus calibrated confidence) and the
 * per-agent confusion matrices.
 */
export function fitDawidSkene(votes: Iterable<Vote>, options: DawidSkeneOptions = {}): DawidSkeneFit {
  const diagonalPrior = options.diagonalPrior ?? 1;
  const classPriorStrength = options.classPriorStrength ?? 1;
  const maxIterations = options.maxIterations ?? 100;
  const tolerance = options.tolerance ?? 1e-5;
  const mode: InferenceMode = options.mode ?? "soft";
  invariant(
    Number.isInteger(maxIterations) && maxIterations >= 1,
    "INVALID_CONFIG",
    "maxIterations must be a positive integer",
  );
  invariant(
    tolerance > 0 && Number.isFinite(tolerance),
    "INVALID_CONFIG",
    "tolerance must be a positive number",
  );
  invariant(
    classPriorStrength > 0 && Number.isFinite(classPriorStrength),
    "INVALID_CONFIG",
    "classPriorStrength must be positive",
  );

  const set = options.labels !== undefined ? new VoteSet(options.labels) : new VoteSet();
  set.addVotes(votes);
  invariant(set.size >= 1, "INVALID_STATE", "fitDawidSkene needs at least one vote");
  const indexed = set.index();
  const k = indexed.labels.length;
  const prior = diagonalDirichletPrior(k, diagonalPrior);

  // Deterministic initialization from the soft majority vote, then the first M-step.
  let softLabels = initialSoftLabels(indexed);
  let { confusion, classPrior } = mStep(indexed, softLabels, prior, classPriorStrength);
  let e = eStep(
    indexed,
    classPrior,
    confusion.map((c) => logOf(c)),
    mode,
  );
  softLabels = e.softLabels;
  let logLikelihood = e.logLikelihood;
  let iterations = 1;
  let converged = false;

  while (iterations < maxIterations) {
    const m = mStep(indexed, softLabels, prior, classPriorStrength);
    confusion = m.confusion;
    classPrior = m.classPrior;
    e = eStep(
      indexed,
      classPrior,
      confusion.map((c) => logOf(c)),
      mode,
    );
    iterations += 1;
    softLabels = e.softLabels;
    if (Math.abs(e.logLikelihood - logLikelihood) < tolerance) {
      logLikelihood = e.logLikelihood;
      converged = true;
      break;
    }
    logLikelihood = e.logLikelihood;
  }

  const consensus = new Map<string, ItemPosterior>();
  for (let i = 0; i < indexed.items.length; i++) {
    const t = softLabels[i] as number[];
    const winner = argmax(t);
    const distribution: Record<string, number> = {};
    for (let c = 0; c < k; c++) {
      distribution[indexed.labels[c] as string] = t[c] as number;
    }
    const item = indexed.items[i] as ItemId;
    consensus.set(item, {
      item,
      label: indexed.labels[winner] as Label,
      confidence: t[winner] as number,
      distribution,
    });
  }

  return {
    labels: indexed.labels,
    agents: indexed.agents,
    items: indexed.items,
    classPrior,
    confusion,
    softLabels,
    consensus,
    logLikelihood,
    iterations,
    converged,
  };
}
