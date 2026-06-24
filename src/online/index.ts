// True incremental consensus, not a re-fit in disguise. The batch ConsensusModel re-runs EM from scratch on
// every query; this keeps running sufficient statistics (the per-agent soft-count tables and the class-count
// vector) and folds each new batch of votes in with a warm-started EM step, so an agent's reliability evolves
// as more data arrives. Optional exponential forgetting decays the accumulated counts before each batch, so the
// model also adapts to non-stationarity, an agent whose accuracy drifts is tracked rather than averaged away.
// This is online (incremental) EM in the Neal and Hinton (1998) sense, specialized to the Dawid-Skene model.

import {
  diagonal,
  diagonalDirichletPrior,
  logConfusion,
  normalizeConfusion,
  weightedAccuracy,
} from "../confusion/index.js";
import { invariant } from "../errors.js";
import { argmax, safeLog, softmaxFromLog } from "../mathspecial.js";
import type { AgentId, AgentReliability, Label, Vote } from "../types.js";

/** Options for an {@link OnlineConsensus}. */
export interface OnlineOptions {
  /** The fixed label space. Online inference requires it up front, since labels cannot be discovered safely mid-stream. */
  readonly labels: readonly string[];
  /** Extra Dirichlet pseudocount on each confusion-matrix diagonal. Default 1. */
  readonly diagonalPrior?: number;
  /** Total Dirichlet pseudocount spread across the class prior. Default 1. */
  readonly classPriorStrength?: number;
  /** Exponential forgetting factor in (0, 1]; multiplies the accumulated counts before each batch. Default 1 (no forgetting). */
  readonly forgetting?: number;
  /** Warm-started EM iterations per batch. Default 1 (pure incremental: score with the current model, then commit). */
  readonly emIterationsPerBatch?: number;
}

/** The verdict for one item in the batch that was just folded in. */
export interface OnlineVerdict {
  readonly item: string;
  readonly label: Label;
  readonly confidence: number;
  readonly distribution: Readonly<Record<string, number>>;
  readonly votes: number;
}

interface BatchItem {
  readonly item: string;
  /** Sparse per-agent vote-count vectors for this item: agent index plus a length-K count vector. */
  readonly observations: Array<{ readonly agent: number; readonly counts: number[] }>;
  readonly votes: number;
}

function zeroMatrix(k: number): number[][] {
  return Array.from({ length: k }, () => new Array<number>(k).fill(0));
}

/** A streaming Dawid-Skene model: fold batches of votes in and read reliability that evolves with the data. */
export class OnlineConsensus {
  private readonly labelList: Label[];
  private readonly labelIndex = new Map<string, number>();
  private readonly diagonalPrior: number;
  private readonly classPriorStrength: number;
  private readonly forgetting: number;
  private readonly emIterationsPerBatch: number;

  private readonly agentList: string[] = [];
  private readonly agentIndex = new Map<string, number>();
  /** Per agent, the accumulated soft-count confusion table (no prior), K x K. */
  private readonly counts: number[][][] = [];
  /** Raw cumulative vote count per agent, for reporting (never decayed). */
  private readonly agentVotes: number[] = [];
  /** Accumulated soft class counts, length K. */
  private classCounts: number[];
  /** Accumulated (possibly decayed) total item mass. */
  private itemMass = 0;

  constructor(options: OnlineOptions) {
    invariant(
      Array.isArray(options.labels) && options.labels.length >= 1,
      "INVALID_CONFIG",
      "labels must be a non-empty array",
    );
    const seen = new Set<string>();
    this.labelList = [];
    for (const raw of options.labels) {
      invariant(
        typeof raw === "string" && raw.length > 0,
        "INVALID_LABEL",
        "each label must be a non-empty string",
      );
      invariant(!seen.has(raw), "INVALID_CONFIG", `duplicate label "${raw}"`);
      seen.add(raw);
      this.labelList.push(raw as Label);
    }
    this.labelList.forEach((l, k) => {
      this.labelIndex.set(l, k);
    });
    this.diagonalPrior = options.diagonalPrior ?? 1;
    this.classPriorStrength = options.classPriorStrength ?? 1;
    this.forgetting = options.forgetting ?? 1;
    this.emIterationsPerBatch = options.emIterationsPerBatch ?? 1;
    invariant(this.forgetting > 0 && this.forgetting <= 1, "INVALID_CONFIG", "forgetting must be in (0, 1]");
    invariant(
      Number.isInteger(this.emIterationsPerBatch) && this.emIterationsPerBatch >= 1,
      "INVALID_CONFIG",
      "emIterationsPerBatch must be a positive integer",
    );
    this.classCounts = new Array<number>(this.labelList.length).fill(0);
  }

