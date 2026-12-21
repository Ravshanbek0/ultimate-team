/**
 * Shared club-league price formula (Problem 0 of the club-data task series). Used by both
 * scripts/build-ratings.ts (to bake `price` into public/data/club-players.json) and, if the app
 * ever displays a price computed on the fly instead of the baked value, by the app itself -- the
 * same formula must never be duplicated. This is separate from engine/pricing.ts, which prices
 * the existing World Cup national-squad players on a different, unrelated formula.
 */

export type ClubPosition = "Attacker" | "Midfielder" | "Defender" | "Goalkeeper";

export interface MarketValueInput {
  ovr: number;
  age: number;
  position: ClubPosition;
}

const PRICE_BASE_M = 3;
const PRICE_GROWTH = 1.2;
const PRICE_OVR_BASELINE = 70;
export const PRICE_MIN_M = 0.5;

/** Age brackets in ascending order: [maxAge, factor]. An age past the last bracket gets AGE_FACTOR_OLDEST. */
const AGE_BRACKETS: ReadonlyArray<readonly [number, number]> = [
  [21, 1.5],
  [24, 1.3],
  [28, 1.0],
  [30, 0.75],
  [32, 0.5],
];
const AGE_FACTOR_OLDEST = 0.3;

const POSITION_FACTORS: Record<ClubPosition, number> = {
  Attacker: 1.1,
  Midfielder: 1.0,
  Defender: 0.85,
  Goalkeeper: 0.7,
};

function ageFactor(age: number): number {
  for (const [maxAge, factor] of AGE_BRACKETS) {
    if (age <= maxAge) return factor;
  }
  return AGE_FACTOR_OLDEST;
}

/** price = 3 * 1.2^(ovr-70) * ageFactor(age) * positionFactor(position), rounded to $0.5M, floor $0.5M. */
export function marketValue({ ovr, age, position }: MarketValueInput): number {
  const base = PRICE_BASE_M * Math.pow(PRICE_GROWTH, ovr - PRICE_OVR_BASELINE);
  const price = base * ageFactor(age) * POSITION_FACTORS[position];
  return Math.max(PRICE_MIN_M, Math.round(price * 2) / 2);
}
