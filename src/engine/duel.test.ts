import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import type { Player } from "./types";
import { FORMATIONS } from "./formations";
import { auctionPool, autoFillRemaining, createAuction } from "./auction";
import { mulberry32 } from "./rng";
import { simulateMatch } from "./match";
import { computeTeamStrength, type XIEntry } from "./strength";
import { simulateDuel, type DuelMoment } from "./duel";
import { applyChemistry, computeChemistry } from "./chemistry";
import { computeLanes } from "./lanes";

/** The same strengths with the individual-duel adjustment added to attack. */
const withLanes = <T extends { attack: number }>(strength: T, adjustment: number): T => ({ ...strength, attack: strength.attack + adjustment });

const PLAYERS = playersData as Player[];
const BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

/** Two complete, different XIs built the way a real auction ends (auto-fill of two empty sides). */
function teams(seed: number): { xiA: XIEntry[]; xiB: XIEntry[] } {
  const pool = auctionPool(PLAYERS);
  const empty = createAuction(mulberry32(seed), pool, BY_ID, "4-3-3", 250, 0);
  const done = autoFillRemaining({ ...empty, currentLot: null, status: "complete" }, pool);
  const build = (side: "A" | "B"): XIEntry[] =>
    done.slots.flatMap((slot) => {
      const id = done.sides[side].assignments[slot.id];
      const player = id ? BY_ID.get(id) : undefined;
      return player ? [{ slot, player }] : [];
    });
  return { xiA: build("A"), xiB: build("B") };
}

type GoalMoment = Extract<DuelMoment, { kind: "goal" }>;
const goalsOf = (moments: DuelMoment[]): GoalMoment[] => moments.filter((m): m is GoalMoment => m.kind === "goal");

