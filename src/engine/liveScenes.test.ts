import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import type { Player, Squad } from "./types";
import { pickBestXI } from "./worldcup";
import { FORMATIONS, type FormationName } from "./formations";
import type { XIEntry } from "./strength";
import { simulateDuel, type DuelMoment } from "./duel";
import { GOAL_Y_MAX, GOAL_Y_MIN, PITCH_H, PITCH_W, layoutMatch, layoutXI } from "./pitchLayout";
import {
  ballAtCarrier,
  buildScene,
  carrierSpot,
  displayPosition,
  kickoffPlay,
  nextOpenPlay,
  playAfter,
  sceneDuration,
  type OpenPlay,
  type SceneContext,
} from "./liveScenes";
import { createRng } from "./rng";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const xiOf = (i: number): XIEntry[] => pickBestXI(PLAYERS.filter((p) => SQUADS[i].playerIds.includes(p.id)));

/** A synthetic XI in the given formation, built from squad players (positions do not need to match). */
function xiIn(formation: FormationName, squadIndex: number): XIEntry[] {
  const pool = PLAYERS.filter((p) => SQUADS[squadIndex].playerIds.includes(p.id));
  return FORMATIONS[formation].map((slot, i) => ({ slot, player: pool[i % pool.length] }));
}

function context(mySide: "A" | "B", a: XIEntry[], b: XIEntry[]): SceneContext {
  const home = layoutMatch({ A: a, B: b }, mySide);
  const teamOf: Record<string, "A" | "B"> = {};
  for (const e of a) teamOf[e.player.id] = "A";
  for (const e of b) teamOf[e.player.id] = "B";
  const keeper = (xi: XIEntry[]) => xi.find((e) => e.slot.position === "GK")?.player.id ?? null;
  return { home, teamOf, keeperOf: { A: keeper(a), B: keeper(b) }, mySide };
}

