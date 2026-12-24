import type { Player, Squad } from "./types";
import type { RNG } from "./rng";
import type { Position } from "./types";
import { effectiveRating, positionPenalty } from "./strength";
import {
  MIN_OFFER_RATING,
  PITY_NO_ELITE_STREAK,
  PLAYER_TIER_THRESHOLDS,
  POSITION_PENALTY,
  SPIN_OFFER_SIZE,
  SPIN_TIER_PROBS,
  SQUAD_TIER_POOL_FRACTIONS,
} from "./config";

export type Tier = "ELITE" | "GOLD" | "SILVER" | "BRONZE";

/** Classifies a player's rating into an ELITE/GOLD/SILVER/BRONZE badge tier. */
export function playerTier(rating: number): Tier {
  if (rating >= PLAYER_TIER_THRESHOLDS.ELITE) return "ELITE";
  if (rating >= PLAYER_TIER_THRESHOLDS.GOLD) return "GOLD";
  if (rating >= PLAYER_TIER_THRESHOLDS.SILVER) return "SILVER";
  return "BRONZE";
}

/** A squad's strength: the average rating of its 11 highest-rated players, regardless of position. */
export function squadStrength(squad: Squad, playersById: Map<string, Player>): number {
  const top11 = squad.playerIds
    .map((id) => playersById.get(id))
    .filter((p): p is Player => p !== undefined)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 11);
  if (top11.length === 0) return 0;
  return top11.reduce((sum, p) => sum + p.rating, 0) / top11.length;
}

export interface SquadTierPools {
  ELITE: Squad[];
  GOLD: Squad[];
  SILVER: Squad[];
  BRONZE: Squad[];
}

/** Partitions squads into ELITE/GOLD/SILVER/BRONZE pools by team strength, strongest squads first. */
export function buildSquadTierPools(
  squads: Squad[],
  playersById: Map<string, Player>,
  fractions: { ELITE: number; GOLD: number; SILVER: number } = SQUAD_TIER_POOL_FRACTIONS,
): SquadTierPools {
  const ranked = [...squads].sort((a, b) => squadStrength(b, playersById) - squadStrength(a, playersById));
  const eliteCount = Math.round(ranked.length * fractions.ELITE);
  const goldCount = Math.round(ranked.length * fractions.GOLD);
  const silverCount = Math.round(ranked.length * fractions.SILVER);
  return {
    ELITE: ranked.slice(0, eliteCount),
    GOLD: ranked.slice(eliteCount, eliteCount + goldCount),
    SILVER: ranked.slice(eliteCount + goldCount, eliteCount + goldCount + silverCount),
    BRONZE: ranked.slice(eliteCount + goldCount + silverCount),
  };
}

/**
 * Rolls a spin's tier. Honors the pity rule: after `PITY_NO_ELITE_STREAK` consecutive non-ELITE
 * spins, the next spin is forced to ELITE instead of being rolled.
 */
export function rollSpinTier(rng: RNG, noEliteStreak: number): Tier {
  if (noEliteStreak >= PITY_NO_ELITE_STREAK) return "ELITE";
  const roll = rng();
  if (roll < SPIN_TIER_PROBS.ELITE) return "ELITE";
  if (roll < SPIN_TIER_PROBS.ELITE + SPIN_TIER_PROBS.GOLD) return "GOLD";
  if (roll < SPIN_TIER_PROBS.ELITE + SPIN_TIER_PROBS.GOLD + SPIN_TIER_PROBS.SILVER) return "SILVER";
  return "BRONZE";
}

/** The no-ELITE streak to carry into the next spin, given the tier that was just rolled. */
export function nextNoEliteStreak(previousStreak: number, rolledTier: Tier): number {
  return rolledTier === "ELITE" ? 0 : previousStreak + 1;
}

/** A tier pool can be empty only if squads.length is tiny relative to the configured fractions; fall back one tier down rather than ever returning an empty draw. */
export function pickSquadFromPool(rng: RNG, pool: Squad[], pools: SquadTierPools, tier: Tier): Squad {
  if (pool.length > 0) return pool[Math.floor(rng() * pool.length)];
  const fallbackOrder: Tier[] = ["ELITE", "GOLD", "SILVER", "BRONZE"];
  const nextTier = fallbackOrder[Math.min(fallbackOrder.indexOf(tier) + 1, fallbackOrder.length - 1)];
  if (nextTier === tier) throw new Error("All squad tier pools are empty");
  return pickSquadFromPool(rng, pools[nextTier], pools, nextTier);
}

const MAX_SQUAD_REDRAWS = 25;

/**
 * Draws a squad like `pickSquadFromPool`, but redraws when the drawn squad has no usable candidate
 * left for the spun slot (e.g. its only goalkeeper, or all of a line's players, are already drafted),
 * so a spin can never dead-end now that each squad holds just one starting XI.
 */
export function pickSquadWithOffer(
  rng: RNG,
  pools: SquadTierPools,
  tier: Tier,
  hasOffer: (squad: Squad) => boolean,
): Squad {
  for (let attempt = 0; attempt < MAX_SQUAD_REDRAWS; attempt++) {
    const squad = pickSquadFromPool(rng, pools[tier], pools, tier);
    if (hasOffer(squad)) return squad;
  }
  const anyWithOffer = [...pools.ELITE, ...pools.GOLD, ...pools.SILVER, ...pools.BRONZE].find(hasOffer);
  return anyWithOffer ?? pickSquadFromPool(rng, pools[tier], pools, tier);
}

/**
 * The players a spin offers for `slotPosition`: same broad line, not already drafted, effective
 * rating at or above `MIN_OFFER_RATING`, best first, at most `SPIN_OFFER_SIZE`.
 */
export function buildOffer(
  squadPlayers: Player[],
  slotPosition: Position,
  usedIds: ReadonlySet<string>,
): Player[] {
  return squadPlayers
    .filter((p) => !usedIds.has(p.id))
    .filter((p) => positionPenalty(slotPosition, p.positions) >= POSITION_PENALTY.SAME_LINE)
    .filter((p) => effectiveRating(p, slotPosition) >= MIN_OFFER_RATING)
    .sort((a, b) => effectiveRating(b, slotPosition) - effectiveRating(a, slotPosition))
    .slice(0, SPIN_OFFER_SIZE);
}
