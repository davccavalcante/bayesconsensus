// The vote collector. It brands the raw (item, agent, label) strings, accumulates votes (an agent may vote
// more than once on an item, and need not vote on every item), and builds the dense index the Dawid-Skene EM
// consumes: a fixed label space, the agent and item sets, and per-item sparse vote-count vectors.

import { invariant } from "../errors.js";
import type { AgentId, ItemId, Label, Vote } from "../types.js";

/** Brand a non-empty string as an {@link AgentId}. */
export function agentId(value: string): AgentId {
  invariant(
    typeof value === "string" && value.length > 0,
    "INVALID_AGENT",
    "agent id must be a non-empty string",
  );
  return value as AgentId;
}

/** Brand a non-empty string as an {@link ItemId}. */
export function itemId(value: string): ItemId {
  invariant(
    typeof value === "string" && value.length > 0,
    "INVALID_ITEM",
    "item id must be a non-empty string",
  );
  return value as ItemId;
}

/** Brand a non-empty string as a {@link Label}. */
export function label(value: string): Label {
  invariant(
    typeof value === "string" && value.length > 0,
    "INVALID_LABEL",
    "label must be a non-empty string",
  );
  return value as Label;
}

/** The dense, indexed form of a vote set that the EM algorithm iterates over. */
export interface IndexedVotes {
  /** The label space, length K. */
  readonly labels: Label[];
  /** The agents, length J. */
  readonly agents: AgentId[];
  /** The items, length I. */
  readonly items: ItemId[];
  /** Map from a label string to its column index. */
  readonly labelIndex: Map<string, number>;
  /**
   * Per item (outer index i), the sparse list of agents that voted on it: each entry has the agent's index and
   * a length-K vector of how many times that agent assigned each label to this item.
   */
  readonly observations: Array<Array<{ readonly agent: number; readonly counts: number[] }>>;
  /** Per agent (index j), the total number of votes cast across all items. */
  readonly agentObservations: number[];
}

/** Collects votes from multiple agents and produces the indexed form for inference. */
export class VoteSet {
  private readonly fixedLabels: Label[] | undefined;
  private readonly voteList: Vote[] = [];
  private readonly labelSet = new Set<string>();
  private readonly agentSet = new Set<string>();
  private readonly itemSet = new Set<string>();

  constructor(labels?: readonly string[]) {
    if (labels !== undefined) {
      invariant(
        Array.isArray(labels) && labels.length >= 1,
        "INVALID_CONFIG",
        "labels must be a non-empty array",
      );
      const seen = new Set<string>();
      const branded: Label[] = [];
      for (const raw of labels) {
        const l = label(raw);
        invariant(!seen.has(l), "INVALID_CONFIG", `duplicate label "${l}"`);
        seen.add(l);
        branded.push(l);
      }
      this.fixedLabels = branded;
    }
  }

  /** Record one vote: `agent` assigned `labelValue` to `item`. */
  add(item: string, agent: string, labelValue: string): this {
    const i = itemId(item);
    const a = agentId(agent);
    const l = label(labelValue);
    if (this.fixedLabels !== undefined) {
      invariant(
        this.fixedLabels.includes(l),
        "INVALID_LABEL",
        `label "${l}" is not in the configured label space [${this.fixedLabels.join(", ")}]`,
      );
    }
    this.voteList.push({ item: i, agent: a, label: l });
    this.labelSet.add(l);
    this.agentSet.add(a);
    this.itemSet.add(i);
    return this;
  }

  /** Record a vote object. */
  addVote(vote: Vote): this {
    return this.add(vote.item, vote.agent, vote.label);
  }

  /** Record many votes. */
  addVotes(votes: Iterable<Vote>): this {
    for (const vote of votes) {
      this.addVote(vote);
    }
    return this;
  }

  /** The label space: the configured labels, or the observed labels sorted for determinism. */
  labels(): Label[] {
    if (this.fixedLabels !== undefined) {
      return [...this.fixedLabels];
    }
    return [...this.labelSet].sort().map((l) => l as Label);
  }

  /** The agents seen, in first-appearance order. */
  agents(): AgentId[] {
    return [...this.agentSet].map((a) => a as AgentId);
  }

  /** The items seen, in first-appearance order. */
  items(): ItemId[] {
    return [...this.itemSet].map((i) => i as ItemId);
  }

  /** Every recorded vote, in insertion order. */
  votes(): Vote[] {
    return [...this.voteList];
  }

  /** Total number of votes recorded. */
  get size(): number {
    return this.voteList.length;
  }

  /** Build the dense indexed form for the EM algorithm. */
  index(): IndexedVotes {
    const labels = this.labels();
    invariant(labels.length >= 1, "INVALID_STATE", "cannot index an empty vote set");
    const agents = this.agents();
    const items = this.items();
    const labelIndex = new Map<string, number>();
    labels.forEach((l, k) => {
      labelIndex.set(l, k);
    });
    const agentIndex = new Map<string, number>();
    agents.forEach((a, j) => {
      agentIndex.set(a, j);
    });
    const itemIndex = new Map<string, number>();
    items.forEach((it, i) => {
      itemIndex.set(it, i);
    });

    const K = labels.length;
    const observations: Array<Map<number, number[]>> = items.map(() => new Map());
    const agentObservations = new Array<number>(agents.length).fill(0);

    for (const vote of this.voteList) {
      const i = itemIndex.get(vote.item) as number;
      const j = agentIndex.get(vote.agent) as number;
      const k = labelIndex.get(vote.label) as number;
      const perItem = observations[i] as Map<number, number[]>;
      let counts = perItem.get(j);
      if (counts === undefined) {
        counts = new Array<number>(K).fill(0);
        perItem.set(j, counts);
      }
      counts[k] = (counts[k] as number) + 1;
      agentObservations[j] = (agentObservations[j] as number) + 1;
    }

    const dense = observations.map((perItem) =>
      [...perItem.entries()].map(([agent, counts]) => ({ agent, counts })),
    );

    return { labels, agents, items, labelIndex, observations: dense, agentObservations };
  }
}
