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

/** P(X = k) for a Poisson variable with mean lambda. */
export function poissonPmf(k: number, lambda: number): number {
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p *= lambda / i;
  return p;
}

export interface OutcomeProbabilities {
  winA: number;
  draw: number;
  winB: number;
}

/** Exact win/draw/loss odds before kick-off, from the two expected-goal means (independent Poisson scores). */
export function outcomeProbabilities(lambdaA: number, lambdaB: number, maxGoals = 14): OutcomeProbabilities {
  const a = Array.from({ length: maxGoals + 1 }, (_, k) => poissonPmf(k, lambdaA));
  const b = Array.from({ length: maxGoals + 1 }, (_, k) => poissonPmf(k, lambdaB));
  let winA = 0;
  let draw = 0;
  let winB = 0;
  for (let i = 0; i <= maxGoals; i++) {
    for (let j = 0; j <= maxGoals; j++) {
      const p = a[i] * b[j];
      if (i > j) winA += p;
      else if (i === j) draw += p;
      else winB += p;
    }
  }
  const total = winA + draw + winB;
  return { winA: winA / total, draw: draw / total, winB: winB / total };
}
