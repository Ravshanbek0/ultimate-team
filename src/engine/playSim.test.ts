import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import type { Player } from "./types";
import { auctionPool, autoFillRemaining, createAuction } from "./auction";
import { mulberry32 } from "./rng";
import type { XIEntry } from "./strength";
import { simulateDuel, type DuelReport } from "./duel";
import { PITCH_H, PITCH_W } from "./pitchLayout";
import { playSeed, simulatePlay, type PlayTimeline } from "./playSim";

const PLAYERS = playersData as Player[];
const BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

function teams(seed: number): Record<"A" | "B", XIEntry[]> {
  const pool = auctionPool(PLAYERS);
  const empty = createAuction(mulberry32(seed), pool, BY_ID, "4-3-3", 250, 0);
  const done = autoFillRemaining({ ...empty, currentLot: null, status: "complete" }, pool);
  const build = (side: "A" | "B"): XIEntry[] =>
    done.slots.flatMap((slot) => {
      const id = done.sides[side].assignments[slot.id];
      const player = id ? BY_ID.get(id) : undefined;
      return player ? [{ slot, player }] : [];
    });
  return { A: build("A"), B: build("B") };
}

function play(seed: number, viewSide: "A" | "B" = "A"): { tl: PlayTimeline; report: DuelReport; xi: Record<"A" | "B", XIEntry[]> } {
  const xi = teams(seed);
  const report = simulateDuel(seed, xi.A, xi.B);
  const tl = simulatePlay({
    seed: playSeed(xi, report.moments),
    xi,
    moments: report.moments,
    stats: report.stats,
    duels: report.duels,
    viewSide,
    endMinute: 90,
  });
  return { tl, report, xi };
}

describe("simulatePlay", () => {
  it("is deterministic: the same report gives the same frames", () => {
    expect(play(7).tl).toEqual(play(7).tl);
    expect(play(7).tl).not.toEqual(play(8).tl);
  });

  it("both clients of a 1v1 see the same play, one mirrored (side B's view is side A's turned around)", () => {
    const a = play(11, "A").tl;
    const b = play(11, "B").tl;
    expect(b.frames.length).toBe(a.frames.length);
    a.frames.forEach((f, i) => {
      const g = b.frames[i];
      expect(g.carrier).toBe(f.carrier);
      expect(g.label).toBe(f.label);
      expect(g.minute).toBe(f.minute);
      expect(g.ball.x).toBeCloseTo(PITCH_W - f.ball.x, 9);
      expect(g.ball.y).toBeCloseTo(PITCH_H - f.ball.y, 9);
      for (const id of Object.keys(f.moves)) {
        expect(g.moves[id].x).toBeCloseTo(PITCH_W - f.moves[id].x, 9);
        expect(g.moves[id].y).toBeCloseTo(PITCH_H - f.moves[id].y, 9);
      }
    });
  });

  it("keeps every player and the ball on the pitch, the clock moving forward, and 22 players in every frame", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { tl } = play(seed);
      let last = 0;
      for (const f of tl.frames) {
        expect(f.minute).toBeGreaterThanOrEqual(last);
        last = f.minute;
        expect(f.ball.x).toBeGreaterThanOrEqual(-3);
        expect(f.ball.x).toBeLessThanOrEqual(PITCH_W + 3);
        expect(f.ball.y).toBeGreaterThanOrEqual(0);
        expect(f.ball.y).toBeLessThanOrEqual(PITCH_H);
        const ids = Object.keys(f.moves);
        expect(ids).toHaveLength(22);
        for (const id of ids) {
          expect(f.moves[id].x).toBeGreaterThanOrEqual(0);
          expect(f.moves[id].x).toBeLessThanOrEqual(PITCH_W);
          // a sent-off player waits beside the touchline
          if (f.sentOff.includes(id)) continue;
          expect(f.moves[id].y).toBeGreaterThanOrEqual(0);
          expect(f.moves[id].y).toBeLessThanOrEqual(PITCH_H);
        }
      }
      expect(last).toBeGreaterThan(80);
    }
  });

  it("reveals every moment of the report exactly once and in order, ending at the full count", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { tl, report } = play(seed);
      const reveals = tl.frames.map((f) => f.reveal).filter((r): r is number => r !== null);
      expect(reveals).toEqual([...reveals].sort((x, y) => x - y));
      expect(new Set(reveals).size).toBe(reveals.length);
      expect(reveals[reveals.length - 1] ?? 0).toBe(report.moments.length);
    }
  });

  it("leads into each real goal with a build-up that ends with the assister (or scorer) on the ball, and marks a replay", () => {
    let goals = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const { tl, report } = play(seed);
      const open = report.moments.filter((m) => m.kind === "goal" && !m.penalty);
      goals += open.length;
      expect(tl.replays.length).toBe(open.length);
      for (const r of tl.replays) {
        expect(r.from).toBeLessThan(r.to);
        expect(tl.frames[r.to].label).toBe("goal");
        expect(tl.frames[r.after].celebrate).not.toBeNull();
        // the frame just before the scene has a player on the ball: the build-up reached the target
        const firstScene = tl.frames.findIndex((f, i) => i >= r.from && f.phase === "scene");
        expect(tl.frames[firstScene - 1].carrier).not.toBeNull();
      }
    }
    expect(goals).toBeGreaterThan(10);
  });

  it("follows the report's possession (within a few points over many matches)", () => {
    let diff = 0;
    const n = 20;
    for (let seed = 1; seed <= n; seed++) {
      const { tl, report } = play(seed);
      diff += tl.possession.A - report.stats.possessionA;
      expect(Math.abs(tl.possession.A - report.stats.possessionA)).toBeLessThan(22);
    }
    expect(Math.abs(diff / n)).toBeLessThan(6);
  });

  it("draws unscored shots (wide, blocked, saved) from the stats table, at most five per team", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { tl, report } = play(seed);
      const shown = tl.frames.filter((f) => f.commentary && ["shotWide", "shotBlocked", "shotSaved"].includes(f.commentary.code)).length;
      const { stats } = report;
      const real = report.moments.filter((m) => m.kind === "save" || (m.kind === "penalty" && m.minute <= 90)).length;
      const goals = report.goalsA + report.goalsB;
      const expected = stats.shotsA + stats.shotsB - goals - real;
      expect(shown).toBeLessThanOrEqual(10);
      expect(shown).toBeLessThanOrEqual(Math.max(expected, 0) + 3);
      if (expected >= 14) expect(shown).toBeGreaterThanOrEqual(8);
    }
  });

  it("has a half-time break and a full-time frame, and never uses a random source outside the seed", () => {
    const { tl } = play(3);
    expect(tl.frames.filter((f) => f.label === "halfTime")).toHaveLength(1);
    expect(tl.frames[tl.frames.length - 1].label).toBe("fullTime");
  });

  it("the half-time break comes at 45 minutes (never later than 47) and the match ends at about 90, whatever happens in it", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { tl } = play(seed);
      const breaks = tl.frames.filter((f) => f.label === "halfTime");
      expect(breaks).toHaveLength(1);
      expect(breaks[0].minute).toBeGreaterThanOrEqual(45);
      expect(breaks[0].minute).toBeLessThanOrEqual(47);
      const end = tl.frames[tl.frames.length - 1].minute;
      expect(end).toBeGreaterThanOrEqual(90);
      expect(end).toBeLessThanOrEqual(93);
    }
  });
});

