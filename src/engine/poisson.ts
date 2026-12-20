import type { RNG } from "./rng";

/** Knuth's algorithm for a Poisson-distributed random integer with mean lambda. */
export function poissonRandom(rng: RNG, lambda: number): number {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng();
  } while (p > limit);
  return k - 1;
}
