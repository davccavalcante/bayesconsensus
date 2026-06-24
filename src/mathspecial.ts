// The numerics the Dawid-Skene EM needs. All of inference happens in log-space: the E-step combines a class
// prior with the log-likelihood of every observed vote, and a log-sum-exp normalizes the result without ever
// multiplying raw probabilities (which would underflow for realistic agent counts).

/** Smallest probability used in place of zero, so a log is always finite. */
export const EPSILON = 1e-10;

/** Clamp `value` into the closed interval `[lo, hi]`. */
export function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

/** Natural log of a probability, floored at {@link EPSILON} so it never returns negative infinity. */
export function safeLog(probability: number): number {
  return Math.log(probability < EPSILON ? EPSILON : probability);
}

/**
 * The log of a sum of exponentials, computed stably by subtracting the maximum before exponentiating. Returns
 * negative infinity for an empty input.
 */
export function logSumExp(logValues: readonly number[]): number {
  const n = logValues.length;
  if (n === 0) {
    return Number.NEGATIVE_INFINITY;
  }
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    const v = logValues[i] as number;
    if (v > max) {
      max = v;
    }
  }
  if (max === Number.NEGATIVE_INFINITY) {
    return Number.NEGATIVE_INFINITY;
  }
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += Math.exp((logValues[i] as number) - max);
  }
  return max + Math.log(sum);
}

/**
 * Normalize a vector of unnormalized log-weights into a probability distribution that sums to one, stably via
 * log-sum-exp. An all-negative-infinity input yields a uniform distribution.
 */
export function softmaxFromLog(logWeights: readonly number[]): number[] {
  const n = logWeights.length;
  const total = logSumExp(logWeights);
  if (!Number.isFinite(total)) {
    return new Array<number>(n).fill(n > 0 ? 1 / n : 0);
  }
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.exp((logWeights[i] as number) - total);
  }
  return out;
}

/** The index of the largest element, ties broken toward the lowest index (deterministic). */
export function argmax(values: readonly number[]): number {
  let best = 0;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    if (v > bestValue) {
      bestValue = v;
      best = i;
    }
  }
  return best;
}
