import type { RNG } from "./rng";
import { poissonRandom } from "./poisson";
import { computeLanes } from "./lanes";
import type { XIEntry } from "./strength";
import { BASE_GOALS, SCALE, HOME_ADV, MISMATCH_GAP, MISMATCH_EXTRA, LAMBDA_MIN, LAMBDA_MAX, EXTRA_TIME_FACTOR } from "./config";

export interface MatchStrength {
  attack: number;
  defense: number;
  /**
   * The lineup behind these numbers. When both teams of a match carry one, the individual duels between them
   * (engine/lanes.ts) add a small, capped adjustment to each side's attack, the same one the match report uses.
   * Without a lineup the match is played on the plain team strengths.
   */
  xi?: XIEntry[];
}

const laneCache = new WeakMap<XIEntry[], WeakMap<XIEntry[], number>>();

/** What the duels of `a`'s attackers against `b`'s defenders add to `a`'s attack (0 when a lineup is missing). Cached per pair. */
export function laneAdjustment(a: MatchStrength, b: MatchStrength): number {
  if (!a.xi || !b.xi || a.xi.length === 0 || b.xi.length === 0) return 0;
  let inner = laneCache.get(a.xi);
  if (!inner) {
    inner = new WeakMap();
    laneCache.set(a.xi, inner);
  }
  let value = inner.get(b.xi);
  if (value === undefined) {
    value = computeLanes(a.xi, b.xi).adjustment;
    inner.set(b.xi, value);
  }
  return value;
}

/** Expected goals of `a` against `b`, including the duels between their lineups when both are known. */
export function lambdaBetween(a: MatchStrength, b: MatchStrength, aIsHome: boolean): number {
  return computeLambda(a.attack + laneAdjustment(a, b), b.defense, aIsHome);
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

/**
 * Expected goals of one team. `scale` is how many rating points make the goal rate e times larger (a smaller one lets
 * a rating gap count for more), `baseGoals` the rate at an attack-minus-defence gap of 0; both default to the global model.
 */
export function computeLambda(
  attack: number,
  opponentDefense: number,
  isHome: boolean,
  scale: number = SCALE,
  baseGoals: number = BASE_GOALS,
): number {
  const gap = steepenMismatch(attack - opponentDefense);
  const raw = baseGoals * Math.exp(gap / scale) * (isHome ? HOME_ADV : 1);
  return Math.min(LAMBDA_MAX, Math.max(LAMBDA_MIN, raw));
}

export function simulateMatch(
  rng: RNG,
  a: MatchStrength,
  b: MatchStrength,
  homeA: boolean,
  homeB: boolean,
): MatchResult {
  const lambdaA = lambdaBetween(a, b, homeA);
  const lambdaB = lambdaBetween(b, a, homeB);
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
    const lambdaA = lambdaBetween(a, b, false) * EXTRA_TIME_FACTOR;
    const lambdaB = lambdaBetween(b, a, false) * EXTRA_TIME_FACTOR;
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
