// The command logic behind the BayesConsensus CLI, kept separate from the executable shell so it can be
// unit-tested in-process with injected IO, never by spawning the tsx wrapper. Every command returns a numeric
// exit code: 0 ok, 2 usage or input error, 20 a broken audit chain.

import { type AuditEntry, verifyChain } from "../audit/index.js";
import { ConsensusModel } from "../consensus/index.js";
import type { InferenceMode } from "../dawidskene/index.js";
import { BayesConsensusError } from "../errors.js";
import { loadVotes, readJsonFile } from "../node/index.js";
import type { AgentReliability, ConsensusReport, ConsensusResult } from "../types.js";

/** Injected output sinks so the command logic never touches process streams directly. */
export interface CliIO {
  write: (line: string) => void;
  error: (line: string) => void;
}

const VERSION = "1.0.0";

const HELP = `bayesconsensus <command> [options]

Commands:
  aggregate <votes.json>          fit the model, print every item's consensus and per-agent reliability
  consensus <votes.json> <id>     print one item's consensus label, confidence, and posterior
  reliability <votes.json>        print every agent's confusion matrix and accuracy
  audit-verify <chain.json>       verify a sealed audit chain

Options:
  --labels <a,b,c>         fix the label space (default: discovered from the votes)
  --mode <soft|hard>       soft Dawid-Skene (default) or hard, fast Dawid-Skene
  --diagonal-prior <n>     Dirichlet diagonal pseudocount, agents start better than random (default 1)
  --json                   print machine-readable JSON
  --help, -h               show this help
  --version, -v            show the version

Exit codes: 0 ok, 2 usage or input error, 20 broken chain`;

interface ParsedArgs {
  command: string | undefined;
  positionals: string[];
  flags: Map<string, string | boolean>;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const flags = new Map<string, string | boolean>();
  const positionals: string[] = [];
  const valued = new Set(["labels", "mode", "diagonal-prior"]);
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] as string;
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (valued.has(key) && next !== undefined && !next.startsWith("--")) {
        flags.set(key, next);
        i++;
      } else {
        flags.set(key, true);
      }
    } else if (token.startsWith("-")) {
      flags.set(token.slice(1), true);
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0], positionals: positionals.slice(1), flags };
}

function modelOptions(flags: Map<string, string | boolean>): {
  labels?: string[];
  mode?: InferenceMode;
  diagonalPrior?: number;
} {
  const out: { labels?: string[]; mode?: InferenceMode; diagonalPrior?: number } = {};
  const labels = flags.get("labels");
  if (typeof labels === "string") {
    out.labels = labels
      .split(",")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
  }
  const mode = flags.get("mode");
  if (mode === "soft" || mode === "hard") {
    out.mode = mode;
  } else if (typeof mode === "string") {
    throw new BayesConsensusError("INVALID_CONFIG", `--mode must be "soft" or "hard", got ${mode}`);
  }
  const diagonal = flags.get("diagonal-prior");
  if (typeof diagonal === "string") {
    const value = Number(diagonal);
    if (!Number.isFinite(value) || value < 0) {
      throw new BayesConsensusError(
        "INVALID_CONFIG",
        `--diagonal-prior must be a non-negative number, got ${diagonal}`,
      );
    }
    out.diagonalPrior = value;
  }
  return out;
}

function requirePositionals(positionals: string[], n: number, usage: string): void {
  if (positionals.length < n) {
    throw new BayesConsensusError("INVALID_CONFIG", `missing argument, usage: ${usage}`);
  }
}

function buildModel(path: string, flags: Map<string, string | boolean>): ConsensusModel {
  const model = new ConsensusModel(modelOptions(flags));
  model.observeVotes(loadVotes(path));
  return model;
}

function formatConsensus(result: ConsensusResult): string {
  const dist = Object.entries(result.distribution)
    .map(([l, p]) => `${l} ${p.toFixed(3)}`)
    .join(", ");
  return `item ${result.item}: ${result.label} (confidence ${result.confidence.toFixed(4)}, ${result.votes} votes, agreement ${result.agreement.toFixed(3)}) [${dist}]`;
}

