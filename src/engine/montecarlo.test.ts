import { describe, expect, it } from "vitest";
import type { Player, Squad } from "./types";
import { FORMATIONS } from "./formations";
import type { XIEntry } from "./strength";
import { runWorldCupMonteCarlo } from "./montecarlo";

function makePlayer(id: string, overrides: Partial<Player> = {}): Player {
  return {
    id,
    name: id,
    nation: "XXX",
    positions: ["CM"],
    rating: 65,
    attack: 60,
    defense: 60,
    ...overrides,
  };
}

/** A minimal 20-player squad: enough GK/DEF/MID/FWD to fill a 4-3-3 best XI. */
function makeSquadPlayers(prefix: string, strengthBase: number): Player[] {
  return [
    makePlayer(`${prefix}-gk1`, { positions: ["GK"], attack: 20, defense: strengthBase, gk: strengthBase }),
    makePlayer(`${prefix}-gk2`, { positions: ["GK"], attack: 20, defense: strengthBase - 10, gk: strengthBase - 10 }),
    makePlayer(`${prefix}-rb`, { positions: ["RB"], attack: strengthBase - 20, defense: strengthBase }),
    makePlayer(`${prefix}-cb1`, { positions: ["CB"], attack: strengthBase - 30, defense: strengthBase }),
    makePlayer(`${prefix}-cb2`, { positions: ["CB"], attack: strengthBase - 30, defense: strengthBase }),
    makePlayer(`${prefix}-lb`, { positions: ["LB"], attack: strengthBase - 20, defense: strengthBase }),
    makePlayer(`${prefix}-cb3`, { positions: ["CB"], attack: strengthBase - 30, defense: strengthBase - 5 }),
    makePlayer(`${prefix}-cdm`, { positions: ["CDM"], attack: strengthBase - 10, defense: strengthBase - 5 }),
    makePlayer(`${prefix}-cm1`, { positions: ["CM"], attack: strengthBase, defense: strengthBase - 10 }),
    makePlayer(`${prefix}-cm2`, { positions: ["CM"], attack: strengthBase, defense: strengthBase - 10 }),
    makePlayer(`${prefix}-cam`, { positions: ["CAM"], attack: strengthBase + 5, defense: strengthBase - 20 }),
    makePlayer(`${prefix}-rw`, { positions: ["RW"], attack: strengthBase + 5, defense: strengthBase - 25 }),
    makePlayer(`${prefix}-st`, { positions: ["ST"], attack: strengthBase + 10, defense: strengthBase - 30 }),
    makePlayer(`${prefix}-lw`, { positions: ["LW"], attack: strengthBase + 5, defense: strengthBase - 25 }),
    makePlayer(`${prefix}-st2`, { positions: ["ST"], attack: strengthBase, defense: strengthBase - 30 }),
    makePlayer(`${prefix}-cm3`, { positions: ["CM"], attack: strengthBase - 5, defense: strengthBase - 10 }),
    makePlayer(`${prefix}-rb2`, { positions: ["RB"], attack: strengthBase - 20, defense: strengthBase - 5 }),
    makePlayer(`${prefix}-lb2`, { positions: ["LB"], attack: strengthBase - 20, defense: strengthBase - 5 }),
    makePlayer(`${prefix}-fw3`, { positions: ["ST"], attack: strengthBase, defense: strengthBase - 30 }),
    makePlayer(`${prefix}-mid4`, { positions: ["CDM"], attack: strengthBase - 10, defense: strengthBase }),
  ];
}

function makeWorld(count: number): { squads: Squad[]; players: Player[]; groups: { id: string; teamIds: string[] }[] } {
  const players: Player[] = [];
  const squads: Squad[] = [];
  for (let i = 0; i < count; i++) {
    const prefix = `T${i}`;
    const squadPlayers = makeSquadPlayers(prefix, 60 + (i % 20));
    players.push(...squadPlayers);
    squads.push({
      id: prefix,
      kind: "national",
      code: prefix,
      name: `Team ${i}`,
      year: 2026,
      playerIds: squadPlayers.map((p) => p.id),
    });
  }
  const groups = Array.from({ length: count / 4 }, (_, i) => ({
    id: String.fromCharCode(65 + i),
    teamIds: squads.slice(i * 4, i * 4 + 4).map((s) => s.id),
  }));
  return { squads, players, groups };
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
    const { squads, players, groups } = makeWorld(48);
    const xi = makeXi(80, 75);
    const resultA = runWorldCupMonteCarlo({ seed: "mc-fixed", xi, squads, players, groups, userTeamName: "Test XI", runs: 150 });
    const resultB = runWorldCupMonteCarlo({ seed: "mc-fixed", xi, squads, players, groups, userTeamName: "Test XI", runs: 150 });
    expect(resultA.stageProbabilities).toEqual(resultB.stageProbabilities);
    expect(resultA.avgGoalsFor).toBeCloseTo(resultB.avgGoalsFor);
    expect(resultA.replacedTeamId).toBe(resultB.replacedTeamId);
  });

  it("returns probabilities in [0, 1] that only shrink deeper into the bracket", () => {
    const { squads, players, groups } = makeWorld(48);
    const xi = makeXi(78, 72);
    const result = runWorldCupMonteCarlo({ seed: "mc-monotonic", xi, squads, players, groups, userTeamName: "Test XI", runs: 400 });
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
    const { squads, players, groups } = makeWorld(48);
    const weakXi = makeXi(55, 70);
    const strongXi = makeXi(95, 70);
    const weak = runWorldCupMonteCarlo({ seed: "mc-scorers", xi: weakXi, squads, players, groups, userTeamName: "Weak", runs: 300 });
    const strong = runWorldCupMonteCarlo({ seed: "mc-scorers", xi: strongXi, squads, players, groups, userTeamName: "Strong", runs: 300 });
    expect(strong.avgGoalsFor).toBeGreaterThan(weak.avgGoalsFor);
  });

  it("calls onProgress and finishes at the total run count", () => {
    const { squads, players, groups } = makeWorld(48);
    const xi = makeXi(80, 75);
    const calls: Array<[number, number]> = [];
    const result = runWorldCupMonteCarlo({
      seed: "mc-progress",
      xi,
      squads,
      players,
      groups,
      userTeamName: "Test XI",
      runs: 50,
      onProgress: (done, total) => calls.push([done, total]),
    });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[calls.length - 1]).toEqual([50, result.runs]);
  });
});
