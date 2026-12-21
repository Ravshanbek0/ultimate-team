import type { Player, Squad } from "./types";
import type { RNG } from "./rng";
import { PITY_BRONZE_STREAK, PLAYER_TIER_THRESHOLDS, SPIN_TIER_PROBS, SQUAD_TIER_POOL_FRACTIONS } from "./config";

export type Tier = "GOLD" | "SILVER" | "BRONZE";

/** Classifies a player's rating into a GOLD/SILVER/BRONZE badge tier. */
export function playerTier(rating: number): Tier {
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
  GOLD: Squad[];
  SILVER: Squad[];
  BRONZE: Squad[];
}

/** Partitions squads into GOLD/SILVER/BRONZE pools by team strength, strongest squads first. */
export function buildSquadTierPools(squads: Squad[], playersById: Map<string, Player>): SquadTierPools {
  const ranked = [...squads].sort((a, b) => squadStrength(b, playersById) - squadStrength(a, playersById));
  const goldCount = Math.round(ranked.length * SQUAD_TIER_POOL_FRACTIONS.GOLD);
  const silverCount = Math.round(ranked.length * SQUAD_TIER_POOL_FRACTIONS.SILVER);
  return {
    GOLD: ranked.slice(0, goldCount),
    SILVER: ranked.slice(goldCount, goldCount + silverCount),
    BRONZE: ranked.slice(goldCount + silverCount),
  };
}

/**
 * Rolls a spin's tier. Honors the pity rule: after `PITY_BRONZE_STREAK` consecutive BRONZE
 * spins, the next spin is forced to GOLD instead of being rolled.
 */
export function rollSpinTier(rng: RNG, bronzeStreak: number): Tier {
  if (bronzeStreak >= PITY_BRONZE_STREAK) return "GOLD";
  const roll = rng();
  if (roll < SPIN_TIER_PROBS.GOLD) return "GOLD";
  if (roll < SPIN_TIER_PROBS.GOLD + SPIN_TIER_PROBS.SILVER) return "SILVER";
  return "BRONZE";
}

/** The bronze streak to carry into the next spin, given the tier that was just rolled. */
export function nextBronzeStreak(previousStreak: number, rolledTier: Tier): number {
  return rolledTier === "BRONZE" ? previousStreak + 1 : 0;
}

export function pickSquadFromPool(rng: RNG, pool: Squad[]): Squad {
  return pool[Math.floor(rng() * pool.length)];
}