function formatReliability(agent: AgentReliability): string {
  const rows = agent.confusionMatrix
    .map((row, c) => `    ${agent.labels[c]} -> [${row.map((p) => p.toFixed(3)).join(", ")}]`)
    .join("\n");
  return `agent ${agent.agent}: accuracy ${agent.accuracy.toFixed(4)} (${agent.observations} votes)\n${rows}`;
}

function aggregateCommand(
  positionals: string[],
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIO,
): number {
  requirePositionals(positionals, 1, "bayesconsensus aggregate <votes.json>");
  const report: ConsensusReport = buildModel(positionals[0] as string, flags).aggregate();
  if (json) {
    io.write(JSON.stringify(report, null, 2));
  } else {
    const prior = Object.entries(report.classPrior)
      .map(([l, p]) => `${l} ${p.toFixed(3)}`)
      .join(", ");
    io.write(
      `labels [${report.labels.join(", ")}], class prior [${prior}], ${report.iterations} iterations, log-likelihood ${report.logLikelihood.toFixed(4)}`,
    );
    for (const result of report.items) {
      io.write(formatConsensus(result));
    }
    for (const agent of report.agents) {
      io.write(formatReliability(agent));
    }
  }
  return 0;
}

function consensusCommand(
  positionals: string[],
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIO,
): number {
  requirePositionals(positionals, 2, "bayesconsensus consensus <votes.json> <id>");
  const result = buildModel(positionals[0] as string, flags).consensus(positionals[1] as string);
  io.write(json ? JSON.stringify(result, null, 2) : formatConsensus(result));
  return 0;
}

function reliabilityCommand(
  positionals: string[],
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIO,
): number {
  requirePositionals(positionals, 1, "bayesconsensus reliability <votes.json>");
  const report = buildModel(positionals[0] as string, flags).aggregate();
  if (json) {
    io.write(JSON.stringify(report.agents, null, 2));
  } else {
    for (const agent of report.agents) {
      io.write(formatReliability(agent));
    }
  }
  return 0;
}

async function auditVerifyCommand(positionals: string[], json: boolean, io: CliIO): Promise<number> {
  requirePositionals(positionals, 1, "bayesconsensus audit-verify <chain.json>");
  const data = readJsonFile(positionals[0] as string);
  if (!Array.isArray(data)) {
    throw new BayesConsensusError("INVALID_SNAPSHOT", "audit chain file must be a JSON array of entries");
  }
  const result = await verifyChain(data as AuditEntry[]);
  if (json) {
    io.write(JSON.stringify(result, null, 2));
  } else {
    io.write(result.valid ? "audit chain valid" : `audit chain BROKEN at entry ${result.brokenAt}`);
  }
  return result.valid ? 0 : 20;
}

/** Run one CLI invocation. Returns the process exit code. */
export async function run(argv: readonly string[], io: CliIO): Promise<number> {
  const { command, positionals, flags } = parseArgs(argv);

  if (flags.has("version") || flags.has("v")) {
    io.write(VERSION);
    return 0;
  }
  if (flags.has("help") || flags.has("h") || command === undefined) {
    io.write(HELP);
    return 0;
  }

  const json = flags.has("json");
  try {
    switch (command) {
      case "aggregate":
        return aggregateCommand(positionals, flags, json, io);
      case "consensus":
        return consensusCommand(positionals, flags, json, io);
      case "reliability":
        return reliabilityCommand(positionals, flags, json, io);
      case "audit-verify":
        return await auditVerifyCommand(positionals, json, io);
      default:
        io.error(`unknown command: ${command}`);
        io.write(HELP);
        return 2;
    }
  } catch (error) {
    if (error instanceof BayesConsensusError) {
      io.error(`${error.code}: ${error.message}`);
      return 2;
    }
    io.error(`error: ${(error as Error).message ?? String(error)}`);
    return 2;
  }
}
