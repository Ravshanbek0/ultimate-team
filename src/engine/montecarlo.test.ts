import { describe, expect, it } from "vitest";
import type { OpponentTeam, Player } from "./types";
import { FORMATIONS } from "./formations";
import type { XIEntry } from "./strength";
import { runWorldCupMonteCarlo } from "./montecarlo";

function makeOpponents(count: number): OpponentTeam[] {
  const pots: (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];
  return Array.from({ length: count }, (_, i) => ({
    id: `T${i}`,
    name: `Team ${i}`,
    attack: 60 + (i % 20),
    defense: 60 + ((i + 5) % 20),
    pot: pots[Math.floor(i / (count / 4))],
  }));
}

function makeXi(attack: number, defense: number): XIEntry[] {
  const slots = FORMATIONS["4-3-3"];
  return slots.map((slot) => {
    const player: Player = {
      id: `p-${slot.id}`,
      name: slot.id,
      nation: "XXX",
      positions: [slot.position],
      rating: 80,
      attack: slot.position === "GK" ? 10 : attack,
      defense: slot.position === "GK" ? 40 : defense,
      gk: slot.position === "GK" ? 80 : undefined,
    };
    return { slot, player };
  });
}

describe("runWorldCupMonteCarlo", () => {
  it("is deterministic for the same seed", () => {
    const opponents = makeOpponents(48);
    const xi = makeXi(80, 75);
    const resultA = runWorldCupMonteCarlo({ seed: "mc-fixed", xi, opponents, userTeamName: "Test XI", runs: 150 });
    const resultB = runWorldCupMonteCarlo({ seed: "mc-fixed", xi, opponents, userTeamName: "Test XI", runs: 150 });
    expect(resultA.stageProbabilities).toEqual(resultB.stageProbabilities);
    expect(resultA.avgGoalsFor).toBeCloseTo(resultB.avgGoalsFor);
    expect(resultA.replacedTeamId).toBe(resultB.replacedTeamId);
  });

  it("returns probabilities in [0, 1] that only shrink deeper into the bracket", () => {
    const opponents = makeOpponents(48);
    const xi = makeXi(78, 72);
    const result = runWorldCupMonteCarlo({ seed: "mc-monotonic", xi, opponents, userTeamName: "Test XI", runs: 400 });
    const { stageProbabilities: s } = result;
    for (const p of Object.values(s)) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
    expect(s.roundOf32).toBeGreaterThanOrEqual(s.roundOf16);
    expect(s.roundOf16).toBeGreaterThanOrEqual(s.quarterfinal);
    expect(s.quarterfinal).toBeGreaterThanOrEqual(s.semifinal);
    expect(s.semifinal).toBeGreaterThanOrEqual(s.final);
    expect(s.final).toBeGreaterThanOrEqual(s.champion);
  });

  it("reports more top-scorer goals for a stronger attack", () => {
    const opponents = makeOpponents(48);
    const weakXi = makeXi(55, 70);
    const strongXi = makeXi(95, 70);
    const weak = runWorldCupMonteCarlo({ seed: "mc-scorers", xi: weakXi, opponents, userTeamName: "Weak", runs: 300 });
    const strong = runWorldCupMonteCarlo({ seed: "mc-scorers", xi: strongXi, opponents, userTeamName: "Strong", runs: 300 });
    expect(strong.avgGoalsFor).toBeGreaterThan(weak.avgGoalsFor);
  });

  it("calls onProgress and finishes at the total run count", () => {
    const opponents = makeOpponents(48);
    const xi = makeXi(80, 75);
    const calls: Array<[number, number]> = [];
    const result = runWorldCupMonteCarlo({
      seed: "mc-progress",
      xi,
      opponents,
      userTeamName: "Test XI",
      runs: 50,
      onProgress: (done, total) => calls.push([done, total]),
    });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[calls.length - 1]).toEqual([50, result.runs]);
  });
});
