// The independence check Dawid-Skene needs but does not perform. The model assumes agents err independently
// given the true label; a fleet of near-identical models (LLMs that share architecture, training data, and
// RLHF) breaks that assumption, and their agreement then overstates the evidence, manufacturing an inflated,
// miscalibrated confidence. This module measures the error correlation across the fleet, reports an effective
// number of independent voters, warns when independence is doubtful, and exposes the discount factor that
// deflates an over-confident posterior back toward honesty.

import { clamp } from "../mathspecial.js";
import type { AgentId, Vote } from "../types.js";

/** Options for {@link diversityReport}. */
export interface DiversityOptions {
  /** Mean error correlation above which independence is declared doubtful. Default 0.5. */
  readonly correlationThreshold?: number;
  /** Minimum items two agents must both have voted on for their correlation to count. Default 3. */
  readonly minSharedItems?: number;
}

/** The error correlation between one pair of agents, given a reference labelling. */
export interface AgentPairCorrelation {
  readonly a: AgentId;
  readonly b: AgentId;
  /** Items both agents voted on (and the reference has a label for). */
  readonly sharedItems: number;
  /** The fraction of items both agents voted on (reference-free) where they cast the same label, in [0, 1]. */
  readonly agreement: number;
  /**
   * The phi coefficient (Pearson correlation of the two agents' error indicators) over the shared items, in
   * [-1, 1]. Positive means the agents tend to be wrong on the same items, the independence-breaking pattern;
   * `null` when one agent never varies (always right or always wrong on the shared items), so no correlation
   * is estimable.
   */
  readonly errorCorrelation: number | null;
}

/** A fleet-level diversity diagnostic for a set of votes against a reference labelling. */
export interface DiversityReport {
  readonly agents: readonly AgentId[];
  /** Every agent pair with at least `minSharedItems` shared items. */
  readonly pairwise: readonly AgentPairCorrelation[];
  /**
   * Mean raw pairwise agreement, reference-free, in [0, 1]. This is identifiable from the votes alone: a value
   * near 1 means the fleet votes in lockstep. Lockstep among similar models (which share training data) is the
   * blunt warning sign of correlation that no reference can confirm or deny, because a unanimous-but-wrong fleet
   * is indistinguishable from a unanimous-and-right one without ground truth.
   */
  readonly meanAgreement: number;
  /** Mean of the estimable pairwise error correlations, in [-1, 1]. Zero when nothing is estimable. */
  readonly meanErrorCorrelation: number;
  /** `1 - max(0, meanErrorCorrelation)`, in [0, 1]. One is a perfectly diverse (independent) fleet. */
  readonly diversity: number;
  /**
   * The effective number of independent voters, `N / (1 + (N - 1) * rho)` with `rho = max(0, meanErrorCorrelation)`.
   * Equals the headcount when the fleet is independent and collapses toward 1 as correlation rises.
   */
  readonly effectiveVoters: number;
  /** `effectiveVoters / N`, in (0, 1]. The factor to temper an over-confident posterior by. */
  readonly confidenceDiscount: number;
  /** Whether the mean error correlation is at or below `correlationThreshold`. */
  readonly independenceHolds: boolean;
  /** A human-readable caution, present only when independence is doubtful. */
  readonly warning?: string;
}

interface AgentVotes {
  readonly agent: string;
  /** For each item the agent voted on, its (plurality) label. */
  readonly byItem: Map<string, string>;
}

/** Collapse raw votes into, per agent, the single label it assigned each item (plurality on ties to first seen). */
function indexByAgent(votes: Iterable<Vote>): AgentVotes[] {
  const tallies = new Map<string, Map<string, Map<string, number>>>();
  const order: string[] = [];
  for (const vote of votes) {
    let perItem = tallies.get(vote.agent);
    if (perItem === undefined) {
      perItem = new Map();
      tallies.set(vote.agent, perItem);
      order.push(vote.agent);
    }
    let counts = perItem.get(vote.item);
    if (counts === undefined) {
      counts = new Map();
      perItem.set(vote.item, counts);
    }
    counts.set(vote.label, (counts.get(vote.label) ?? 0) + 1);
  }
  return order.map((agent) => {
    const byItem = new Map<string, string>();
    for (const [item, counts] of tallies.get(agent) as Map<string, Map<string, number>>) {
      let best = "";
      let bestCount = -1;
      for (const [label, count] of counts) {
        if (count > bestCount) {
          best = label;
          bestCount = count;
        }
      }
      byItem.set(item, best);
    }
    return { agent, byItem };
  });
}

