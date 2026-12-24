import { describe, expect, it } from "vitest";
import { createRng } from "./rng";
import { UCL_FINISH_ORDER, drawLeaguePhase, playTwoLegs, simulateUclOnce, type UclFinish, type UclTeam } from "./ucl";

function makeTeams(spread = 0): UclTeam[] {
  return Array.from({ length: 36 }, (_, i) => {
    const pot = (Math.floor(i / 9) + 1) as 1 | 2 | 3 | 4;
    const level = 80 - i * spread;
    return { id: `T${i}`, name: `Team ${i}`, pot, attack: level, defense: level, gk: level, isUser: false, xi: [] };
  });
}

describe("league phase draw", () => {
  it("gives every team 8 different opponents, 2 from each pot, 4 home and 4 away", () => {
    const teams = makeTeams();
    const potOf = new Map(teams.map((t) => [t.id, t.pot]));
    for (let s = 0; s < 40; s++) {
      const fixtures = drawLeaguePhase(createRng(`draw${s}`), teams);
      expect(fixtures).toHaveLength(144);
      for (const team of teams) {
        const home = fixtures.filter((f) => f.homeId === team.id);
        const away = fixtures.filter((f) => f.awayId === team.id);
        expect(home).toHaveLength(4);
        expect(away).toHaveLength(4);
        const opponents = [...home.map((f) => f.awayId), ...away.map((f) => f.homeId)];
        expect(new Set(opponents).size).toBe(8);
        expect(opponents).not.toContain(team.id);
        for (const pot of [1, 2, 3, 4]) expect(opponents.filter((o) => potOf.get(o) === pot)).toHaveLength(2);
      }
    }
  });

  it("is deterministic from the seed and varies between seeds", () => {
    const teams = makeTeams();
    const key = (seed: string) => JSON.stringify(drawLeaguePhase(createRng(seed), teams));
    expect(key("a")).toBe(key("a"));
    expect(key("a")).not.toBe(key("b"));
  });
});

describe("two-legged ties", () => {
  it("the first-named team hosts leg one, the winner is one of the two, and aggregate decides", () => {
    const [a, b] = makeTeams();
    for (let s = 0; s < 200; s++) {
      const tie = playTwoLegs(createRng(`tie${s}`), "r16", a, b);
      expect(tie.legs[0].homeId).toBe(a.id);
      expect(tie.legs[1].homeId).toBe(b.id);
      expect([a.id, b.id]).toContain(tie.winnerId);
      if (!tie.penalties) expect(tie.winnerId).toBe(tie.aggregateA > tie.aggregateB ? a.id : b.id);
      const sumA = tie.legs[0].homeGoals + tie.legs[1].awayGoals;
      const sumB = tie.legs[0].awayGoals + tie.legs[1].homeGoals;
      expect([sumA, sumB]).toEqual([tie.aggregateA, tie.aggregateB]);
    }
  });
});

describe("a whole season", () => {
  it("ends 12 / 8 / 8 / 4 / 2 / 1 / 1 teams in league, play-off, r16, qf, sf, final, champion", () => {
    const teams = makeTeams(0.5);
    for (let s = 0; s < 60; s++) {
      const run = simulateUclOnce(createRng(`run${s}`), teams);
      const counts = Object.fromEntries(UCL_FINISH_ORDER.map((f) => [f, 0])) as Record<UclFinish, number>;
      for (const t of teams) counts[run.finishOf[t.id]]++;
      expect(counts).toEqual({ league: 12, playoff: 8, r16: 8, qf: 4, sf: 2, final: 1, champion: 1 });
      expect(run.finishOf[run.championId]).toBe("champion");
      expect(run.matches).toHaveLength(144);
      expect(run.table).toHaveLength(36);
      expect(run.ties.filter((t) => t.round === "playoff")).toHaveLength(8);
      expect(run.ties.filter((t) => t.round === "r16")).toHaveLength(8);
      expect(run.ties.filter((t) => t.round === "final")).toHaveLength(1);
    }
  });

  it("only the top 8 skip the play-offs, and only 9th-24th play them", () => {
    const teams = makeTeams(0.5);
    const run = simulateUclOnce(createRng("seeding"), teams);
    const playoffTeams = new Set(run.ties.filter((t) => t.round === "playoff").flatMap((t) => [t.teamA, t.teamB]));
    run.table.forEach((row, i) => expect(playoffTeams.has(row.teamId)).toBe(i >= 8 && i < 24));
  });

  it("is deterministic from the rng, and stronger teams win the cup more often", () => {
    const teams = makeTeams(1.2);
    const a = simulateUclOnce(createRng("same"), teams);
    const b = simulateUclOnce(createRng("same"), teams);
    expect(b.championId).toBe(a.championId);
    expect(b.table).toEqual(a.table);
    let strongTop9 = 0;
    for (let s = 0; s < 300; s++) if (Number(simulateUclOnce(createRng(`str${s}`), teams).championId.slice(1)) < 9) strongTop9++;
    expect(strongTop9 / 300).toBeGreaterThan(0.55);
  });
});
