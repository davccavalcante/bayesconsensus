// A tiny deterministic RNG and the categorical sampler the calibration simulator uses. Inference itself is
// fully deterministic and uses none of this; randomness only drives the simulated-agent experiments that
// MEASURE calibration, so those experiments are reproducible from a seed.

/** A seeded mulberry32 generator returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sample an index from a categorical distribution (assumed to sum to one), via inverse-CDF. */
export function sampleCategorical(rng: () => number, probabilities: readonly number[]): number {
  const u = rng();
  let cumulative = 0;
  for (let i = 0; i < probabilities.length; i++) {
    cumulative += probabilities[i] as number;
    if (u < cumulative) {
      return i;
    }
  }
  return probabilities.length - 1;
}

/** Sample a uniformly random integer in `[0, n)`. */
export function sampleInt(rng: () => number, n: number): number {
  return Math.floor(rng() * n);
}
