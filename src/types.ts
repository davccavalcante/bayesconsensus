// The shared vocabulary of BayesConsensus. Branded identifiers keep an AgentId from being confused with an
// ItemId or a Label at the type level, while remaining plain strings at runtime.

declare const agentBrand: unique symbol;
declare const itemBrand: unique symbol;
declare const labelBrand: unique symbol;

/** A branded agent (voter, judge, or model) identifier. */
export type AgentId = string & { readonly [agentBrand]: "AgentId" };
/** A branded item (task, question) identifier. */
export type ItemId = string & { readonly [itemBrand]: "ItemId" };
/** A branded class label (the discrete answer space). */
export type Label = string & { readonly [labelBrand]: "Label" };

/** One observed vote: agent `agent` assigned label `label` to item `item`. */
export interface Vote {
  readonly item: string;
  readonly agent: string;
  readonly label: string;
}

/** Where a consensus result came from. */
export type ConsensusSource = "fitted" | "majority";

/** The model's verdict for one item. */
export interface ConsensusResult {
  readonly item: ItemId;
  /** The maximum-a-posteriori consensus label. */
  readonly label: Label;
  /** The calibrated posterior probability of the consensus label, in [0, 1]. */
  readonly confidence: number;
  /** The full posterior distribution over labels, summing to 1. */
  readonly distribution: Readonly<Record<string, number>>;
  /** How many agent votes were observed for this item. */
  readonly votes: number;
  /** The raw fraction of votes that fell on the consensus label, the majority-vote agreement. */
  readonly agreement: number;
  readonly source: ConsensusSource;
}

/** One agent's estimated reliability. */
export interface AgentReliability {
  readonly agent: AgentId;
  /** The label order the confusion matrix rows and columns follow. */
  readonly labels: readonly Label[];
  /** The K x K confusion matrix: `confusionMatrix[c][k]` is P(agent outputs label k | true label c). */
  readonly confusionMatrix: ReadonlyArray<readonly number[]>;
  /** Mean of the confusion-matrix diagonal weighted by the class prior, the agent's overall accuracy. */
  readonly accuracy: number;
  /** Per-true-class accuracy, the confusion-matrix diagonal keyed by label. */
  readonly perClassAccuracy: Readonly<Record<string, number>>;
  /** Total votes this agent cast. */
  readonly observations: number;
}

/** The full aggregation report: every item's consensus plus every agent's reliability. */
export interface ConsensusReport {
  readonly labels: readonly Label[];
  /** The estimated class prior (prevalence), summing to 1. */
  readonly classPrior: Readonly<Record<string, number>>;
  readonly items: readonly ConsensusResult[];
  readonly agents: readonly AgentReliability[];
  /** The marginal observed-data log-likelihood at convergence. */
  readonly logLikelihood: number;
  /** Number of EM iterations run. */
  readonly iterations: number;
  /** Whether EM reached the tolerance before the iteration cap. */
  readonly converged: boolean;
}

/** A serializable snapshot of a consensus model: the label space and every observed vote. */
export interface ConsensusSnapshot {
  readonly labels: readonly string[];
  readonly votes: readonly Vote[];
}
