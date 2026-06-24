// The single error type BayesConsensus throws, plus an invariant helper. One error class keeps failures from
// the model easy to catch and classify without leaking internal module details.

/**
 * Stable, machine-readable codes for every failure mode the model can raise. Callers switch on `error.code`
 * rather than parsing messages.
 */
export type BayesConsensusErrorCode =
  | "INVALID_CONFIG"
  | "INVALID_AGENT"
  | "INVALID_ITEM"
  | "INVALID_LABEL"
  | "INVALID_VOTE"
  | "INVALID_STATE"
  | "INVALID_SNAPSHOT"
  | "NUMERIC";

/** The only error type the package throws. */
export class BayesConsensusError extends Error {
  readonly code: BayesConsensusErrorCode;

  constructor(code: BayesConsensusErrorCode, message: string) {
    super(message);
    this.name = "BayesConsensusError";
    this.code = code;
    // Preserve the prototype chain when compiled to older targets.
    Object.setPrototypeOf(this, BayesConsensusError.prototype);
  }
}

/**
 * Throw a {@link BayesConsensusError} with the given code when `condition` is falsy. Narrows the type for the
 * caller on the happy path.
 */
export function invariant(
  condition: unknown,
  code: BayesConsensusErrorCode,
  message: string,
): asserts condition {
  if (!condition) {
    throw new BayesConsensusError(code, message);
  }
}
