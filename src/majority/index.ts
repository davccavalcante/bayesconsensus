// The plain baselines, plus the deterministic initializer the EM starts from. Majority vote is what most teams
// reach for first: it counts labels per item and returns the plurality, blind to who voted. Weighted vote lets
// a caller weight agents by a known reliability. Both are useful as a comparison point and as a sanity check;
// `initialSoftLabels` is the soft majority used to seed Dawid-Skene so the run is deterministic.

import { invariant } from "../errors.js";
import { argmax } from "../mathspecial.js";
import type { ItemId, Label, Vote } from "../types.js";
import type { IndexedVotes } from "../vote/index.js";

/** One item's plurality verdict. */
export interface MajorityResult {
  readonly item: ItemId;
  readonly label: Label;
  /** The fraction of (weighted) votes that fell on the winning label, in (0, 1]. */
  readonly agreement: number;
  readonly votes: number;
  readonly distribution: Readonly<Record<string, number>>;
}

function tally(
  votes: Iterable<Vote>,
  weightOf: (agent: string) => number,
): Map<string, { counts: Map<string, number>; total: number }> {
  const perItem = new Map<string, { counts: Map<string, number>; total: number }>();
  for (const vote of votes) {
    invariant(
      typeof vote.item === "string" && vote.item.length > 0,
      "INVALID_ITEM",
      "vote.item must be a string",
    );
    invariant(
      typeof vote.agent === "string" && vote.agent.length > 0,
      "INVALID_AGENT",
      "vote.agent must be a string",
    );
    invariant(
      typeof vote.label === "string" && vote.label.length > 0,
      "INVALID_LABEL",
      "vote.label must be a string",
    );
    const weight = weightOf(vote.agent);
    let entry = perItem.get(vote.item);
    if (entry === undefined) {
      entry = { counts: new Map(), total: 0 };
      perItem.set(vote.item, entry);
    }
    entry.counts.set(vote.label, (entry.counts.get(vote.label) ?? 0) + weight);
    entry.total += weight;
  }
  return perItem;
}

function resolve(
  perItem: Map<string, { counts: Map<string, number>; total: number }>,
): Map<string, MajorityResult> {
  const out = new Map<string, MajorityResult>();
  for (const [item, { counts, total }] of perItem) {
    const labels = [...counts.keys()].sort();
    const values = labels.map((l) => counts.get(l) as number);
    const winner = argmax(values);
    const winningLabel = labels[winner] as string;
    const distribution: Record<string, number> = {};
    for (let i = 0; i < labels.length; i++) {
      distribution[labels[i] as string] = (values[i] as number) / total;
    }
    out.set(item, {
      item: item as ItemId,
      label: winningLabel as Label,
      agreement: (values[winner] as number) / total,
      votes: total,
      distribution,
    });
  }
  return out;
}

/** Plain majority (plurality) vote per item, ties broken toward the lexicographically smaller label. */
export function majorityVote(votes: Iterable<Vote>): Map<string, MajorityResult> {
  return resolve(tally(votes, () => 1));
}

/** Majority vote weighted by a per-agent weight; an agent with no weight given counts as 1. */
export function weightedVote(
  votes: Iterable<Vote>,
  weights: Readonly<Record<string, number>>,
): Map<string, MajorityResult> {
  return resolve(
    tally(votes, (agent) => {
      const w = weights[agent];
      invariant(
        w === undefined || (typeof w === "number" && w >= 0 && Number.isFinite(w)),
        "INVALID_CONFIG",
        `weight for "${agent}" must be a non-negative finite number`,
      );
      return w ?? 1;
    }),
  );
}

/**
 * The soft majority per item: normalized total vote counts across agents, used to deterministically initialize
 * the Dawid-Skene soft labels before the first M-step.
 */
export function initialSoftLabels(indexed: IndexedVotes): number[][] {
  const k = indexed.labels.length;
  return indexed.observations.map((perItem) => {
    const totals = new Array<number>(k).fill(0);
    let sum = 0;
    for (const { counts } of perItem) {
      for (let c = 0; c < k; c++) {
        const v = counts[c] as number;
        totals[c] = (totals[c] as number) + v;
        sum += v;
      }
    }
    if (sum === 0) {
      return new Array<number>(k).fill(1 / k);
    }
    return totals.map((t) => t / sum);
  });
}
