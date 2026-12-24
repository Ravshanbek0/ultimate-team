import type { RNG } from "./rng";
import { poissonRandom } from "./poisson";
import { BASE_GOALS, SCALE, HOME_ADV, MISMATCH_GAP, MISMATCH_EXTRA, LAMBDA_MIN, LAMBDA_MAX, EXTRA_TIME_FACTOR } from "./config";

export interface MatchStrength {
  attack: number;
  defense: number;
}

export interface MatchResult {
  goalsA: number;
  goalsB: number;
}

export interface KnockoutStrength extends MatchStrength {
  gk: number;
}

export type Side = "A" | "B";

export interface KnockoutResult extends MatchResult {
  /** Goals after 90 minutes only, before any extra time (`goalsA/goalsB` are the final totals). */
  regulationA: number;
  regulationB: number;
  winner: Side;
  wentToExtraTime: boolean;
  wentToPenalties: boolean;
}

/** Counts the part of a rating gap beyond `MISMATCH_GAP` more heavily, in either direction (see config.ts). */
export function steepenMismatch(gap: number): number {
  const beyond = Math.abs(gap) - MISMATCH_GAP;
  return beyond > 0 ? gap + Math.sign(gap) * beyond * MISMATCH_EXTRA : gap;
}

export function computeLambda(attack: number, opponentDefense: number, isHome: boolean): number {
  const gap = steepenMismatch(attack - opponentDefense);
  const raw = BASE_GOALS * Math.exp(gap / SCALE) * (isHome ? HOME_ADV : 1);
  return Math.min(LAMBDA_MAX, Math.max(LAMBDA_MIN, raw));
}

export function simulateMatch(
  rng: RNG,
  a: MatchStrength,
  b: MatchStrength,
  homeA: boolean,
  homeB: boolean,
): MatchResult {
  const lambdaA = computeLambda(a.attack, b.defense, homeA);
  const lambdaB = computeLambda(b.attack, a.defense, homeB);
  return {
    goalsA: poissonRandom(rng, lambdaA),
    goalsB: poissonRandom(rng, lambdaB),
  };
}

/** A single-leg knockout match on neutral ground: extra time then penalties if level. */
export function simulateKnockout(rng: RNG, a: KnockoutStrength, b: KnockoutStrength): KnockoutResult {
  const regulation = simulateMatch(rng, a, b, false, false);
  let goalsA = regulation.goalsA;
  let goalsB = regulation.goalsB;
  let wentToExtraTime = false;
  let wentToPenalties = false;

  if (goalsA === goalsB) {
    wentToExtraTime = true;
    const lambdaA = computeLambda(a.attack, b.defense, false) * EXTRA_TIME_FACTOR;
    const lambdaB = computeLambda(b.attack, a.defense, false) * EXTRA_TIME_FACTOR;
    goalsA += poissonRandom(rng, lambdaA);
    goalsB += poissonRandom(rng, lambdaB);
  }

  let winner: Side;
  if (goalsA > goalsB) {
    winner = "A";
  } else if (goalsB > goalsA) {
    winner = "B";
  } else {
    wentToPenalties = true;
    const winChanceA = 0.5 + (a.gk - b.gk) / 400;
    winner = rng() < winChanceA ? "A" : "B";
  }

  return {
    goalsA,
    goalsB,
    regulationA: regulation.goalsA,
    regulationB: regulation.goalsB,
    winner,
    wentToExtraTime,
    wentToPenalties,
  };
}
