import { describe, expect, it } from "vitest";
import { createRng } from "./rng";
import type { OpponentTeam } from "./types";
import {
  USER_TEAM_ID,
  buildCompetitionTeams,
  drawGroups,
  pickDefaultReplacedTeamId,
  simulateWorldCupOnce,
} from "./worldcup";
import type { XIEntry } from "./strength";
import { FORMATIONS } from "./formations";
import type { Player } from "./types";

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

function makeXi(): XIEntry[] {
  const slots = FORMATIONS["4-3-3"];
  return slots.map((slot) => {
    const player: Player = {
      id: `p-${slot.id}`,
      name: slot.id,
      nation: "XXX",
      positions: [slot.position],
      rating: 80,
      attack: slot.position === "GK" ? 10 : 75,
      defense: slot.position === "GK" ? 40 : 65,
      gk: slot.position === "GK" ? 80 : undefined,
    };
    return { slot, player };
  });
}

describe("buildCompetitionTeams", () => {
  it("replaces exactly one opponent with the user's team", () => {
    const opponents = makeOpponents(48);
    const teams = buildCompetitionTeams(opponents, { attack: 80, defense: 75, gk: 85 }, "Test XI", "T40");
    expect(teams).toHaveLength(48);
    expect(teams.filter((t) => t.isUser)).toHaveLength(1);
    expect(teams.find((t) => t.id === "T40")).toBeUndefined();
    expect(teams.find((t) => t.id === USER_TEAM_ID)?.name).toBe("Test XI");
  });
});

describe("drawGroups", () => {
  it("creates 12 groups of 4 with one team per pot each", () => {
    const opponents = makeOpponents(48);
    const rng = createRng("draw-test");
    const teams = buildCompetitionTeams(opponents, { attack: 80, defense: 75, gk: 85 }, "Test XI", "T40");
    const groups = drawGroups(rng, teams);
    expect(groups).toHaveLength(12);
    for (const group of groups) {
      expect(group.teams).toHaveLength(4);
      const pots = group.teams.map((t) => t.pot).sort();
      expect(pots).toEqual([1, 2, 3, 4]);
    }
  });

  it("places all 48 teams exactly once", () => {
    const opponents = makeOpponents(48);
    const rng = createRng("draw-coverage");
    const teams = buildCompetitionTeams(opponents, { attack: 80, defense: 75, gk: 85 }, "Test XI", "T40");
    const groups = drawGroups(rng, teams);
    const allIds = groups.flatMap((g) => g.teams.map((t) => t.id));
    expect(new Set(allIds).size).toBe(48);
  });
});

describe("pickDefaultReplacedTeamId", () => {
  it("picks a team from pot 4", () => {
    const opponents = makeOpponents(48);
    const rng = createRng("pick-default");
    const id = pickDefaultReplacedTeamId(rng, opponents);
    const team = opponents.find((o) => o.id === id);
    expect(team?.pot).toBe(4);
  });
});

describe("simulateWorldCupOnce", () => {
  it("never reports a later stage without the earlier ones", () => {
    const opponents = makeOpponents(48);
    const rng = createRng("tournament-consistency");
    const xi = makeXi();
    const teams = buildCompetitionTeams(opponents, { attack: 85, defense: 80, gk: 88 }, "Test XI", "T40");
    const groups = drawGroups(rng, teams);

    for (let i = 0; i < 200; i++) {
      const result = simulateWorldCupOnce(rng, groups, xi);
      if (result.reachedR16) expect(result.reachedR32).toBe(true);
      if (result.reachedQF) expect(result.reachedR16).toBe(true);
      if (result.reachedSF) expect(result.reachedQF).toBe(true);
      if (result.reachedFinal) expect(result.reachedSF).toBe(true);
      if (result.champion) expect(result.reachedFinal).toBe(true);
      if (result.thirdPlace) expect(result.reachedSF).toBe(true);
      expect(result.goalsFor).toBeGreaterThanOrEqual(0);
      expect(result.goalsAgainst).toBeGreaterThanOrEqual(0);
    }
  });

  it("only credits goals to players in the supplied XI", () => {
    const opponents = makeOpponents(48);
    const rng = createRng("scorer-consistency");
    const xi = makeXi();
    const validIds = new Set(xi.map((e) => e.player.id));
    const teams = buildCompetitionTeams(opponents, { attack: 90, defense: 85, gk: 90 }, "Test XI", "T40");
    const groups = drawGroups(rng, teams);

    for (let i = 0; i < 50; i++) {
      const result = simulateWorldCupOnce(rng, groups, xi);
      for (const playerId of Object.keys(result.scorerGoals)) {
        expect(validIds.has(playerId)).toBe(true);
      }
    }
  });

  it("gives a much stronger team a higher chance of reaching the knockouts", () => {
    const opponents = makeOpponents(48);
    const rng = createRng("strength-matters");
    const xi = makeXi();
    const teams = buildCompetitionTeams(opponents, { attack: 95, defense: 92, gk: 92 }, "Dominant XI", "T40");
    const groups = drawGroups(rng, teams);

    let reachedR32 = 0;
    const n = 300;
    for (let i = 0; i < n; i++) {
      const result = simulateWorldCupOnce(rng, groups, xi);
      if (result.reachedR32) reachedR32++;
    }
    expect(reachedR32 / n).toBeGreaterThan(0.6);
  });
});
