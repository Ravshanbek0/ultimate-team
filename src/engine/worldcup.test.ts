import { describe, expect, it } from "vitest";
import { createRng } from "./rng";
import type { Player, Squad } from "./types";
import {
  USER_TEAM_ID,
  buildCompetitionTeams,
  buildFixedGroups,
  pickRandomReplacedSquadId,
  simulateWorldCupOnce,
} from "./worldcup";
import type { XIEntry } from "./strength";
import { FORMATIONS } from "./formations";

function makePlayer(id: string, overrides: Partial<Player> = {}): Player {
  return {
    id,
    name: id,
    nation: "XXX",
    positions: ["CM"],
    rating: 60 + (overrides.attack ?? 60) % 20,
    attack: 60,
    defense: 60,
    ...overrides,
  };
}

/** A minimal 20-player squad: enough GK/DEF/MID/FWD to fill a 4-3-3 best XI. */
function makeSquadPlayers(prefix: string, strengthBase: number): Player[] {
  const players: Player[] = [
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
  return players;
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

function playersBySquadOf(squads: Squad[], players: Player[]): Map<string, Player[]> {
  const byId = new Map(players.map((p) => [p.id, p]));
  return new Map(squads.map((s) => [s.id, s.playerIds.map((id) => byId.get(id)!).filter(Boolean)]));
}

function groupOfFrom(groups: { id: string; teamIds: string[] }[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const g of groups) for (const id of g.teamIds) map.set(id, g.id);
  return map;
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
  it("replaces exactly one squad with the user's team", () => {
    const { squads, players, groups } = makeWorld(48);
    const teams = buildCompetitionTeams(
      squads,
      playersBySquadOf(squads, players),
      groupOfFrom(groups),
      { attack: 80, defense: 75, gk: 85 },
      "Test XI",
      "T40",
    );
    expect(teams).toHaveLength(48);
    expect(teams.filter((t) => t.isUser)).toHaveLength(1);
    expect(teams.find((t) => t.id === "T40")).toBeUndefined();
    expect(teams.find((t) => t.id === USER_TEAM_ID)?.name).toBe("Test XI");
  });
});

describe("buildFixedGroups", () => {
  it("creates 12 groups of 4, keeping the user's team in its replaced squad's group", () => {
    const { squads, players, groups } = makeWorld(48);
    const teams = buildCompetitionTeams(
      squads,
      playersBySquadOf(squads, players),
      groupOfFrom(groups),
      { attack: 80, defense: 75, gk: 85 },
      "Test XI",
      "T40",
    );
    const result = buildFixedGroups(teams);
    expect(result).toHaveLength(12);
    for (const group of result) {
      expect(group.teams).toHaveLength(4);
    }
    const userGroup = result.find((g) => g.teams.some((t) => t.isUser));
    expect(userGroup?.id).toBe(groupOfFrom(groups).get("T40"));
  });

  it("places all 48 teams exactly once", () => {
    const { squads, players, groups } = makeWorld(48);
    const teams = buildCompetitionTeams(
      squads,
      playersBySquadOf(squads, players),
      groupOfFrom(groups),
      { attack: 80, defense: 75, gk: 85 },
      "Test XI",
      "T40",
    );
    const result = buildFixedGroups(teams);
    const allIds = result.flatMap((g) => g.teams.map((t) => t.id));
    expect(new Set(allIds).size).toBe(48);
  });
});

describe("pickRandomReplacedSquadId", () => {
  it("picks one of the given squads", () => {
    const { squads } = makeWorld(48);
    const rng = createRng("pick-default");
    const id = pickRandomReplacedSquadId(rng, squads);
    expect(squads.some((s) => s.id === id)).toBe(true);
  });
});

describe("simulateWorldCupOnce", () => {
  it("never reports a later stage without the earlier ones", () => {
    const { squads, players, groups } = makeWorld(48);
    const rng = createRng("tournament-consistency");
    const xi = makeXi();
    const teams = buildCompetitionTeams(
      squads,
      playersBySquadOf(squads, players),
      groupOfFrom(groups),
      { attack: 85, defense: 80, gk: 88 },
      "Test XI",
      "T40",
    );
    const worldCupGroups = buildFixedGroups(teams);

    for (let i = 0; i < 200; i++) {
      const result = simulateWorldCupOnce(rng, worldCupGroups, xi);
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
    const { squads, players, groups } = makeWorld(48);
    const rng = createRng("scorer-consistency");
    const xi = makeXi();
    const validIds = new Set(xi.map((e) => e.player.id));
    const teams = buildCompetitionTeams(
      squads,
      playersBySquadOf(squads, players),
      groupOfFrom(groups),
      { attack: 90, defense: 85, gk: 90 },
      "Test XI",
      "T40",
    );
    const worldCupGroups = buildFixedGroups(teams);

    for (let i = 0; i < 50; i++) {
      const result = simulateWorldCupOnce(rng, worldCupGroups, xi);
      for (const playerId of Object.keys(result.scorerGoals)) {
        expect(validIds.has(playerId)).toBe(true);
      }
    }
  });

  it("gives a much stronger team a higher chance of reaching the knockouts", () => {
    const { squads, players, groups } = makeWorld(48);
    const rng = createRng("strength-matters");
    const xi = makeXi();
    const teams = buildCompetitionTeams(
      squads,
      playersBySquadOf(squads, players),
      groupOfFrom(groups),
      { attack: 95, defense: 92, gk: 92 },
      "Dominant XI",
      "T40",
    );
    const worldCupGroups = buildFixedGroups(teams);

    let reachedR32 = 0;
    const n = 300;
    for (let i = 0; i < n; i++) {
      const result = simulateWorldCupOnce(rng, worldCupGroups, xi);
      if (result.reachedR32) reachedR32++;
    }
    expect(reachedR32 / n).toBeGreaterThan(0.6);
  });
});