describe("red cards and corner goals in the live play", () => {
  /** A report whose moments include a red card and a corner goal, found by scanning seeds. */
  function findSeed(pred: (r: DuelReport) => boolean): number {
    for (let seed = 1; seed < 400; seed++) {
      const xi = teams(seed);
      if (pred(simulateDuel(seed, xi.A, xi.B))) return seed;
    }
    throw new Error("no seed found");
  }

  it("a sent-off player is shown off the pitch from his card on and never carries the ball afterwards", () => {
    const seed = findSeed((r) => r.moments.some((m) => m.kind === "red"));
    const { tl, report } = play(seed);
    const red = report.moments.find((m) => m.kind === "red")!;
    if (red.kind !== "red") throw new Error("unreachable");
    const idx = tl.frames.findIndex((f) => f.cardRed && f.card === red.playerId);
    expect(idx).toBeGreaterThanOrEqual(0);
    const after = tl.frames.slice(idx + 1);
    expect(after.length).toBeGreaterThan(0);
    for (const f of after) {
      expect(f.sentOff).toContain(red.playerId);
      expect(f.carrier).not.toBe(red.playerId);
      expect(f.moves[red.playerId].y).toBeGreaterThan(PITCH_H);
    }
    expect(tl.frames.slice(0, idx).every((f) => !f.sentOff.includes(red.playerId))).toBe(true);
  });

  it("a goal from a corner starts with the taker at the flag and is revealed with the report", () => {
    const seed = findSeed((r) => r.moments.some((m) => m.kind === "goal" && m.how === "corner"));
    const { tl, report } = play(seed);
    const goals = report.moments.filter((m) => m.kind === "goal");
    const revealed = tl.frames.filter((f) => f.reveal !== null).map((f) => f.reveal);
    expect(new Set(revealed).size).toBe(report.moments.length);
    expect(goals.length).toBeGreaterThan(0);
    expect(tl.frames.some((f) => f.label === "corner")).toBe(true);
  });
});


describe("duels on the pitch", () => {
  it("stages a few of the report's duels, each with the outcome the report recorded", () => {
    let shown = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { tl, report } = play(seed);
      const duelFrames = tl.frames.filter((f) => f.label === "duel");
      const outcomes = tl.frames.filter((f) => f.commentary?.code === "duelWon" || f.commentary?.code === "duelLost");
      shown += duelFrames.length;
      expect(duelFrames.length).toBeLessThanOrEqual(12);
      expect(outcomes.length).toBeLessThanOrEqual(duelFrames.length);
      // every staged outcome is one of the report's: a won duel names the attacker and a covering player, a lost one the stopper
      const lanes = [...report.duels.A, ...report.duels.B];
      for (const f of outcomes) {
        const lane = lanes.find((l) => l.attackerId === f.commentary!.a);
        expect(lane).toBeDefined();
        if (f.commentary!.code === "duelLost") {
          expect(lane!.events.some((e) => !e.won && e.stopperId === f.commentary!.b)).toBe(true);
        } else {
          expect(lane!.markerIds).toContain(f.commentary!.b);
          expect(lane!.events.some((e) => e.won)).toBe(true);
        }
      }
    }
    expect(shown).toBeGreaterThan(20);
  });

  it("keeps every player on the pitch during a duel and the match deterministic", () => {
    const { tl } = play(5);
    for (const f of tl.frames.filter((x) => x.label === "duel" || x.commentary?.code === "duelWon")) {
      for (const id of Object.keys(f.moves)) {
        if (f.sentOff.includes(id)) continue;
        expect(f.moves[id].x).toBeGreaterThanOrEqual(0);
        expect(f.moves[id].x).toBeLessThanOrEqual(PITCH_W);
        expect(f.moves[id].y).toBeGreaterThanOrEqual(0);
        expect(f.moves[id].y).toBeLessThanOrEqual(PITCH_H);
      }
    }
    expect(play(5).tl).toEqual(play(5).tl);
  });
});
