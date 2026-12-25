import { describe, expect, it } from "vitest";
import players from "../data/ucl/players.json";
import squads from "../data/ucl/squads.json";
import uclData from "../data/competitions/ucl.json";
import type { Player, Squad } from "./types";
import { FORMATIONS } from "./formations";
import { pickBestXI } from "./worldcup";
import { UCL_FINISH_ORDER } from "./ucl";
import { runUclMonteCarlo, UCL_USER_ID } from "./uclMonteCarlo";

const PLAYERS = players as Player[];
const SQUADS = squads as Squad[];
const POTS = uclData.pots as Record<string, string[]>;
const byId = new Map(PLAYERS.map((p) => [p.id, p]));

function xiOf(squadId: string) {
  const squad = SQUADS.find((s) => s.id === squadId)!;
  return pickBestXI(squad.playerIds.map((id) => byId.get(id)!));
}

const input = (squadId: string, seed = "mc") => ({
  seed, xi: xiOf(squadId), squads: SQUADS, players: PLAYERS, pots: POTS, userTeamName: "Me", replacedTeamId: "sabah-ucl", runs: 400,
});

describe("UCL data", () => {
  it("has 36 clubs in four pots of nine, each with a full XI plus a few squad players", () => {
    expect(SQUADS).toHaveLength(36);
    for (const pot of ["1", "2", "3", "4"]) expect(POTS[pot]).toHaveLength(9);
    for (const squad of SQUADS) {
      expect(squad.playerIds.length).toBeGreaterThanOrEqual(11);
      expect(squad.playerIds.length).toBeLessThanOrEqual(22);
    }
    expect(FORMATIONS["4-3-3"]).toHaveLength(11);
  });
});

describe("UCL Monte Carlo", () => {
  it("probabilities are consistent and the user takes the replaced club's place", () => {
    const r = runUclMonteCarlo(input("real-madrid-ucl"));
    const sum = UCL_FINISH_ORDER.reduce((s, f) => s + r.finishProbabilities[f], 0);
    expect(sum).toBeCloseTo(1, 10);
    expect(r.positionProbabilities.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(r.directR16 + r.playoff + r.finishProbabilities.league).toBeCloseTo(1, 10);
    expect(r.teams).toHaveLength(36);
    expect(r.teams.some((t) => t.id === "sabah-ucl")).toBe(false);
    expect(r.teams.find((t) => t.id === UCL_USER_ID)?.pot).toBe(4);
    expect(r.avgWins + r.avgDraws + r.avgLosses).toBeCloseTo(8, 10);
    expect(r.reachedR16).toBeGreaterThanOrEqual(r.reachedQF);
    expect(r.champion).toBeLessThanOrEqual(r.reachedFinal);
  });

  it("is deterministic and a much stronger XI does better than a much weaker one", () => {
    const a = runUclMonteCarlo(input("real-madrid-ucl", "same"));
    const b = runUclMonteCarlo(input("real-madrid-ucl", "same"));
    expect(b.finishProbabilities).toEqual(a.finishProbabilities);
    const weak = runUclMonteCarlo(input("viking-ucl", "same"));
    expect(a.avgPoints).toBeGreaterThan(weak.avgPoints + 4);
    expect(a.champion).toBeGreaterThan(weak.champion);
    expect(a.avgPosition).toBeLessThan(weak.avgPosition);
  });

  it("scenarios are real seasons that match their stated finish", () => {
    const r = runUclMonteCarlo(input("arsenal-ucl"));
    expect(r.scenarios.length).toBeGreaterThan(0);
    for (const s of r.scenarios) {
      expect(s.run.finishOf[UCL_USER_ID]).toBe(s.finish);
      expect(s.run.matches).toHaveLength(144);
    }
    expect(r.topScorers[0].avgGoals).toBeGreaterThan(0);
  });
});