  private agentOf(name: string): number {
    let idx = this.agentIndex.get(name);
    if (idx === undefined) {
      idx = this.agentList.length;
      this.agentList.push(name);
      this.agentIndex.set(name, idx);
      this.counts.push(zeroMatrix(this.labelList.length));
      this.agentVotes.push(0);
    }
    return idx;
  }

  private indexBatch(votes: Iterable<Vote>): BatchItem[] {
    const k = this.labelList.length;
    const byItem = new Map<string, Map<number, number[]>>();
    const order: string[] = [];
    for (const vote of votes) {
      invariant(
        typeof vote.item === "string" && vote.item.length > 0,
        "INVALID_ITEM",
        "vote.item must be a non-empty string",
      );
      invariant(
        typeof vote.agent === "string" && vote.agent.length > 0,
        "INVALID_AGENT",
        "vote.agent must be a non-empty string",
      );
      const labelIdx = this.labelIndex.get(vote.label);
      invariant(
        labelIdx !== undefined,
        "INVALID_LABEL",
        `label "${vote.label}" is not in the configured label space`,
      );
      const agentIdx = this.agentOf(vote.agent);
      this.agentVotes[agentIdx] = (this.agentVotes[agentIdx] as number) + 1;
      let perItem = byItem.get(vote.item);
      if (perItem === undefined) {
        perItem = new Map();
        byItem.set(vote.item, perItem);
        order.push(vote.item);
      }
      let counts = perItem.get(agentIdx);
      if (counts === undefined) {
        counts = new Array<number>(k).fill(0);
        perItem.set(agentIdx, counts);
      }
      counts[labelIdx] = (counts[labelIdx] as number) + 1;
    }
    return order.map((item) => {
      const perItem = byItem.get(item) as Map<number, number[]>;
      const observations = [...perItem.entries()].map(([agent, counts]) => ({ agent, counts }));
      const votes = observations.reduce((sum, o) => sum + o.counts.reduce((s, c) => s + c, 0), 0);
      return { item, observations, votes };
    });
  }

  private currentClassPrior(extraClass: readonly number[], extraMass: number): number[] {
    const k = this.labelList.length;
    const denom = this.classPriorStrength + this.itemMass + extraMass;
    const perClass = this.classPriorStrength / k;
    const out = new Array<number>(k);
    for (let c = 0; c < k; c++) {
      out[c] = (perClass + (this.classCounts[c] as number) + (extraClass[c] as number)) / denom;
    }
    return out;
  }

  private currentLogConfusion(extra: readonly number[][][]): number[][][] {
    const prior = diagonalDirichletPrior(this.labelList.length, this.diagonalPrior);
    return this.counts.map((base, j) => {
      const ex = extra[j] as number[][] | undefined;
      const merged =
        ex === undefined
          ? base
          : base.map((row, c) => row.map((v, kk) => v + ((ex[c] as number[])[kk] as number)));
      return logConfusion(normalizeConfusion(merged, prior));
    });
  }

