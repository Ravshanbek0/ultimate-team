import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import { NO_INPUT, botInput, createArcade, stepArcade, summarizeArcade, type ArcadeGame } from "./arcade";
import { ARCADE } from "./config";
import { simulateDuel } from "./duel";
import { PITCH_H, PITCH_W } from "./pitchLayout";
import { computeTeamStrength, type XIEntry } from "./strength";
import type { Player, Squad } from "./types";
import { pickBestXI } from "./worldcup";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const xiOf = (i: number): XIEntry[] => pickBestXI(PLAYERS.filter((p) => SQUADS[i].playerIds.includes(p.id)));

const ranked = SQUADS.map((_, i) => {
  const s = computeTeamStrength(xiOf(i));
  return { i, power: (s.attack + s.defense) / 2 };
}).sort((a, b) => b.power - a.power);

function playOut(g: ArcadeGame, input: (g: ArcadeGame) => typeof NO_INPUT = () => NO_INPUT): number {
  let steps = 0;
  while (g.phase !== "ended" && steps < 40000) {
    stepArcade(g, input(g));
    steps += 1;
  }
  return steps;
}

describe("arcade match", () => {
  it("ends after the compressed match length and puts everyone on the pitch", () => {
    const g = createArcade({ seed: "t1", xiA: xiOf(0), xiB: xiOf(1), autopilot: true });
    expect(g.bodies).toHaveLength(22);
    const steps = playOut(g);
    expect(g.phase).toBe("ended");
    // match time plus the breaks (kick-off pauses, goal pauses, half time)
    expect(steps * ARCADE.STEP).toBeGreaterThan(ARCADE.MATCH_SECONDS);
    expect(steps * ARCADE.STEP).toBeLessThan(ARCADE.MATCH_SECONDS + 60);
  });

  it("is deterministic from the seed and the inputs", () => {
    const run = () => {
      const g = createArcade({ seed: "same", xiA: xiOf(3), xiB: xiOf(9) });
      for (let i = 0; i < 4000; i++) stepArcade(g, botInput(g));
      return { score: g.score, ball: [g.ball.x, g.ball.y], p: g.bodies.map((b) => [b.x, b.y]), goals: g.goals };
    };
    expect(run()).toEqual(run());
  });

  it("keeps every player and the ball finite, and the players on the pitch", () => {
    const g = createArcade({ seed: "bounds", xiA: xiOf(5), xiB: xiOf(6) });
    for (let i = 0; i < 6000 && g.phase !== "ended"; i++) {
      stepArcade(g, botInput(g));
      for (const b of g.bodies) {
        expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x).toBeLessThanOrEqual(PITCH_W);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.y).toBeLessThanOrEqual(PITCH_H);
      }
      expect(Number.isFinite(g.ball.x) && Number.isFinite(g.ball.y)).toBe(true);
    }
  });

  it("moves the controlled player with the joystick and nobody else is held back", () => {
    const g = createArcade({ seed: "move", xiA: xiOf(0), xiB: xiOf(1) });
    while (g.phase !== "play") stepArcade(g);
    const me = g.bodies[g.controlled];
    const x0 = me.x;
    for (let i = 0; i < 20; i++) stepArcade(g, { ...NO_INPUT, dx: 1, dy: 0 });
    expect(g.bodies[g.controlled].index).toBe(me.index);
    expect(g.bodies[g.controlled].x).toBeGreaterThan(x0 + 3);
  });

  it("a shot from close range is a shot on the right goal; a pass goes to a team-mate", () => {
    const g = createArcade({ seed: "shoot", xiA: xiOf(0), xiB: xiOf(1) });
    while (g.phase !== "play") stepArcade(g);
    g.restartHold = 0;
    const me = g.bodies[g.controlled];
    // put the controlled player with the ball in front of the opponent's goal
    me.x = 84;
    me.y = 32;
    g.ball.owner = me.index;
    stepArcade(g, { ...NO_INPUT, shoot: true });
    expect(g.shots.A).toBe(1);
    expect(g.ball.owner).toBeNull();
    expect(g.ball.vx).toBeGreaterThan(20);

    const h = createArcade({ seed: "pass", xiA: xiOf(0), xiB: xiOf(1) });
    while (h.phase !== "play") stepArcade(h);
    h.restartHold = 0;
    const holder = h.bodies[h.controlled];
    h.ball.owner = holder.index;
    stepArcade(h, { ...NO_INPUT, pass: true, dx: 1 });
    expect(h.ball.owner).toBeNull();
    expect(h.ball.flight?.kind).toBe("pass");
    expect(h.bodies[h.ball.flight!.target].side).toBe("A");
    expect(h.ball.flight!.target).not.toBe(holder.index);
  });

  it("books goals consistently: score = goals list, scorers belong to the scoring side", () => {
    for (let n = 0; n < 4; n++) {
      const xiA = xiOf(n);
      const xiB = xiOf(n + 20);
      const g = createArcade({ seed: `goals${n}`, xiA, xiB, autopilot: true });
      playOut(g);
      expect(g.goals.length).toBe(g.score.A + g.score.B);
      const idsA = new Set(xiA.map((e) => e.player.id));
      const idsB = new Set(xiB.map((e) => e.player.id));
      for (const goal of g.goals) {
        expect((goal.side === "A" ? idsA : idsB).has(goal.scorerId)).toBe(true);
        if (goal.assistId) expect((goal.side === "A" ? idsA : idsB).has(goal.assistId)).toBe(true);
        expect(goal.assistId).not.toBe(goal.scorerId);
        expect(goal.minute).toBeGreaterThanOrEqual(1);
        expect(goal.minute).toBeLessThanOrEqual(90);
      }
      const s = summarizeArcade(g);
      expect(s.goals.A.length).toBe(g.score.A);
      expect(s.goals.B.length).toBe(g.score.B);
    }
  });

  it("plays a football-like match between equal teams (2-5 goals a game, shots on both sides)", () => {
    let goals = 0;
    let shots = 0;
    const n = 12;
    for (let i = 0; i < n; i++) {
      const xi = xiOf(ranked[10 + i].i);
      const g = createArcade({ seed: `eq${i}`, xiA: xi, xiB: xi, autopilot: true });
      playOut(g);
      goals += g.score.A + g.score.B;
      shots += g.shots.A + g.shots.B;
    }
    expect(goals / n).toBeGreaterThan(2);
    expect(goals / n).toBeLessThan(5);
    expect(shots / n).toBeGreaterThan(14);
  });

  it("is fair: neither side has an edge between identical teams", () => {
    let a = 0;
    let b = 0;
    for (let i = 0; i < 24; i++) {
      const xi = xiOf(ranked[8 + (i % 20)].i);
      const g = createArcade({ seed: `fair${i}`, xiA: xi, xiB: xi, autopilot: true });
      playOut(g);
      a += g.score.A;
      b += g.score.B;
    }
    expect(Math.abs(a - b) / (a + b)).toBeLessThan(0.2);
  });

  it("a much stronger team wins clearly more often than it loses", () => {
    let wins = 0;
    let losses = 0;
    for (let i = 0; i < 20; i++) {
      const g = createArcade({
        seed: `str${i}`,
        xiA: xiOf(ranked[i % 3].i),
        xiB: xiOf(ranked[40 + (i % 8)].i),
        autopilot: true,
      });
      playOut(g);
      if (g.score.A > g.score.B) wins += 1;
      else if (g.score.A < g.score.B) losses += 1;
    }
    expect(wins).toBeGreaterThan(losses * 3);
  });

  it("has a half-time break and the second half is kicked off by the other team", () => {
    const g = createArcade({ seed: "half", xiA: xiOf(0), xiB: xiOf(2), autopilot: true });
    let sawHalftime = false;
    let steps = 0;
    while (g.phase !== "ended" && steps++ < 40000) {
      stepArcade(g);
      if (g.phase === "halftime") sawHalftime = true;
    }
    expect(sawHalftime).toBe(true);
    expect(g.half).toBe(2);
  });
});

