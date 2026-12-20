import type { Player } from "./types";

/** price(rating) = min(200, round(1.5 * 1.245^(rating - 70), 1)) in $M, floor $0.5M. */
const PRICE_BASE = 1.5;
const PRICE_GROWTH = 1.245;
const PRICE_RATING_BASELINE = 70;
export const PRICE_MIN_M = 0.5;
export const PRICE_MAX_M = 200;

export function priceFor(player: Player): number {
  if (player.priceM !== undefined) return player.priceM;
  const raw = PRICE_BASE * Math.pow(PRICE_GROWTH, player.rating - PRICE_RATING_BASELINE);
  const rounded = Math.round(raw * 10) / 10;
  return Math.min(PRICE_MAX_M, Math.max(PRICE_MIN_M, rounded));
}