  /**
   * Fold a batch of votes into the running model and return the verdict for every item in the batch, scored
   * with the just-updated model. Applies exponential forgetting first (if configured), then a warm-started EM
   * step over the batch, then commits the batch's soft-count contribution to the running sufficient statistics.
   */
  update(votes: Iterable<Vote>): OnlineVerdict[] {
    const batch = this.indexBatch(votes);
    if (batch.length === 0) {
      return [];
    }
    const k = this.labelList.length;

    if (this.forgetting < 1) {
      for (const matrix of this.counts) {
        for (const row of matrix) {
          for (let kk = 0; kk < row.length; kk++) {
            row[kk] = (row[kk] as number) * this.forgetting;
          }
        }
      }
      for (let c = 0; c < k; c++) {
        this.classCounts[c] = (this.classCounts[c] as number) * this.forgetting;
      }
      this.itemMass *= this.forgetting;
    }

    let batchCounts: number[][][] = this.counts.map(() => zeroMatrix(k));
    let batchClass: number[] = new Array<number>(k).fill(0);
    let batchMass = 0;
    let softLabels: number[][] = batch.map(() => new Array<number>(k).fill(1 / k));

    for (let iter = 0; iter < this.emIterationsPerBatch; iter++) {
      const classPrior = this.currentClassPrior(batchClass, batchMass);
      const logPrior = classPrior.map((p) => safeLog(p));
      const logCfn = this.currentLogConfusion(batchCounts);

      const nextCounts: number[][][] = this.counts.map(() => zeroMatrix(k));
      const nextClass: number[] = new Array<number>(k).fill(0);
      const nextSoft: number[][] = [];

      for (const item of batch) {
        const logL = new Array<number>(k);
        for (let c = 0; c < k; c++) {
          let acc = logPrior[c] as number;
          for (const { agent, counts } of item.observations) {
            const logTheta = (logCfn[agent] as number[][])[c] as number[];
            for (let kk = 0; kk < k; kk++) {
              const n = counts[kk] as number;
              if (n !== 0) {
                acc += n * (logTheta[kk] as number);
              }
            }
          }
          logL[c] = acc;
        }
        const soft = softmaxFromLog(logL);
        nextSoft.push(soft);
        for (let c = 0; c < k; c++) {
          const tc = soft[c] as number;
          if (tc === 0) {
            continue;
          }
          nextClass[c] = (nextClass[c] as number) + tc;
          for (const { agent, counts } of item.observations) {
            const row = (nextCounts[agent] as number[][])[c] as number[];
            for (let kk = 0; kk < k; kk++) {
              const n = counts[kk] as number;
              if (n !== 0) {
                row[kk] = (row[kk] as number) + tc * n;
              }
            }
          }
        }
      }

      batchCounts = nextCounts;
      batchClass = nextClass;
      batchMass = batch.length;
      softLabels = nextSoft;
    }

    // Commit the batch contribution into the running sufficient statistics.
    for (let j = 0; j < this.counts.length; j++) {
      const base = this.counts[j] as number[][];
      const add = batchCounts[j] as number[][];
      for (let c = 0; c < k; c++) {
        const baseRow = base[c] as number[];
        const addRow = add[c] as number[];
        for (let kk = 0; kk < k; kk++) {
          baseRow[kk] = (baseRow[kk] as number) + (addRow[kk] as number);
        }
      }
    }
    for (let c = 0; c < k; c++) {
      this.classCounts[c] = (this.classCounts[c] as number) + (batchClass[c] as number);
    }
    this.itemMass += batchMass;

    return batch.map((item, i) => {
      const soft = softLabels[i] as number[];
      const winner = argmax(soft);
      const distribution: Record<string, number> = {};
      this.labelList.forEach((l, c) => {
        distribution[l] = soft[c] as number;
      });
      return {
        item: item.item,
        label: this.labelList[winner] as Label,
        confidence: soft[winner] as number,
        distribution,
        votes: item.votes,
      };
    });
  }

  /** The current estimated reliability of one agent, reflecting every batch folded in so far. */
  reliability(agent: string): AgentReliability {
    const idx = this.agentIndex.get(agent);
    invariant(idx !== undefined, "INVALID_AGENT", `agent "${agent}" has cast no votes`);
    const prior = diagonalDirichletPrior(this.labelList.length, this.diagonalPrior);
    const matrix = normalizeConfusion(this.counts[idx] as number[][], prior);
    const classPrior = this.currentClassPrior(new Array<number>(this.labelList.length).fill(0), 0);
    const diag = diagonal(matrix);
    const perClassAccuracy: Record<string, number> = {};
    this.labelList.forEach((l, c) => {
      perClassAccuracy[l] = diag[c] as number;
    });
    return {
      agent: agent as AgentId,
      labels: this.labelList,
      confusionMatrix: matrix,
      accuracy: weightedAccuracy(matrix, classPrior),
      perClassAccuracy,
      observations: this.agentVotes[idx] as number,
    };
  }

  /** The current class prior (label prevalence), summing to 1. */
  classPrior(): Record<string, number> {
    const prior = this.currentClassPrior(new Array<number>(this.labelList.length).fill(0), 0);
    const out: Record<string, number> = {};
    this.labelList.forEach((l, c) => {
      out[l] = prior[c] as number;
    });
    return out;
  }

  /** The fixed label space. */
  labels(): Label[] {
    return [...this.labelList];
  }

  /** Every agent seen so far, in first-appearance order. */
  agents(): AgentId[] {
    return this.agentList.map((a) => a as AgentId);
  }

  /** The accumulated (possibly forgetting-decayed) total item mass folded in so far. */
  mass(): number {
    return this.itemMass;
  }
}
