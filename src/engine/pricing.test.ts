import { describe, expect, it } from "vitest";
import { priceFor, PRICE_MAX_M, PRICE_MIN_M } from "./pricing";
import type { Player } from "./types";

function makePlayer(overrides: Partial<Player>): Player {
  return {
    id: "p",
    name: "Player",
    nation: "XXX",
    positions: ["ST"],
    rating: 70,
    attack: 70,
    defense: 70,
    ...overrides,
  };
}

describe("priceFor", () => {
  it("prices a 70-rated player at the formula's base value", () => {
    expect(priceFor(makePlayer({ rating: 70 }))).toBeCloseTo(1.5, 5);
  });

  it("increases monotonically with rating", () => {
    const ratings = [48, 55, 65, 70, 80, 90, 94];
    const prices = ratings.map((rating) => priceFor(makePlayer({ rating })));
    for (let i = 1; i < prices.length; i++) {
      expect(prices[i]).toBeGreaterThanOrEqual(prices[i - 1]);
    }
  });

  it("never prices below the floor", () => {
    expect(priceFor(makePlayer({ rating: 48 }))).toBeGreaterThanOrEqual(PRICE_MIN_M);
  });

  it("never prices above the cap", () => {
    expect(priceFor(makePlayer({ rating: 99 }))).toBeLessThanOrEqual(PRICE_MAX_M);
  });

  it("respects an explicit priceM override", () => {
    expect(priceFor(makePlayer({ rating: 94, priceM: 12.3 }))).toBe(12.3);
  });
});
