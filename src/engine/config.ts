import type { Position, PositionLine } from "./types";

/** Match simulation constants. */
export const BASE_GOALS = 1.35;
export const SCALE = 12;
export const HOME_ADV = 1.1;
export const LAMBDA_MIN = 0.15;
export const LAMBDA_MAX = 4.5;
export const EXTRA_TIME_FACTOR = 30 / 90;

/** Monte Carlo defaults. */
export const MONTE_CARLO_RUNS = 5000;

/** Budget mode defaults. */
export const BUDGET_DEFAULT_M = 500;

/** World Cup 2026 format constants. */
export const WORLDCUP_TEAMS = 48;
export const WORLDCUP_GROUPS = 12;
export const WORLDCUP_GROUP_SIZE = 4;
export const WORLDCUP_ADVANCING_THIRDS = 8;

export const POSITION_LINES: Record<Position, PositionLine> = {
  GK: "GK",
  RB: "DEF",
  CB: "DEF",
  LB: "DEF",
  CDM: "MID",
  CM: "MID",
  CAM: "MID",
  RW: "FWD",
  LW: "FWD",
  ST: "FWD",
};

/** Weight of each position's `attack` rating in the team attack average. */
export const ATTACK_WEIGHTS: Record<Position, number> = {
  GK: 0,
  RB: 0.25,
  CB: 0.1,
  LB: 0.25,
  CDM: 0.3,
  CM: 0.5,
  CAM: 0.8,
  RW: 0.9,
  LW: 0.9,
  ST: 1.0,
};

/** Weight of each position's `defense` rating (GK uses `gk`) in the team defense average. */
export const DEFENSE_WEIGHTS: Record<Position, number> = {
  GK: 1.3,
  RB: 0.8,
  CB: 1.0,
  LB: 0.8,
  CDM: 0.7,
  CM: 0.4,
  CAM: 0.2,
  RW: 0.15,
  LW: 0.15,
  ST: 0.1,
};

export const POSITION_PENALTY = {
  NATURAL: 1.0,
  SAME_LINE: 0.95,
  DIFFERENT_LINE: 0.8,
  GK_MISMATCH: 0.4,
} as const;

/**
 * Draft spin tiers (elite/gold/silver/bronze "pack" rarity, 365scores-style). A spin's tier
 * decides which squad-strength pool its TEAM is drawn from (see SQUAD_TIER_POOL_FRACTIONS
 * below), so an ELITE spin reliably surfaces a top squad instead of leaving squad choice to a
 * uniform 1-in-48 draw that treats World Cup 2026 contenders the same as its weakest teams.
 */
export const SPIN_TIER_PROBS = {
  ELITE: 0.1,
  GOLD: 0.3,
  SILVER: 0.4,
  BRONZE: 0.2,
} as const;

/** After this many consecutive non-ELITE spins, the next spin is forced to ELITE (pity). */
export const PITY_NO_ELITE_STREAK = 3;

/**
 * Fraction of all squads (ranked by team strength, strongest first) placed in the ELITE, GOLD
 * and SILVER pools; everything else falls to BRONZE. Tuned (see scripts/simulate-draft.ts)
 * against this project's actual player-rating distribution (median 67, only ~1.5% of players
 * rated 86+) -- these are NOT the flat OVR cutoffs a generic club-player brief might suggest,
 * which don't fit this squad's real spread.
 */
export const SQUAD_TIER_POOL_FRACTIONS = {
  ELITE: 0.04,
  GOLD: 0.12,
  SILVER: 0.29,
} as const;

/** Rating thresholds classifying a player card as ELITE/GOLD/SILVER/BRONZE for the tier badge. */
export const PLAYER_TIER_THRESHOLDS = {
  ELITE: 87,
  GOLD: 79,
  SILVER: 68,
} as const;

/** Only the top-N eligible players (by effective rating for the spun slot) are offered per spin. */
export const SPIN_OFFER_SIZE = 4;

/**
 * A spin never offers a player whose effective rating for the spun slot is below this, so the
 * user is never forced to put a clearly weak player (e.g. a 64) in their XI just because the
 * spun squad happened to have nothing better on that line. A squad with no undrafted player at
 * or above the floor for the spun slot is redrawn (see `pickSquadWithOffer`).
 */
export const MIN_OFFER_RATING = 70;

/**
 * 1v1 Auction (budget duel) constants. Lots are offered one at a time from a seeded order;
 * both sides may bid on a lot if they have an open slot the player is eligible for (same
 * line-eligibility rule as Draft/Budget mode). Highest bid when the lot closes wins the player.
 */
export const AUCTION_BUDGET_DEFAULT_M = BUDGET_DEFAULT_M;

/** Minimum amount a new bid must exceed the current highest bid by. */
export const AUCTION_BID_INCREMENT_M = 1;

/** How long a lot stays open with no bidding activity, in ms (mirrors the 20s-per-pick snake-draft default in section 6). */
export const AUCTION_LOT_DURATION_MS = 20_000;

/** A bid placed inside this many ms of the deadline triggers anti-snipe. */
export const AUCTION_ANTI_SNIPE_WINDOW_MS = 5_000;

/** Anti-snipe pushes the deadline this many ms past the triggering bid, rather than resetting the full duration. */
export const AUCTION_ANTI_SNIPE_EXTENSION_MS = 10_000;