/** Pearson correlation of two aligned binary (0/1) error vectors; null when either has zero variance. */
function phi(errorsA: number[], errorsB: number[]): number | null {
  const n = errorsA.length;
  if (n === 0) {
    return null;
  }
  let sumA = 0;
  let sumB = 0;
  let sumAB = 0;
  for (let i = 0; i < n; i++) {
    const a = errorsA[i] as number;
    const b = errorsB[i] as number;
    sumA += a;
    sumB += b;
    sumAB += a * b;
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  const varA = meanA * (1 - meanA);
  const varB = meanB * (1 - meanB);
  if (varA <= 0 || varB <= 0) {
    return null;
  }
  const cov = sumAB / n - meanA * meanB;
  return clamp(cov / Math.sqrt(varA * varB), -1, 1);
}

/**
 * Measure how independent a fleet of agents is, given a reference labelling (the consensus, or the majority
 * vote). For every agent it builds an error indicator per item, `1` when the agent's label differs from the
 * reference, then takes the phi correlation of those indicators for every agent pair sharing enough items. A
 * high mean correlation means the agents fail together, the pattern Dawid-Skene assumes away, so the reported
 * confidence is likely overconfident and should be discounted by `confidenceDiscount`.
 */
export function diversityReport(
  votes: Iterable<Vote>,
  reference: ReadonlyMap<string, string>,
  options: DiversityOptions = {},
): DiversityReport {
  const correlationThreshold = options.correlationThreshold ?? 0.5;
  const minSharedItems = options.minSharedItems ?? 3;
  const perAgent = indexByAgent(votes);
  const agents = perAgent.map((a) => a.agent as AgentId);

  const pairwise: AgentPairCorrelation[] = [];
  let correlationSum = 0;
  let correlationCount = 0;
  let agreementSum = 0;
  let agreementCount = 0;
  for (let i = 0; i < perAgent.length; i++) {
    for (let j = i + 1; j < perAgent.length; j++) {
      const a = perAgent[i] as AgentVotes;
      const b = perAgent[j] as AgentVotes;
      const errorsA: number[] = [];
      const errorsB: number[] = [];
      let sharedTotal = 0;
      let sameLabel = 0;
      for (const [item, labelA] of a.byItem) {
        const labelB = b.byItem.get(item);
        if (labelB === undefined) {
          continue;
        }
        sharedTotal += 1;
        if (labelA === labelB) {
          sameLabel += 1;
        }
        const truth = reference.get(item);
        if (truth !== undefined) {
          errorsA.push(labelA === truth ? 0 : 1);
          errorsB.push(labelB === truth ? 0 : 1);
        }
      }
      if (sharedTotal < minSharedItems) {
        continue;
      }
      const agreement = sameLabel / sharedTotal;
      const correlation = errorsA.length >= minSharedItems ? phi(errorsA, errorsB) : null;
      pairwise.push({
        a: a.agent as AgentId,
        b: b.agent as AgentId,
        sharedItems: sharedTotal,
        agreement,
        errorCorrelation: correlation,
      });
      agreementSum += agreement;
      agreementCount += 1;
      if (correlation !== null) {
        correlationSum += correlation;
        correlationCount += 1;
      }
    }
  }

  const meanAgreement = agreementCount > 0 ? agreementSum / agreementCount : 0;
  const meanErrorCorrelation = correlationCount > 0 ? correlationSum / correlationCount : 0;
  const rho = clamp(meanErrorCorrelation, 0, 1);
  const n = agents.length;
  const effectiveVoters = n <= 1 ? n : n / (1 + (n - 1) * rho);
  const confidenceDiscount = n > 0 ? effectiveVoters / n : 1;
  const diversity = 1 - rho;
  const independenceHolds = meanErrorCorrelation <= correlationThreshold;

  const report: DiversityReport = {
    agents,
    pairwise,
    meanAgreement,
    meanErrorCorrelation,
    diversity,
    effectiveVoters,
    confidenceDiscount,
    independenceHolds,
  };
  if (!independenceHolds) {
    return {
      ...report,
      warning: `mean error correlation ${meanErrorCorrelation.toFixed(2)} exceeds ${correlationThreshold.toFixed(2)}; the agents fail together, so Dawid-Skene's conditional-independence assumption is doubtful and the consensus confidence is likely overconfident. The effective number of independent voters is ${effectiveVoters.toFixed(1)} of ${n}; discount the confidence by ${confidenceDiscount.toFixed(2)} or use more diverse agents.`,
    };
  }
  return report;
}

/**
 * Temper a posterior distribution by raising every probability to `factor` and renormalizing, then return the
 * tempered distribution. With `factor` in (0, 1] (use {@link DiversityReport.confidenceDiscount}) this flattens
 * an over-confident posterior toward uniform, the honest correction when correlated voters inflated it. A
 * factor of 1 returns the distribution unchanged.
 */
export function temperDistribution(
  distribution: Readonly<Record<string, number>>,
  factor: number,
): Record<string, number> {
  const entries = Object.entries(distribution);
  if (entries.length === 0) {
    return {};
  }
  const powered = entries.map(([label, p]) => [label, p > 0 ? p ** factor : 0] as const);
  const total = powered.reduce((sum, [, p]) => sum + p, 0);
  const out: Record<string, number> = {};
  if (total <= 0) {
    const uniform = 1 / entries.length;
    for (const [label] of entries) {
      out[label] = uniform;
    }
    return out;
  }
  for (const [label, p] of powered) {
    out[label] = p / total;
  }
  return out;
}
