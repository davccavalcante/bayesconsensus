// The public barrel: the full BayesConsensus toolkit. The facade ConsensusModel is what most callers use; the
// functional Dawid-Skene core, the confusion-matrix and majority primitives, calibration, the tool adapter, and
// the audit chain are all re-exported for direct use. The core is node-free; only `@takk/bayesconsensus/node`
// touches a Node built-in.

export * from "./adapter/index.js";
export * from "./audit/index.js";
export * from "./calibration/index.js";
export * from "./confusion/index.js";
export * from "./consensus/index.js";
export * from "./dawidskene/index.js";
export * from "./diversity/index.js";
export * from "./errors.js";
export * from "./majority/index.js";
export * from "./online/index.js";
export { mulberry32, sampleCategorical, sampleInt } from "./rng.js";
export * from "./types.js";
export type { IndexedVotes } from "./vote/index.js";
export { agentId, itemId, label, VoteSet } from "./vote/index.js";
