import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import type { Player, Squad } from "./types";
import { pickBestXI } from "./worldcup";
import { computeTeamStrength } from "./strength";
import { previewDuel, simulateDuel } from "./duel";
import { playExtraTime } from "./extraTime";
import { PENALTY_DIRS, replayShootout, type PenaltyEvent } from "./penalty";
import { soloKickEvents } from "./penaltySolo";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const xiOf = (squad: Squad) => pickBestXI(PLAYERS.filter((p) => squad.playerIds.includes(p.id)));
const ranked = [...SQUADS].sort(
  (a, b) => computeTeamStrength(xiOf(b)).attack + computeTeamStrength(xiOf(b)).defense - (computeTeamStrength(xiOf(a)).attack + computeTeamStrength(xiOf(a)).defense),
);
const strong = xiOf(ranked[0]);
const weak = xiOf(ranked[ranked.length - 1]);
/** A clearly weaker side that is still not so far behind that its expected goals sit on the model's floor. */
const midWeak = xiOf(ranked[24]);

describe("tactics", () => {
  it("balanced (or no tactic) leaves the duel exactly as it was", () => {
    for (let seed = 1; seed < 15; seed++) {
      const plain = simulateDuel(seed, strong, weak);
      const balanced = simulateDuel(seed, strong, weak, { tactics: { A: "balanced", B: "balanced" } });
      expect(balanced.goalsA).toBe(plain.goalsA);
      expect(balanced.goalsB).toBe(plain.goalsB);
      expect(plain.model.A.tacticAttack).toBe(0);
    }
  });

  it("an attacking tactic raises the expected goals at both ends, a defensive one lowers them", () => {
    const base = previewDuel(strong, midWeak).xg;
    const att = previewDuel(strong, midWeak, { tactics: { A: "attacking" } }).xg;
    const def = previewDuel(strong, midWeak, { tactics: { A: "defensive" } }).xg;
    expect(att.A).toBeGreaterThan(base.A);
    expect(att.B).toBeGreaterThan(base.B);
    expect(def.A).toBeLessThan(base.A);
    expect(def.B).toBeLessThan(base.B);
  });

  it("attacking helps the favourite win; defensive helps the underdog avoid defeat", () => {
    const fav = (t: "attacking" | "balanced" | "defensive") => previewDuel(strong, weak, { tactics: { A: t } }).forecast;
    expect(fav("attacking").winA).toBeGreaterThan(fav("defensive").winA);
    const dog = (t: "attacking" | "balanced" | "defensive") => previewDuel(weak, strong, { tactics: { A: t } }).forecast;
    expect(dog("defensive").winB).toBeLessThan(dog("attacking").winB);
    expect(dog("defensive").draw).toBeGreaterThan(dog("attacking").draw);
  });

  it("the player's edge raises their own expected goals and lowers the opponent's, and is recorded in the report", () => {
    const base = previewDuel(strong, midWeak).xg;
    const edged = previewDuel(strong, midWeak, { edge: { A: 3 } }).xg;
    expect(edged.A).toBeGreaterThan(base.A);
    expect(edged.B).toBeLessThan(base.B);
    const report = simulateDuel(4, strong, midWeak, { edge: { A: 3 } });
    expect(report.model.A.edge).toBe(3);
    expect(report.model.B.edge).toBe(0);
    expect(simulateDuel(4, strong, midWeak).model.A.edge).toBe(0); // no edge unless asked for (1v1)
  });

  it("the report records the tactic it was played with", () => {
    const report = simulateDuel(3, strong, weak, { tactics: { A: "attacking" } });
    expect(report.model.A.tacticAttack).toBeGreaterThan(0);
    expect(report.model.A.tacticDefense).toBeLessThan(0);
    expect(report.model.B.tacticAttack).toBe(0);
  });
});

describe("extra time", () => {
  it("is deterministic, stays in minutes 91-120 and its running score continues from the 90-minute score", () => {
    let withGoals = 0;
    for (let seed = 1; seed < 60; seed++) {
      const report = simulateDuel(seed, strong, weak);
      const a = playExtraTime(seed, report, strong, weak);
      expect(playExtraTime(seed, report, strong, weak)).toEqual(a);
      const goals = a.moments.filter((m) => m.kind === "goal");
      expect(goals).toHaveLength(a.goalsA + a.goalsB);
      let last = [report.goalsA, report.goalsB];
      for (const g of goals) {
        if (g.kind !== "goal") continue;
        expect(g.minute).toBeGreaterThanOrEqual(91);
        expect(g.minute).toBeLessThanOrEqual(120);
        expect(g.scoreA + g.scoreB).toBe(last[0] + last[1] + 1);
        last = [g.scoreA, g.scoreB];
      }
      if (goals.length > 0) withGoals++;
    }
    expect(withGoals).toBeGreaterThan(0);
  });
});

describe("shootout against the computer", () => {
  function playToEnd(seed: number, pick: (kick: number) => (typeof PENALTY_DIRS)[number]) {
    const events: PenaltyEvent[] = [{ side: "A", type: "start", at: 1000 }];
    let state = replayShootout(seed, strong, weak, events);
    for (let i = 0; i < 40 && state.status !== "finished"; i++) {
      events.push(...soloKickEvents(seed, state.current!.index, "A", pick(i), `salt${i}`, 2000 + i * 10));
      state = replayShootout(seed, strong, weak, events);
    }
    return state;
  }

  it("always ends with a winner, with every kick settled by a real pick (no timeouts)", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const state = playToEnd(seed, (k) => PENALTY_DIRS[k % 3]);
      expect(state.status).toBe("finished");
      expect(state.winner).not.toBeNull();
      expect(state.kicks.every((k) => !k.shotAuto && !k.diveAuto)).toBe(true);
      expect(state.score[state.winner!]).toBeGreaterThan(state.score[state.winner === "A" ? "B" : "A"]);
    }
  });

  it("the computer's pick is not visible in the log before the reveal, and a different player pick gives a different log", () => {
    const [commitUser, commitCpu] = soloKickEvents(7, 0, "A", "L", "s", 0);
    expect(commitUser.dir).toBeUndefined();
    expect(commitCpu.dir).toBeUndefined();
    const other = soloKickEvents(7, 0, "A", "R", "s", 0);
    expect(other[0].commit).not.toBe(commitUser.commit);
  });
});
