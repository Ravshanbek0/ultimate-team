import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import type { Player } from "./types";
import { auctionPool, autoFillRemaining, createAuction } from "./auction";
import { mulberry32 } from "./rng";
import type { XIEntry } from "./strength";
import { simulateDuel, type DuelMoment } from "./duel";
import { DUEL_1V1_MODEL } from "./config";

const PLAYERS = playersData as Player[];
const BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

/** Two complete XIs built the way a real auction ends (auto-fill of two empty sides) from the real 1v1 pool. */
function teams(seed: number): { xiA: XIEntry[]; xiB: XIEntry[] } {
  const pool = auctionPool(PLAYERS);
  const empty = createAuction(mulberry32(seed), pool, BY_ID, "4-3-3", 500, 0);
  const done = autoFillRemaining({ ...empty, currentLot: null, status: "complete" }, pool);
  const build = (side: "A" | "B"): XIEntry[] =>
    done.slots.flatMap((slot) => {
      const id = done.sides[side].assignments[slot.id];
      const player = id ? BY_ID.get(id) : undefined;
      return player ? [{ slot, player }] : [];
    });
  return { xiA: build("A"), xiB: build("B") };
}

const OPTIONS = { scale: DUEL_1V1_MODEL.SCALE, baseGoals: DUEL_1V1_MODEL.BASE_GOALS };
const sum = (report: ReturnType<typeof simulateDuel>) => report.verdict.factors.reduce((s, f) => s + f.value, 0);

describe("duel verdict", () => {
  it("the factors add up exactly to the goal margin, for wins and for draws", () => {
    let draws = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { xiA, xiB } = teams(seed);
      const report = simulateDuel(seed, xiA, xiB, OPTIONS);
      expect(sum(report)).toBeCloseTo(report.verdict.margin, 9);
      expect(report.verdict.margin).toBe(
        report.verdict.ref === "A" ? report.goalsA - report.goalsB : report.goalsB - report.goalsA,
      );
      if (report.winner === null) {
        draws++;
        expect(report.verdict.kind).toBe("draw");
        expect(report.verdict.margin).toBe(0);
      } else {
        expect(report.verdict.ref).toBe(report.winner);
        expect(report.verdict.margin).toBeGreaterThan(0);
      }
    }
    expect(draws).toBeGreaterThan(0);
  });

  it("still adds up with a home side, tactics, an edge and the global model", () => {
    for (let seed = 100; seed < 130; seed++) {
      const { xiA, xiB } = teams(seed);
      const report = simulateDuel(seed, xiA, xiB, { home: "A", tactics: { A: "attacking", B: "defensive" }, edge: { A: 3 } });
      expect(sum(report)).toBeCloseTo(report.verdict.margin, 9);
      expect(report.formula.scale).toBeGreaterThan(0);
    }
  });

  it("the finishing factors are the goals minus the expected goals, per team", () => {
    const { xiA, xiB } = teams(7);
    const report = simulateDuel(7, xiA, xiB, OPTIONS);
    const own = report.verdict.factors.find((f) => f.code === "finish_own")!;
    const foe = report.verdict.factors.find((f) => f.code === "finish_foe")!;
    const ref = report.verdict.ref;
    const goalsRef = ref === "A" ? report.goalsA : report.goalsB;
    const goalsFoe = ref === "A" ? report.goalsB : report.goalsA;
    expect(own.goals).toBe(goalsRef);
    expect(foe.goals).toBe(goalsFoe);
    expect(own.value).toBeCloseTo(goalsRef - report.model[ref].xg, 1);
    expect(foe.side).toBe(ref === "A" ? "B" : "A");
  });

  it("calls a win by the pre-match underdog an upset, and a win by the favourite expected", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 400 && seen.size < 3; seed++) {
      const { xiA, xiB: strongB } = teams((seed % 20) + 1);
      // Side B is made clearly weaker so that a B win is a real long shot.
      const xiB = strongB.map((e) => ({ ...e, player: { ...e.player, attack: e.player.attack - 8, defense: e.player.defense - 8, gk: e.player.gk === undefined ? undefined : e.player.gk - 8 } }));
      const report = simulateDuel(seed, xiA, xiB, OPTIONS);
      const v = report.verdict;
      if (v.kind === "upset") expect(v.favourite).not.toBe(v.winner);
      if (v.kind === "expected") expect(v.favourite).toBe(v.winner);
      if (v.kind === "even") expect(v.favourite).toBeNull();
      seen.add(v.kind);
    }
    expect(seen.has("upset")).toBe(true);
    expect(seen.has("expected")).toBe(true);
  });

  it("names the scorer and minute of a 1-goal winner's decisive goal, and always the man of the match", () => {
    let checked = 0;
    for (let seed = 1; seed <= 120 && checked < 8; seed++) {
      const { xiA, xiB } = teams(seed);
      const report = simulateDuel(seed, xiA, xiB, OPTIONS);
      const names = new Map([...xiA, ...xiB].map((e) => [e.player.id, e.player.name]));
      const motm = report.verdict.people.find((p) => p.code === "motm");
      expect(motm?.params.name).toBe(names.get(report.motmId!));
      const decisive = report.verdict.people.find((p) => p.code === "winning_goal");
      if (report.winner && Math.abs(report.goalsA - report.goalsB) === 1) {
        const goals = report.moments.filter((m): m is Extract<DuelMoment, { kind: "goal" }> => m.kind === "goal" && m.side === report.winner);
        const loserGoals = report.winner === "A" ? report.goalsB : report.goalsA;
        const g = goals[loserGoals];
        expect(decisive?.params.name).toBe(names.get(g.scorerId));
        expect(decisive?.params.minute).toBe(g.minute);
        checked++;
      } else {
        expect(decisive).toBeUndefined();
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("is deterministic and at most five people are named", () => {
    const { xiA, xiB } = teams(11);
    expect(simulateDuel(11, xiA, xiB, OPTIONS).verdict).toEqual(simulateDuel(11, xiA, xiB, OPTIONS).verdict);
    for (let seed = 1; seed <= 40; seed++) {
      const t = teams(seed);
      expect(simulateDuel(seed, t.xiA, t.xiB, OPTIONS).verdict.people.length).toBeLessThanOrEqual(5);
    }
  });

  it("the 1v1 model is calibrated and the favourite wins clearly more often than the underdog", () => {
    let favWins = 0;
    let underdogWins = 0;
    let draws = 0;
    let predictedFav = 0;
    let predictedUnder = 0;
    const n = 300;
    for (let seed = 1; seed <= n; seed++) {
      const { xiA, xiB } = teams(seed);
      const report = simulateDuel(seed, xiA, xiB, OPTIONS);
      const fav = report.forecast.winA >= report.forecast.winB ? "A" : "B";
      predictedFav += Math.max(report.forecast.winA, report.forecast.winB);
      predictedUnder += Math.min(report.forecast.winA, report.forecast.winB);
      if (report.winner === null) draws++;
      else if (report.winner === fav) favWins++;
      else underdogWins++;
    }
    // the forecast agrees with what happened (within sampling noise: 300 matches, about +-5 points)
    expect(Math.abs(favWins / n - predictedFav / n)).toBeLessThan(0.07);
    expect(Math.abs(underdogWins / n - predictedUnder / n)).toBeLessThan(0.07);
    // and the favourite is clearly ahead of the underdog (with the global model the gap was only about 8 points)
    expect(favWins).toBeGreaterThan(underdogWins * 1.3);
    expect(draws).toBeGreaterThan(0);
  });
});
