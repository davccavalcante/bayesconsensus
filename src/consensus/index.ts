// The facade most callers use, the jury foreman. It collects votes, runs Dawid-Skene EM lazily on first query,
// and turns the raw fit into the result types: per item a consensus label with calibrated confidence and the
// full posterior, per agent the estimated confusion matrix and accuracy, and a single aggregate report. Only
// the labels (the votes), never any other agent state, are needed.

import { diagonal, weightedAccuracy } from "../confusion/index.js";
import { type DawidSkeneFit, type DawidSkeneOptions, fitDawidSkene } from "../dawidskene/index.js";
import { type DiversityOptions, type DiversityReport, diversityReport } from "../diversity/index.js";
import { invariant } from "../errors.js";
import { type MajorityResult, majorityVote } from "../majority/index.js";
import type {
  AgentId,
  AgentReliability,
  ConsensusReport,
  ConsensusResult,
  ConsensusSnapshot,
  ItemId,
  Label,
  Vote,
} from "../types.js";
import { VoteSet } from "../vote/index.js";

/** Options for a {@link ConsensusModel}, forwarded to the Dawid-Skene fit. */
export type ConsensusOptions = DawidSkeneOptions;

interface FittedState {
  readonly fit: DawidSkeneFit;
  readonly majority: Map<string, MajorityResult>;
  readonly agentIndex: Map<string, number>;
  readonly agentObservations: Map<string, number>;
}

/** A consensus model over a fleet of agents, judges, or models that vote on shared items. */
export class ConsensusModel {
  private readonly options: ConsensusOptions;
  private readonly voteSet: VoteSet;
  private fitted: FittedState | undefined;

  constructor(options: ConsensusOptions = {}) {
    this.options = options;
    this.voteSet = options.labels !== undefined ? new VoteSet(options.labels) : new VoteSet();
  }

  /** Record one vote: `agent` assigned `labelValue` to `item`. Invalidates the cached fit. */
  observe(item: string, agent: string, labelValue: string): this {
    this.voteSet.add(item, agent, labelValue);
    this.fitted = undefined;
    return this;
  }

  /** Record many votes. Invalidates the cached fit. */
  observeVotes(votes: Iterable<Vote>): this {
    this.voteSet.addVotes(votes);
    this.fitted = undefined;
    return this;
  }

  /** Run (or re-run) the EM fit now. Queries fit lazily, so calling this is optional. */
  fit(): this {
    this.fitted = this.compute();
    return this;
  }

  private compute(): FittedState {
    invariant(this.voteSet.size >= 1, "INVALID_STATE", "the model has no votes to fit");
    const fit = fitDawidSkene(this.voteSet.votes(), this.options);
    const majority = majorityVote(this.voteSet.votes());
    const agentIndex = new Map<string, number>();
    fit.agents.forEach((a, j) => {
      agentIndex.set(a, j);
    });
    const agentObservations = new Map<string, number>();
    for (const vote of this.voteSet.votes()) {
      agentObservations.set(vote.agent, (agentObservations.get(vote.agent) ?? 0) + 1);
    }
    return { fit, majority, agentIndex, agentObservations };
  }

  private ensure(): FittedState {
    if (this.fitted === undefined) {
      this.fitted = this.compute();
    }
    return this.fitted;
  }

  private toResult(item: string, state: FittedState): ConsensusResult {
    const posterior = state.fit.consensus.get(item);
    invariant(posterior !== undefined, "INVALID_ITEM", `no votes were recorded for item "${item}"`);
    const mv = state.majority.get(item) as MajorityResult;
    const agreement = mv.distribution[posterior.label] ?? 0;
    return {
      item: posterior.item,
      label: posterior.label,
      confidence: posterior.confidence,
      distribution: posterior.distribution,
      votes: mv.votes,
      agreement,
      source: "fitted",
    };
  }

  /** The consensus verdict for one item: the MAP label, its calibrated confidence, and the full posterior. */
  consensus(item: string): ConsensusResult {
    return this.toResult(item, this.ensure());
  }

  /** The estimated reliability of one agent: its confusion matrix, accuracy, and per-class accuracy. */
  reliability(agent: string): AgentReliability {
    const state = this.ensure();
    const j = state.agentIndex.get(agent);
    invariant(j !== undefined, "INVALID_AGENT", `agent "${agent}" cast no votes`);
    const theta = state.fit.confusion[j] as number[][];
    const labels = state.fit.labels;
    const diag = diagonal(theta);
    const perClassAccuracy: Record<string, number> = {};
    labels.forEach((l, c) => {
      perClassAccuracy[l] = diag[c] as number;
    });
    return {
      agent: agent as AgentId,
      labels,
      confusionMatrix: theta,
      accuracy: weightedAccuracy(theta, state.fit.classPrior),
      perClassAccuracy,
      observations: state.agentObservations.get(agent) ?? 0,
    };
  }

  /** The full aggregation report: every item's consensus and every agent's reliability. */
  aggregate(): ConsensusReport {
    const state = this.ensure();
    const items = state.fit.items.map((item) => this.toResult(item, state));
    const agents = state.fit.agents.map((agent) => this.reliability(agent));
    const classPrior: Record<string, number> = {};
    state.fit.labels.forEach((l, c) => {
      classPrior[l] = state.fit.classPrior[c] as number;
    });
    return {
      labels: state.fit.labels,
      classPrior,
      items,
      agents,
      logLikelihood: state.fit.logLikelihood,
      iterations: state.fit.iterations,
      converged: state.fit.converged,
    };
  }

  /**
   * The fleet diversity diagnostic: the error correlation across agents measured against the fitted consensus
   * labels. A high mean correlation means the agents fail together, breaking Dawid-Skene's conditional-
   * independence assumption, so the reported confidence is likely overconfident; the report carries the
   * effective number of independent voters and the discount factor to temper a verdict by.
   */
  diversity(options: DiversityOptions = {}): DiversityReport {
    const state = this.ensure();
    const reference = new Map<string, string>();
    for (const item of state.fit.items) {
      const posterior = state.fit.consensus.get(item);
      if (posterior !== undefined) {
        reference.set(item, posterior.label);
      }
    }
    return diversityReport(this.voteSet.votes(), reference, options);
  }

  /** The label space the model is using. */
  labels(): Label[] {
    return this.voteSet.labels();
  }

  /** The agents seen so far. */
  agents(): AgentId[] {
    return this.voteSet.agents();
  }

  /** The items seen so far. */
  items(): ItemId[] {
    return this.voteSet.items();
  }

  /** A serializable snapshot: the label space and every recorded vote. */
  snapshot(): ConsensusSnapshot {
    return { labels: this.voteSet.labels(), votes: this.voteSet.votes() };
  }

  /** Restore a model from a snapshot. */
  static fromSnapshot(snapshot: ConsensusSnapshot, options: ConsensusOptions = {}): ConsensusModel {
    invariant(
      snapshot !== null && typeof snapshot === "object",
      "INVALID_SNAPSHOT",
      "snapshot must be an object",
    );
    invariant(Array.isArray(snapshot.votes), "INVALID_SNAPSHOT", "snapshot.votes must be an array");
    const merged: ConsensusOptions =
      options.labels !== undefined ? options : { ...options, labels: snapshot.labels };
    const model = new ConsensusModel(merged);
    model.observeVotes(snapshot.votes);
    return model;
  }
}