describe("pitch layout", () => {
  it("puts every player of every formation on the pitch, goalkeeper deepest, with no two players on one spot", () => {
    for (const formation of Object.keys(FORMATIONS) as FormationName[]) {
      const xi = xiIn(formation, 0);
      const layout = layoutXI(xi);
      const points = Object.values(layout);
      expect(new Set(xi.map((e) => e.player.id)).size).toBe(Object.keys(layout).length);
      for (const p of points) {
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(PITCH_W / 2 + 25);
        expect(p.y).toBeGreaterThan(0);
        expect(p.y).toBeLessThan(PITCH_H);
      }
      const keeper = xi.find((e) => e.slot.position === "GK")!;
      expect(Math.min(...points.map((p) => p.x))).toBe(layout[keeper.player.id].x);
      const keys = points.map((p) => `${p.x}/${p.y}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("keeps full-backs wide and the left back on the left of the right back", () => {
    const xi = xiIn("4-3-3", 1);
    const layout = layoutXI(xi);
    const id = (slot: string) => xi.find((e) => e.slot.id === slot)!.player.id;
    expect(layout[id("LB")].y).toBeLessThan(layout[id("CB1")].y);
    expect(layout[id("RB")].y).toBeGreaterThan(layout[id("CB2")].y);
    expect(layout[id("ST")].x).toBeGreaterThan(layout[id("CM1")].x);
  });

  it("puts the winger line of a 4-2-3-1 level with the attacking midfielder, behind the striker", () => {
    const xi = xiIn("4-2-3-1", 2);
    const layout = layoutXI(xi);
    const id = (slot: string) => xi.find((e) => e.slot.id === slot)!.player.id;
    expect(layout[id("LW")].x).toBe(layout[id("CAM")].x);
    expect(layout[id("ST")].x).toBeGreaterThan(layout[id("CAM")].x);
  });

  it("mirrors the opponent so the two teams attack opposite goals", () => {
    const a = xiOf(0);
    const b = xiOf(1);
    const both = layoutMatch({ A: a, B: b }, "A");
    const keeperA = a.find((e) => e.slot.position === "GK")!.player.id;
    const keeperB = b.find((e) => e.slot.position === "GK")!.player.id;
    expect(both[keeperA].x).toBeLessThan(10);
    expect(both[keeperB].x).toBeGreaterThan(90);
    const flipped = layoutMatch({ A: a, B: b }, "B");
    expect(flipped[keeperA].x).toBeGreaterThan(90);
  });
});

describe("duel live events", () => {
  it("never changes the score, and each moment refers to real players of the right team", () => {
    const a = xiOf(0);
    const b = xiOf(1);
    let sawKinds = new Set<string>();
    for (let seed = 1; seed <= 80; seed++) {
      const report = simulateDuel(seed, a, b);
      const ids = { A: new Set(a.map((e) => e.player.id)), B: new Set(b.map((e) => e.player.id)) };
      for (const m of report.moments) {
        sawKinds.add(m.kind);
        if (m.kind === "goal") expect(ids[m.side].has(m.scorerId)).toBe(true);
        if (m.kind === "corner") expect(ids[m.side].has(m.takerId)).toBe(true);
        if (m.kind === "foul") {
          expect(ids[m.side].has(m.playerId)).toBe(true);
          expect(ids[m.side === "A" ? "B" : "A"].has(m.victimId)).toBe(true);
        }
        if (m.kind === "penalty") {
          expect(ids[m.side].has(m.takerId)).toBe(true);
          expect(ids[m.side === "A" ? "B" : "A"].has(m.keeperId)).toBe(true);
        }
        if (m.kind === "goal" && m.penalty) expect(m.assistId).toBeNull();
      }
      const goalMoments = report.moments.filter((m) => m.kind === "goal");
      expect(goalMoments).toHaveLength(report.goalsA + report.goalsB);
      expect(report.extras.cornersA).toBeGreaterThanOrEqual(0);
      expect(report.extras.foulsA).toBeGreaterThanOrEqual(8);
    }
    expect([...sawKinds].sort()).toEqual(["corner", "foul", "goal", "penalty", "red", "save", "yellow"]);
  });
});

describe("live scenes", () => {
  const a = xiOf(0);
  const b = xiOf(1);
  const ctx = context("A", a, b);
  const nonGk = (xi: XIEntry[]) => xi.filter((e) => e.slot.position !== "GK").map((e) => e.player.id);

  const goal = (side: "A" | "B", minute: number, penalty = false): DuelMoment => ({
    kind: "goal",
    minute,
    side,
    scorerId: nonGk(side === "A" ? a : b)[8],
    assistId: penalty ? null : nonGk(side === "A" ? a : b)[5],
    scoreA: 1,
    scoreB: 0,
    penalty,
  });

  it("a goal ends with the ball in the net between the posts, at the goal the scoring team attacks", () => {
    for (const minute of [10, 11]) {
      const mine = buildScene(goal("A", minute), ctx);
      const end = mine[mine.length - 1];
      expect(end.ball.x).toBe(PITCH_W);
      expect(end.ball.y).toBeGreaterThan(GOAL_Y_MIN);
      expect(end.ball.y).toBeLessThan(GOAL_Y_MAX);
      expect(end.label).toBe("goal");
      expect(end.reveal).toBe(true);
      const theirs = buildScene(goal("B", minute), ctx);
      expect(theirs[theirs.length - 1].ball.x).toBe(0);
    }
  });

  it("a penalty goal shows the penalty first, then the goal; the taker stands on the spot, the keeper on the line", () => {
    const steps = buildScene(goal("A", 20, true), ctx);
    expect(steps[0].label).toBe("penalty");
    expect(steps[0].ball.x).toBe(89);
    expect(steps[steps.length - 1].label).toBe("penaltyGoal");
    expect(steps.filter((s) => s.reveal)).toHaveLength(1);
    const keeperB = ctx.keeperOf.B!;
    expect(steps[0].moves[keeperB].x).toBeGreaterThan(98);
  });

  it("a saved penalty leaves the ball with the keeper, a missed one wide of the posts", () => {
    const takerId = nonGk(a)[9];
    const saved = buildScene({ kind: "penalty", minute: 30, side: "A", takerId, keeperId: ctx.keeperOf.B!, result: "saved" }, ctx);
    const keeperMove = saved[saved.length - 1].moves[ctx.keeperOf.B!];
    expect(saved[saved.length - 1].ball).toEqual(keeperMove);
    expect(saved[saved.length - 1].label).toBe("save");
    const missed = buildScene({ kind: "penalty", minute: 30, side: "A", takerId, keeperId: ctx.keeperOf.B!, result: "missed" }, ctx);
    const wide = missed[missed.length - 1].ball;
    expect(wide.y < GOAL_Y_MIN || wide.y > GOAL_Y_MAX).toBe(true);
    expect(missed[missed.length - 1].label).toBe("miss");
  });

  it("a save ends with the ball in the keeper's hands", () => {
    const m: DuelMoment = { kind: "save", minute: 14, side: "B", shooterId: nonGk(b)[9], keeperId: ctx.keeperOf.A! };
    const steps = buildScene(m, ctx);
    const end = steps[steps.length - 1];
    expect(end.ball).toEqual(end.moves[ctx.keeperOf.A!]);
    expect(end.ball.x).toBeLessThan(5);
  });

  it("a corner starts at a flag in the attacked corner and fills the box", () => {
    const takerId = nonGk(a)[6];
    const steps = buildScene({ kind: "corner", minute: 8, side: "A", takerId }, ctx);
    expect(steps[0].ball.x).toBeGreaterThan(95);
    expect([1.5, PITCH_H - 1.5]).toContain(steps[0].ball.y);
    const inBox = Object.values(steps[0].moves).filter((p) => p.x > 80 && p.y > 20 && p.y < 44);
    expect(inBox.length).toBeGreaterThanOrEqual(7);
    expect(steps.filter((s) => s.reveal)).toHaveLength(1);
  });

  it("a yellow card shows the foul first, then the card on the offender, who stands next to the fouled player", () => {
    const playerId = nonGk(a)[3];
    const steps = buildScene({ kind: "yellow", minute: 40, side: "A", playerId }, ctx);
    expect(steps[0].label).toBe("foul");
    expect(steps[steps.length - 1].card).toBe(playerId);
    const near = Object.entries(steps[0].moves).filter(([id]) => id !== playerId);
    expect(near).toHaveLength(1);
    expect(ctx.teamOf[near[0][0]]).toBe("B");
  });

  it("every scene reveals exactly once, at its last step, and is short enough to watch", () => {
    const report = simulateDuel(7, a, b);
    for (const m of report.moments) {
      const steps = buildScene(m, ctx);
      expect(steps.filter((s) => s.reveal)).toHaveLength(1);
      expect(steps[steps.length - 1].reveal).toBe(true);
      expect(sceneDuration(steps)).toBeLessThan(4500);
      for (const s of steps) {
        expect(s.ball.x).toBeGreaterThanOrEqual(0);
        expect(s.ball.x).toBeLessThanOrEqual(PITCH_W);
        expect(s.ball.y).toBeGreaterThanOrEqual(0);
        expect(s.ball.y).toBeLessThanOrEqual(PITCH_H);
      }
    }
  });

  it("between scenes the team with the ball sits higher up the pitch than when it defends", () => {
    const id = nonGk(a)[8];
    const ball = { x: 50, y: 32 };
    const attacking = displayPosition(id, ball, "A", ctx);
    const defending = displayPosition(id, ball, "B", ctx);
    expect(attacking.x).toBeGreaterThan(defending.x);
  });
});

describe("open play", () => {
  const a = xiOf(1);
  const b = xiOf(2);
  const ctx = context("A", a, b);

  it("kick-off gives the ball to an outfield player of that side, near the centre", () => {
    for (const side of ["A", "B"] as const) {
      const play = kickoffPlay(side, ctx);
      expect(ctx.teamOf[play.carrier]).toBe(side);
      expect(play.carrier).not.toBe(ctx.keeperOf[side]);
      expect(Math.abs(ctx.home[play.carrier].x - PITCH_W / 2)).toBeLessThan(30);
    }
  });

  it("the ball is always at the carrier's feet and the carrier stands where carrierSpot says", () => {
    const play = kickoffPlay("A", ctx);
    const ball = ballAtCarrier(play.carrier, ctx);
    expect(displayPosition(play.carrier, ball, "A", ctx, play.carrier)).toEqual(carrierSpot(play.carrier, ctx));
    expect(Math.hypot(ball.x - carrierSpot(play.carrier, ctx).x, ball.y - carrierSpot(play.carrier, ctx).y)).toBeLessThan(2.5);
  });

  it("a pass goes to a team-mate, a turnover to an opponent, and possession follows the new carrier", () => {
    const rng = createRng("open-play");
    let play: OpenPlay = kickoffPlay("A", ctx);
    for (let i = 0; i < 400; i++) {
      const next = nextOpenPlay(play, ctx, 0.5, rng);
      expect(next.carrier).not.toBe(play.carrier);
      expect(ctx.teamOf[next.carrier]).toBe(next.possession);
      expect(next.carrier).not.toBe(ctx.keeperOf[next.possession]);
      play = next;
    }
  });

  it("over many passes the team with more possession keeps the ball for about that share", () => {
    const rng = createRng("share");
    let play: OpenPlay = kickoffPlay("A", ctx);
    let withA = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      play = nextOpenPlay(play, ctx, play.possession === "A" ? 0.65 : 0.35, rng);
      if (play.possession === "A") withA++;
    }
    expect(withA / N).toBeGreaterThan(0.58);
    expect(withA / N).toBeLessThan(0.72);
  });

  it("passes are mostly forward-ish and of medium length, not random jumps across the pitch", () => {
    const rng = createRng("length");
    let play: OpenPlay = kickoffPlay("A", ctx);
    const lengths: number[] = [];
    for (let i = 0; i < 600; i++) {
      const next = nextOpenPlay(play, ctx, 0.5, rng);
      if (next.possession === play.possession) {
        const f = carrierSpot(play.carrier, ctx);
        const t = carrierSpot(next.carrier, ctx);
        lengths.push(Math.hypot(t.x - f.x, t.y - f.y));
      }
      play = next;
    }
    lengths.sort((x, y) => x - y);
    expect(lengths[Math.floor(lengths.length * 0.9)]).toBeLessThan(40);
  });

  it("play restarts sensibly after each kind of moment", () => {
    const sim = simulateDuel(11, a, b);
    const kinds = new Set<string>();
    for (const m of sim.moments) {
      const next = playAfter(m, ctx);
      expect(ctx.teamOf[next.carrier]).toBe(next.possession);
      if (m.kind === "goal") expect(next.possession).not.toBe(m.side);
      if (m.kind === "save") expect(next.carrier).toBe(ctx.keeperOf[next.possession]);
      kinds.add(m.kind);
    }
    expect(kinds.size).toBeGreaterThan(1);
  });
});

describe("solo goal scene", () => {
  it("runs the scorer through the defence in several steps, ends on the goal, and reveals once", () => {
    const a = xiOf(0);
    const b = xiOf(1);
    const ctx = context("A", a, b);
    const scorer = a.find((e) => e.slot.position === "RW")!.player.id;
    const moment: Extract<DuelMoment, { kind: "goal" }> = { kind: "goal", minute: 33, side: "A", scorerId: scorer, assistId: null, scoreA: 1, scoreB: 0, how: "solo" };
    const steps = buildScene(moment, ctx);
    expect(steps.length).toBeGreaterThan(6);
    expect(steps.filter((s) => s.reveal).length).toBe(1);
    expect(steps[steps.length - 1].label).toBe("goal");
    expect(steps[steps.length - 1].reveal).toBe(true);
    // the scorer moves forward across the run
    const xs = steps.map((s) => s.moves[scorer]?.x).filter((x): x is number => x !== undefined);
    expect(xs[xs.length - 1]).toBeGreaterThan(xs[0]);
    for (const s of steps) {
      expect(s.ball.x).toBeGreaterThanOrEqual(0);
      expect(s.ball.x).toBeLessThanOrEqual(PITCH_W);
    }
  });
});