describe("assist for an idle user", () => {
  it("an idle user is not left a man down: the computer plays his player, so an equal team is not hammered", () => {
    let diff = 0;
    const n = 8;
    for (let i = 0; i < n; i++) {
      const xi = xiOf(ranked[8 + i].i);
      const g = createArcade({ seed: `idle${i}`, xiA: xi, xiB: xi });
      playOut(g);
      diff += g.score.A - g.score.B;
    }
    expect(diff / n).toBeGreaterThan(-1);
  });

  it("any input hands the player back to the user at once", () => {
    const g = createArcade({ seed: "handback", xiA: xiOf(0), xiB: xiOf(1) });
    while (g.phase !== "play") stepArcade(g);
    for (let i = 0; i < 60; i++) stepArcade(g, NO_INPUT);
    expect(g.assisted).toBe(true);
    stepArcade(g, { ...NO_INPUT, dx: 1 });
    expect(g.assisted).toBe(false);
  });
});

describe("a hand-played match in the duel report", () => {
  it("uses the played goals, scorers, assists and shot counts, and keeps the real scorer (no penalty swap)", () => {
    const xiA = xiOf(0);
    const xiB = xiOf(1);
    const striker = xiA.find((e) => e.slot.position === "ST")!.player;
    const winger = xiA.find((e) => e.slot.position === "RW" || e.slot.position === "LW")!.player;
    const theirs = xiB.find((e) => e.slot.position === "CM")!.player;
    const goals = [
      { side: "A" as const, minute: 12, scorerId: striker.id, assistId: winger.id },
      { side: "B" as const, minute: 40, scorerId: theirs.id, assistId: null },
      { side: "A" as const, minute: 80, scorerId: striker.id, assistId: null },
    ];
    for (let seed = 1; seed <= 30; seed++) {
      const r = simulateDuel(seed, xiA, xiB, { played: { goals, stats: { possessionA: 61, shotsA: 14, shotsB: 5, onTargetA: 6, onTargetB: 2 } } });
      expect([r.goalsA, r.goalsB]).toEqual([2, 1]);
      expect(r.winner).toBe("A");
      const scored = r.moments.filter((m) => m.kind === "goal");
      expect(scored.map((m) => (m.kind === "goal" ? [m.minute, m.side, m.scorerId, m.assistId, !!m.penalty] : null))).toEqual([
        [12, "A", striker.id, winger.id, false],
        [40, "B", theirs.id, null, false],
        [80, "A", striker.id, null, false],
      ]);
      expect(r.stats.possessionA).toBe(61);
      expect(r.stats.shotsA).toBe(14);
      expect(r.stats.onTargetB).toBe(2);
    }
  });

  it("keeps shot counts consistent with the goals (at least one shot on target per goal)", () => {
    const xiA = xiOf(0);
    const xiB = xiOf(1);
    const id = xiA[10].player.id;
    const goals = [0, 1, 2].map((i) => ({ side: "A" as const, minute: 10 + i, scorerId: id, assistId: null }));
    const r = simulateDuel(5, xiA, xiB, { played: { goals, stats: { possessionA: 50, shotsA: 1, shotsB: 0, onTargetA: 0, onTargetB: 0 } } });
    expect(r.stats.onTargetA).toBeGreaterThanOrEqual(3);
    expect(r.stats.shotsA).toBeGreaterThanOrEqual(r.stats.onTargetA);
  });

  it("without `played` nothing changes (same score as before for the same seed)", () => {
    const a = simulateDuel(7, xiOf(0), xiOf(1), {});
    const b = simulateDuel(7, xiOf(0), xiOf(1), { played: undefined });
    expect(b.goalsA).toBe(a.goalsA);
    expect(b.moments).toEqual(a.moments);
  });
});