describe("simulateDuel", () => {
  it("draws the score from the chemistry-adjusted strengths with the plain match draw (rng seed + 1, A then B)", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { xiA, xiB } = teams(seed);
      const adjA = withLanes(applyChemistry(computeTeamStrength(xiA), computeChemistry(xiA)), computeLanes(xiA, xiB).adjustment);
      const adjB = withLanes(applyChemistry(computeTeamStrength(xiB), computeChemistry(xiB)), computeLanes(xiB, xiA).adjustment);
      const plain = simulateMatch(mulberry32(seed + 1), adjA, adjB, false, false);
      const report = simulateDuel(seed, xiA, xiB);
      // a red card changes the expected goals, so the plain draw only applies to matches without one
      if (report.moments.some((m) => m.kind === "red")) continue;
      expect([report.goalsA, report.goalsB]).toEqual([plain.goalsA, plain.goalsB]);
    }
  });

  it("is deterministic: the same seed and teams give the identical report", () => {
    const { xiA, xiB } = teams(7);
    expect(simulateDuel(7, xiA, xiB)).toEqual(simulateDuel(7, xiA, xiB));
  });

  it("lists exactly one goal moment per goal, each with a scorer from the right team and a running score", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { xiA, xiB } = teams(seed);
      const report = simulateDuel(seed, xiA, xiB);
      const goals = goalsOf(report.moments);
      expect(goals.filter((g) => g.side === "A")).toHaveLength(report.goalsA);
      expect(goals.filter((g) => g.side === "B")).toHaveLength(report.goalsB);
      const idsA = new Set(xiA.map((e) => e.player.id));
      const idsB = new Set(xiB.map((e) => e.player.id));
      for (const g of goals) {
        expect((g.side === "A" ? idsA : idsB).has(g.scorerId)).toBe(true);
        if (g.assistId) {
          expect((g.side === "A" ? idsA : idsB).has(g.assistId)).toBe(true);
          expect(g.assistId).not.toBe(g.scorerId);
        }
        expect(g.minute).toBeGreaterThanOrEqual(1);
        expect(g.minute).toBeLessThanOrEqual(90);
      }
      const last = goals[goals.length - 1];
      if (last) expect([last.scoreA, last.scoreB]).toEqual([report.goalsA, report.goalsB]);
      const minutes = report.moments.map((m) => m.minute);
      expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
    }
  });

  it("gives every player a 0-10 rating, rates scorers up, and names one man of the match", () => {
    const { xiA, xiB } = teams(11);
    const report = simulateDuel(11, xiA, xiB);
    expect(report.players).toHaveLength(22);
    for (const row of report.players) {
      expect(row.rating).toBeGreaterThanOrEqual(4.5);
      expect(row.rating).toBeLessThanOrEqual(10);
      const scored = goalsOf(report.moments).filter((g) => g.scorerId === row.playerId).length;
      expect(row.goals).toBe(scored);
    }
    expect(report.players.filter((p) => p.isMotm)).toHaveLength(1);
    const motm = report.players.find((p) => p.isMotm)!;
    expect(motm.rating).toBe(Math.max(...report.players.map((p) => p.rating)));
    expect(report.motmId).toBe(motm.playerId);
  });

  it("agrees with the score: a winner is named only for a non-level score, and reasons point at that winner", () => {
    let wins = 0;
    let draws = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const { xiA, xiB } = teams(seed);
      const report = simulateDuel(seed, xiA, xiB);
      if (report.goalsA === report.goalsB) {
        draws += 1;
        expect(report.winner).toBeNull();
        expect(report.reasons.some((r) => r.code === "goalless" || r.code === "draw_even")).toBe(true);
      } else {
        wins += 1;
        expect(report.winner).toBe(report.goalsA > report.goalsB ? "A" : "B");
        expect(report.reasons.length).toBeGreaterThan(0);
        for (const r of report.reasons) expect(r.side).toBe(report.winner);
      }
      expect(report.reasons.length).toBeLessThanOrEqual(6);
    }
    expect(wins).toBeGreaterThan(0);
    expect(draws).toBeGreaterThan(0);
  });

  it("only blames a clean sheet on the goalkeeper when the loser really scored nothing", () => {
    for (let seed = 1; seed <= 120; seed++) {
      const { xiA, xiB } = teams(seed);
      const report = simulateDuel(seed, xiA, xiB);
      if (report.reasons.some((r) => r.code === "clean_sheet")) {
        const loserGoals = report.winner === "A" ? report.goalsB : report.goalsA;
        expect(loserGoals).toBe(0);
      }
    }
  });

  it("builds a profile per team with at least one strength and one weakness entry and line averages", () => {
    const { xiA, xiB } = teams(3);
    const report = simulateDuel(3, xiA, xiB);
    for (const side of ["A", "B"] as const) {
      const profile = report.profiles[side];
      expect(profile.strengths.length).toBeGreaterThan(0);
      expect(profile.weaknesses.length).toBeGreaterThan(0);
      for (const line of ["GK", "DEF", "MID", "FWD"] as const) expect(profile.lineAvg[line]).toBeGreaterThan(40);
    }
  });

  it("flags a clearly better line as a strength for one team and a weakness for the other", () => {
    const { xiA, xiB } = teams(5);
    const weakened = xiB.map((e) => (e.slot.position === "GK" ? { ...e, player: { ...e.player, rating: 60, gk: 60, defense: 60 } } : e));
    const report = simulateDuel(5, xiA, weakened);
    expect(report.profiles.B.weaknesses.some((w) => w.code === "line_weak" && w.params.line === "GK")).toBe(true);
    expect(report.profiles.A.strengths.some((s) => s.code === "line_strong" && s.params.line === "GK")).toBe(true);
  });

  it("notes an out-of-position player and names the slot", () => {
    const { xiA, xiB } = teams(9);
    const striker = xiA.find((e) => e.slot.position === "ST")!;
    const moved = xiA.map((e) => (e === striker ? { slot: { ...e.slot, position: "CB" as const }, player: e.player } : e));
    const report = simulateDuel(9, moved, xiB);
    const finding = report.profiles.A.weaknesses.find((w) => w.code === "out_of_position");
    expect(finding?.params.name).toBe(striker.player.name);
    expect(finding?.params.position).toBe("CB");
  });

  it("shows its working: forecast odds sum to one, the exact score has a real probability, numbers add up", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { xiA, xiB } = teams(seed);
      const r = simulateDuel(seed, xiA, xiB);
      expect(r.forecast.winA + r.forecast.draw + r.forecast.winB).toBeCloseTo(1, 6);
      expect(r.forecast.scoreProb).toBeGreaterThan(0);
      expect(r.forecast.scoreProb).toBeLessThan(1);
      for (const side of ["A", "B"] as const) {
        const m = r.model[side];
        expect(m.finalAttack).toBeCloseTo(m.attack + m.chemAttack + m.laneAttack, 0);
        expect(m.finalDefense).toBeCloseTo(m.defense + m.chemDefense, 0);
        expect(m.xg).toBeGreaterThan(0);
      }
      expect(r.model.A.xg).toBeCloseTo(r.stats.xgA, 2);
    }
  });

  it("names the pre-match favourite as the reason when the favourite wins, and calls a long shot an upset", () => {
    let sawFav = false;
    let sawUpset = false;
    for (let seed = 1; seed <= 600; seed++) {
      const { xiA, xiB } = teams((seed % 12) + 1);
      // Side B is made clearly weaker, so A is the favourite and a B win is a long shot.
      const weakB = xiB.map((e) => ({ ...e, player: { ...e.player, attack: e.player.attack - 9, defense: e.player.defense - 9, gk: e.player.gk === undefined ? undefined : e.player.gk - 9 } }));
      const r = simulateDuel(seed, xiA, weakB);
      if (!r.winner) continue;
      const p = r.winner === "A" ? r.forecast.winA : r.forecast.winB;
      const codes = r.reasons.map((x) => x.code);
      if (p >= 0.5) {
        sawFav = true;
        expect(codes).toContain("forecast_fav");
        expect(codes).not.toContain("upset");
      } else if (p < 0.33) {
        sawUpset = true;
        expect(codes).toContain("upset");
      }
    }
    expect(sawFav).toBe(true);
    expect(sawUpset).toBe(true);
  });

  it("works for every formation without throwing", () => {
    const pool = auctionPool(PLAYERS);
    for (const name of Object.keys(FORMATIONS) as (keyof typeof FORMATIONS)[]) {
      const empty = createAuction(mulberry32(2), pool, BY_ID, name, 250, 0);
      const done = autoFillRemaining({ ...empty, currentLot: null, status: "complete" }, pool);
      const xi = (side: "A" | "B"): XIEntry[] =>
        done.slots.flatMap((slot) => {
          const p = BY_ID.get(done.sides[side].assignments[slot.id] ?? "");
          return p ? [{ slot, player: p }] : [];
        });
      expect(() => simulateDuel(2, xi("A"), xi("B"))).not.toThrow();
    }
  });
});

