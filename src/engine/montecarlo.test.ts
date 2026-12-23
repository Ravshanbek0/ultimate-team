import { describe, expect, it } from "vitest";
import type { Player, Squad } from "./types";
import { FORMATIONS } from "./formations";
import type { XIEntry } from "./strength";
import { runWorldCupMonteCarlo } from "./montecarlo";
import { createRng } from "./rng";
import { computeTeamStrength } from "./strength";
import { USER_TEAM_ID, buildCompetitionTeams, buildFixedGroups, emptyRecord, simulateWorldCupOnce } from "./worldcup";
import { userMatchesOf } from "./report";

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

describe("detailed tournament report", () => {
  function setup(seed: string, runs = 120) {
    const { squads, players, groups } = makeWorld(48);
    const xi = makeXi(80, 75);
    const result = runWorldCupMonteCarlo({ seed, xi, squads, players, groups, userTeamName: "Test XI", runs });
    return { xi, result, squads, players, groups };
  }

  it("replays a run with identical outcomes whether or not it is recorded", () => {
    const { squads, players, groups } = makeWorld(48);
    const xi = makeXi(80, 75);
    const byId = new Map(players.map((p) => [p.id, p]));
    const bySquad = new Map(squads.map((sq) => [sq.id, sq.playerIds.map((id) => byId.get(id)!)]));
    const groupOf = new Map<string, string>();
    for (const g of groups) for (const id of g.teamIds) groupOf.set(id, g.id);
    const teams = buildCompetitionTeams(squads, bySquad, groupOf, computeTeamStrength(xi), "Test XI", "T40", xi);
    const fixed = buildFixedGroups(teams);

    for (let i = 0; i < 20; i++) {
      const plain = simulateWorldCupOnce(createRng(`r${i}`), fixed, xi, { detailRng: createRng(`d${i}`) });
      const record = emptyRecord();
      const recorded = simulateWorldCupOnce(createRng(`r${i}`), fixed, xi, { detailRng: createRng(`d${i}`), record });
      expect(recorded.finish).toBe(plain.finish);
      expect(recorded.championId).toBe(plain.championId);
      expect(recorded.goalsFor).toBe(plain.goalsFor);
      expect(recorded.goalsAgainst).toBe(plain.goalsAgainst);
      expect(record.championId).toBe(plain.championId);
    }
  });

  it("records a complete, internally consistent 104-match tournament", () => {
    const { result } = setup("report-consistency");
    for (const scenario of result.scenarios) {
      const { record } = scenario;
      // 72 group + 16 R32 + 8 R16 + 4 QF + 2 SF + final + third-place match
      expect(record.matches).toHaveLength(104);
      expect(record.groupTables).toHaveLength(12);
      for (const table of record.groupTables) {
        expect(table.rows).toHaveLength(4);
        for (const row of table.rows) expect(row.points).toBe(row.won * 3 + row.drawn);
      }
      expect(record.groupTables.flatMap((t) => t.rows).filter((r) => r.qualified)).toHaveLength(32);

      for (const match of record.matches) {
        const a = match.goals.filter((g) => g.teamId === match.teamA).length;
        const b = match.goals.filter((g) => g.teamId === match.teamB).length;
        expect(a).toBe(match.goalsA);
        expect(b).toBe(match.goalsB);
        expect(match.stats.onTargetA).toBeGreaterThanOrEqual(match.goalsA);
        expect(match.stats.shotsA).toBeGreaterThanOrEqual(match.stats.onTargetA);
        expect(match.stats.possessionA + match.stats.possessionB).toBe(100);
        if (match.round !== "group") expect(match.winnerId).not.toBeNull();
        if (match.wentToPenalties) {
          expect(match.shootout).not.toBeNull();
          const s = match.shootout!;
          expect(match.winnerId).toBe(s.a > s.b ? match.teamA : match.teamB);
        }
        for (const goal of match.goals) {
          expect(goal.minute).toBeGreaterThanOrEqual(1);
          expect(goal.minute).toBeLessThanOrEqual(goal.period === "extra" ? 120 : 90);
        }
      }
      const final = record.matches.find((m) => m.round === "final")!;
      expect(final.winnerId).toBe(record.championId);
    }
  });

  it("makes the scenario's finish agree with where the user's team actually went out", () => {
    const { result } = setup("report-finish");
    for (const scenario of result.scenarios) {
      const mine = userMatchesOf(scenario.record);
      const rounds = new Set(mine.map((m) => m.round));
      const lastKnockout = mine.filter((m) => m.round !== "group" && m.round !== "thirdPlace").pop();
      if (scenario.finish === "group") expect(lastKnockout).toBeUndefined();
      if (scenario.finish === "champion") expect(scenario.record.championId).toBe(USER_TEAM_ID);
      if (scenario.finish === "final") expect(rounds.has("final")).toBe(true);
      if (scenario.finish === "sf") expect(rounds.has("thirdPlace")).toBe(true);
    }
  });

  it("produces probability distributions that add up", () => {
    const { result } = setup("report-probabilities", 200);
    const finishTotal = Object.values(result.finishProbabilities).reduce((a, b) => a + b, 0);
    expect(finishTotal).toBeCloseTo(1, 6);
    expect(result.titleOdds.reduce((a, o) => a + o.probability, 0)).toBeCloseTo(1, 6);
    expect(result.finishProbabilities[result.expectedFinish]).toBeGreaterThan(0);
    expect(result.groupForecast).toHaveLength(4);
    for (const row of result.groupForecast) {
      expect(row.positionProbabilities.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      expect(row.advanceProbability).toBeGreaterThanOrEqual(0);
      expect(row.advanceProbability).toBeLessThanOrEqual(1);
    }
    expect(result.avgWins + result.avgDraws + result.avgLosses).toBeGreaterThanOrEqual(3 - 1e-9);
    expect(result.teams).toHaveLength(48);
    expect(result.teams.find((t) => t.isUser)?.rank).toBeGreaterThanOrEqual(1);
    expect(new Set(result.teams.map((t) => t.rank)).size).toBe(48);
  });

  it("derives player ratings in range, with goals matching the recorded goal events", () => {
    const { result } = setup("report-players");
    for (const scenario of result.scenarios) {
      const { playerReport, record } = scenario;
      const mine = userMatchesOf(record);
      expect(playerReport.matches).toHaveLength(mine.length);
      const userGoals = mine.flatMap((m) => m.goals).filter((g) => g.teamId === USER_TEAM_ID).length;
      expect(playerReport.players.reduce((n, p) => n + p.goals, 0)).toBe(userGoals);
      for (const stat of playerReport.players) {
        expect(stat.appearances).toBe(mine.length);
        expect(stat.avgRating).toBeGreaterThanOrEqual(4.5);
        expect(stat.avgRating).toBeLessThanOrEqual(10);
      }
      for (const m of playerReport.matches) {
        const match = mine[m.matchIndex];
        const lost = match.winnerId !== null && match.winnerId !== USER_TEAM_ID;
        if (lost) expect(m.motmId).toBeNull();
      }
      // Golden boot is sorted by goals.
      const goals = scenario.goldenBoot.map((e) => e.goals);
      expect([...goals].sort((x, y) => y - x)).toEqual(goals);
    }
  });

  it("plays the real FIFA bracket: official match numbers and group-position pairings", () => {
    const { result } = setup("report-bracket");
    for (const scenario of result.scenarios) {
      const { record } = scenario;
      const numbers = record.matches.filter((m) => m.matchNumber !== null).map((m) => m.matchNumber);
      expect(numbers).toEqual(Array.from({ length: 32 }, (_, i) => 73 + i));
      expect(record.matches.filter((m) => m.round === "group").every((m) => m.matchNumber === null)).toBe(true);

      const position = (teamId: string) => {
        for (const table of record.groupTables) {
          const index = table.rows.findIndex((r) => r.teamId === teamId);
          if (index >= 0) return { group: table.groupId, position: index + 1 };
        }
        throw new Error("team not in any group");
      };
      const match = (n: number) => record.matches.find((m) => m.matchNumber === n)!;

      // Match 73: runner-up of A vs runner-up of B. Match 74: winner of E vs a best third.
      expect([position(match(73).teamA), position(match(73).teamB)]).toEqual([
        { group: "A", position: 2 },
        { group: "B", position: 2 },
      ]);
      expect(position(match(74).teamA)).toEqual({ group: "E", position: 1 });
      const third = position(match(74).teamB);
      expect(third.position).toBe(3);
      expect("ABCDF".includes(third.group)).toBe(true);

      // Later rounds are wired by winners: the final is between the winners of the two semi-finals.
      expect([match(104).teamA, match(104).teamB]).toEqual([match(101).winnerId, match(102).winnerId]);
      expect(match(89).teamA).toBe(match(74).winnerId);
      expect(match(89).teamB).toBe(match(77).winnerId);
      expect([match(103).teamA, match(103).teamB].sort()).toEqual(
        [match(101), match(102)].map((m) => (m.winnerId === m.teamA ? m.teamB : m.teamA)).sort(),
      );
    }
  });

  it("is deterministic end to end, scenarios included", () => {
    const a = setup("report-deterministic").result;
    const b = setup("report-deterministic").result;
    expect(a.scenarios.map((s) => s.finish)).toEqual(b.scenarios.map((s) => s.finish));
    expect(a.scenarios[0].record.matches[5]).toEqual(b.scenarios[0].record.matches[5]);
    expect(a.titleOdds).toEqual(b.titleOdds);
  });
});
