import { describe, expect, it } from "vitest";
import { createRng } from "./rng";
import { computeLambda, simulateKnockout, simulateMatch } from "./match";

describe("computeLambda", () => {
  it("clamps to the configured min/max", () => {
    expect(computeLambda(10, 99, false)).toBeGreaterThanOrEqual(0.15);
    expect(computeLambda(99, 1, false)).toBeLessThanOrEqual(4.5);
  });

  it("gives the home side a boost", () => {
    const home = computeLambda(70, 70, true);
    const away = computeLambda(70, 70, false);
    expect(home).toBeGreaterThan(away);
  });

  it("rewards an attack advantage over the opponent's defense", () => {
    const strong = computeLambda(90, 50, false);
    const weak = computeLambda(50, 90, false);
    expect(strong).toBeGreaterThan(weak);
  });
});

describe("simulateMatch", () => {
  it("returns non-negative integer goal counts", () => {
    const rng = createRng("match-test");
    for (let i = 0; i < 200; i++) {
      const result = simulateMatch(rng, { attack: 75, defense: 75 }, { attack: 75, defense: 75 }, false, false);
      expect(Number.isInteger(result.goalsA)).toBe(true);
      expect(Number.isInteger(result.goalsB)).toBe(true);
      expect(result.goalsA).toBeGreaterThanOrEqual(0);
      expect(result.goalsB).toBeGreaterThanOrEqual(0);
    }
  });

  it("is deterministic for the same rng seed", () => {
    const a = createRng("match-determinism");
    const b = createRng("match-determinism");
    const resultA = simulateMatch(a, { attack: 80, defense: 60 }, { attack: 60, defense: 80 }, true, false);
    const resultB = simulateMatch(b, { attack: 80, defense: 60 }, { attack: 60, defense: 80 }, true, false);
    expect(resultA).toEqual(resultB);
  });
});

describe("simulateKnockout", () => {
  it("always produces a winner, never a draw", () => {
    const rng = createRng("knockout-test");
    for (let i = 0; i < 300; i++) {
      const result = simulateKnockout(
        rng,
        { attack: 70, defense: 70, gk: 70 },
        { attack: 70, defense: 70, gk: 70 },
      );
      expect(["A", "B"]).toContain(result.winner);
      if (!result.wentToPenalties) {
        expect(result.goalsA).not.toBe(result.goalsB);
      }
    }
  });

  it("flags extra time and penalties only when the score is level after 90", () => {
    const rng = createRng("knockout-flags");
    for (let i = 0; i < 300; i++) {
      const result = simulateKnockout(
        rng,
        { attack: 65, defense: 65, gk: 60 },
        { attack: 65, defense: 65, gk: 60 },
      );
      if (!result.wentToExtraTime) {
        expect(result.goalsA).not.toBe(result.goalsB);
      }
      if (result.wentToPenalties) {
        expect(result.goalsA).toBe(result.goalsB);
      }
    }
  });

  it("gives the better goalkeeper a penalty-shootout edge over many shootouts", () => {
    const rng = createRng("penalty-edge");
    let strongGkWins = 0;
    let shootouts = 0;
    for (let i = 0; i < 4000; i++) {
      const result = simulateKnockout(
        rng,
        { attack: 60, defense: 60, gk: 95 },
        { attack: 60, defense: 60, gk: 40 },
      );
      if (result.wentToPenalties) {
        shootouts++;
        if (result.winner === "A") strongGkWins++;
      }
    }
    expect(shootouts).toBeGreaterThan(0);
    expect(strongGkWins / shootouts).toBeGreaterThan(0.55);
  });
});