describe("man of the match", () => {
  it("is usually someone who scored or assisted, and attackers get it more often than goalkeepers", async () => {
    const squadsData = (await import("../data/squads.json")).default as { playerIds: string[] }[];
    const { pickBestXI } = await import("./worldcup");
    const { POSITION_LINES } = await import("./config");
    const xis = squadsData.map((s) => pickBestXI(PLAYERS.filter((p) => s.playerIds.includes(p.id))));
    let games = 0;
    let withGoals = 0;
    let motmInvolved = 0;
    const lines: Record<string, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    for (let i = 0; i < 600; i++) {
      const a = xis[i % 48];
      const b = xis[(i * 7 + 3) % 48];
      if (a === b) continue;
      const r = simulateDuel(i + 1, a, b);
      const row = r.players.find((p) => p.isMotm)!;
      games++;
      lines[POSITION_LINES[row.position]]++;
      if (r.goalsA + r.goalsB > 0) {
        withGoals++;
        if (row.goals + row.assists > 0) motmInvolved++;
      }
    }
    expect(motmInvolved / withGoals).toBeGreaterThan(0.9);
    expect(lines.FWD).toBeGreaterThan(lines.DEF);
    expect(lines.FWD).toBeGreaterThan(lines.GK);
    expect(lines.GK / games).toBeLessThan(0.2);
  });
});

describe("simulateDuel home advantage", () => {
  it("the home side gets the usual home advantage in its expected goals and in the score draw; neutral ground is unchanged", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { xiA, xiB } = teams(seed);
      const neutral = simulateDuel(seed, xiA, xiB);
      const homeA = simulateDuel(seed, xiA, xiB, { home: "A" });
      const homeB = simulateDuel(seed, xiA, xiB, { home: "B" });
      expect(homeA.model.A.xg).toBeGreaterThanOrEqual(neutral.model.A.xg);
      expect(homeA.model.B.xg).toBeCloseTo(neutral.model.B.xg, 10);
      expect(homeB.model.B.xg).toBeGreaterThanOrEqual(neutral.model.B.xg);
      expect(homeB.model.A.xg).toBeCloseTo(neutral.model.A.xg, 10);
      const adjA = withLanes(applyChemistry(computeTeamStrength(xiA), computeChemistry(xiA)), computeLanes(xiA, xiB).adjustment);
      const adjB = withLanes(applyChemistry(computeTeamStrength(xiB), computeChemistry(xiB)), computeLanes(xiB, xiA).adjustment);
      const plain = simulateMatch(mulberry32(seed + 1), adjA, adjB, true, false);
      if (homeA.moments.some((m) => m.kind === "red")) continue;
      expect([homeA.goalsA, homeA.goalsB]).toEqual([plain.goalsA, plain.goalsB]);
    }
  });
});
