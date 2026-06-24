// The only entry point that touches a Node built-in. It re-exports the full core and adds a loader for votes
// from JSON or CSV files, so a Node service can feed disk-backed votes into a consensus model. Everything here
// is defensively validated. The files hold only votes (item, agent, label), never any other agent state.

import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { BayesConsensusError, invariant } from "../errors.js";
import type { Vote } from "../types.js";

export * from "../index.js";

function readTextFile(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    throw new BayesConsensusError("INVALID_CONFIG", `cannot read file ${path}: ${(error as Error).message}`);
  }
}

/** Read and parse a JSON file, throwing a typed error on a read or parse failure. */
export function readJsonFile(path: string): unknown {
  const text = readTextFile(path);
  try {
    return JSON.parse(text);
  } catch {
    throw new BayesConsensusError("INVALID_CONFIG", `invalid JSON in ${path}`);
  }
}

function requireString(value: unknown, where: string): string {
  invariant(
    typeof value === "string" && value.length > 0,
    "INVALID_VOTE",
    `${where} must be a non-empty string`,
  );
  return value;
}

function csvRows(text: string): string[][] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  invariant(lines.length >= 2, "INVALID_VOTE", "CSV needs a header row and at least one data row");
  const rows: string[][] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = (lines[i] as string).split(",").map((cell) => cell.trim());
    invariant(
      cells.length >= 3,
      "INVALID_VOTE",
      `CSV row ${i} has ${cells.length} cells, expected at least 3`,
    );
    rows.push(cells);
  }
  return rows;
}

/** Load votes from a JSON array of { item, agent, label } or a CSV with that header. */
export function loadVotes(path: string): Vote[] {
  if (extname(path).toLowerCase() === ".csv") {
    return csvRows(readTextFile(path)).map((cells, i) => ({
      item: requireString(cells[0], `row ${i + 1} item`),
      agent: requireString(cells[1], `row ${i + 1} agent`),
      label: requireString(cells[2], `row ${i + 1} label`),
    }));
  }
  const data = readJsonFile(path);
  invariant(Array.isArray(data), "INVALID_VOTE", `${path} must be a JSON array of votes`);
  return data.map((raw, i) => {
    invariant(typeof raw === "object" && raw !== null, "INVALID_VOTE", `row ${i} must be an object`);
    const row = raw as Record<string, unknown>;
    return {
      item: requireString(row["item"], `row ${i} item`),
      agent: requireString(row["agent"], `row ${i} agent`),
      label: requireString(row["label"], `row ${i} label`),
    };
  });
}
