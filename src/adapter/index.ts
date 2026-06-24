// A framework-agnostic tool definition so a non-human entity can resolve disagreement across a fleet of agents
// with a single call. The shape (name, description, JSON Schema, handler) matches what MCP servers and LLM
// tool-calling APIs expect. Input arriving from a model is parsed defensively, and the output is made
// JSON-safe. Only votes (item, agent, label) are accepted, never any other agent state.

import { ConsensusModel } from "../consensus/index.js";
import type { InferenceMode } from "../dawidskene/index.js";
import { invariant } from "../errors.js";
import type { ConsensusReport, ConsensusResult, Vote } from "../types.js";

/** The tool name an MCP server or LLM tool-calling API registers. */
export const TOOL_NAME = "bayes_consensus";

/** Recursively replace non-finite numbers with null so the value is safe to JSON-serialize. */
export function toJsonSafe(value: unknown): unknown {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toJsonSafe(item));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = toJsonSafe(item);
    }
    return out;
  }
  return value;
}

function asObject(value: unknown, message: string): Record<string, unknown> {
  invariant(typeof value === "object" && value !== null && !Array.isArray(value), "INVALID_CONFIG", message);
  return value as Record<string, unknown>;
}

interface ParsedInput {
  votes: Vote[];
  labels: string[] | undefined;
  query: string | undefined;
  mode: InferenceMode | undefined;
  diagonalPrior: number | undefined;
}

/** Defensively parse tool input from a model into votes and options. */
export function parseConsensusInput(input: unknown): ParsedInput {
  const obj = asObject(input, "tool input must be an object");
  invariant(Array.isArray(obj["votes"]), "INVALID_VOTE", "votes must be an array");
  const rawVotes = obj["votes"] as unknown[];
  invariant(rawVotes.length > 0, "INVALID_VOTE", "at least one vote is required");
  const votes: Vote[] = rawVotes.map((raw) => {
    const row = asObject(raw, "each vote must be an object");
    const item = row["item"];
    const agent = row["agent"];
    const label = row["label"];
    invariant(
      typeof item === "string" && item.length > 0,
      "INVALID_ITEM",
      "vote.item must be a non-empty string",
    );
    invariant(
      typeof agent === "string" && agent.length > 0,
      "INVALID_AGENT",
      "vote.agent must be a non-empty string",
    );
    invariant(
      typeof label === "string" && label.length > 0,
      "INVALID_LABEL",
      "vote.label must be a non-empty string",
    );
    return { item, agent, label };
  });

  const labels = obj["labels"];
  invariant(
    labels === undefined || (Array.isArray(labels) && labels.every((l) => typeof l === "string")),
    "INVALID_CONFIG",
    "labels must be an array of strings",
  );
  const query = obj["query"];
  invariant(query === undefined || typeof query === "string", "INVALID_CONFIG", "query must be a string");
  const mode = obj["mode"];
  invariant(
    mode === undefined || mode === "soft" || mode === "hard",
    "INVALID_CONFIG",
    'mode must be "soft" or "hard"',
  );
  const diagonalPrior = obj["diagonalPrior"];
  invariant(
    diagonalPrior === undefined ||
      (typeof diagonalPrior === "number" && diagonalPrior >= 0 && Number.isFinite(diagonalPrior)),
    "INVALID_CONFIG",
    "diagonalPrior must be a non-negative number",
  );

  return {
    votes,
    labels: Array.isArray(labels) ? (labels as string[]) : undefined,
    query: typeof query === "string" ? query : undefined,
    mode: mode === "soft" || mode === "hard" ? mode : undefined,
    diagonalPrior: typeof diagonalPrior === "number" ? diagonalPrior : undefined,
  };
}

/** Run consensus from raw tool input and return one item's result or the full report. */
export function runTool(input: unknown): ConsensusResult | ConsensusReport {
  const parsed = parseConsensusInput(input);
  const model = new ConsensusModel({
    ...(parsed.labels !== undefined ? { labels: parsed.labels } : {}),
    ...(parsed.mode !== undefined ? { mode: parsed.mode } : {}),
    ...(parsed.diagonalPrior !== undefined ? { diagonalPrior: parsed.diagonalPrior } : {}),
  });
  model.observeVotes(parsed.votes);
  return parsed.query !== undefined ? model.consensus(parsed.query) : model.aggregate();
}

/** The JSON Schema descriptor an MCP server or tool-calling API registers. */
export function describeTool(): {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
} {
  return {
    name: TOOL_NAME,
    description:
      "Resolve disagreement across a fleet of agents, judges, or models with the Dawid-Skene model. Provide each agent's votes (item, agent, label), never raw model state, and get either one item's consensus label with a calibrated confidence and full posterior, or the full report with per-agent reliability.",
    inputSchema: {
      type: "object",
      required: ["votes"],
      properties: {
        votes: {
          type: "array",
          items: {
            type: "object",
            required: ["item", "agent", "label"],
            properties: {
              item: { type: "string" },
              agent: { type: "string" },
              label: { type: "string" },
            },
          },
        },
        labels: { type: "array", items: { type: "string" } },
        query: { type: "string" },
        mode: { type: "string", enum: ["soft", "hard"] },
        diagonalPrior: { type: "number" },
      },
    },
  };
}

/** The framework-agnostic tool: descriptor plus a JSON-safe handler. */
export const bayesConsensusTool = {
  ...describeTool(),
  handler: (input: unknown): unknown => toJsonSafe(runTool(input)),
};
