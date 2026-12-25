import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import { NO_INPUT, botInput, createArcade, startContest, stepArcade, summarizeArcade, type ArcadeGame } from "./arcade";
import { giveBall, kickPass, kickShot } from "./arcadeCore";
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
  }, 30000);

  it("moves the controlled player with the joystick and nobody else is held back", () => {
    const g = createArcade({ seed: "move", xiA: xiOf(0), xiB: xiOf(1) });
    while (g.phase !== "play") stepArcade(g);
    const me = g.bodies[g.ctl.A.controlled];
    const x0 = me.x;
    for (let i = 0; i < 20; i++) stepArcade(g, { ...NO_INPUT, dx: 1, dy: 0 });
    expect(g.bodies[g.ctl.A.controlled].index).toBe(me.index);
    expect(g.bodies[g.ctl.A.controlled].x).toBeGreaterThan(x0 + 3);
  });

  it("a shot from close range is a shot on the right goal; a pass goes to a team-mate", () => {
    const g = createArcade({ seed: "shoot", xiA: xiOf(0), xiB: xiOf(1) });
    while (g.phase !== "play") stepArcade(g);
    g.restartHold = 0;
    const me = g.bodies[g.ctl.A.controlled];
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
    const holder = h.bodies[h.ctl.A.controlled];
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

  it("plays a football-like match between equal teams (2-6.5 goals a game when the computer plays both sides, shots on both sides)", () => {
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
    // the computer shoots like a clever finisher on both sides, so this is higher than a match with a person in it (about 3.8)
    expect(goals / n).toBeLessThan(6.5);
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
    expect(g.ctl.A.assisted).toBe(true);
    stepArcade(g, { ...NO_INPUT, dx: 1 });
    expect(g.ctl.A.assisted).toBe(false);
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

describe("receiving passes, blocked lanes and the contest button", () => {
  /** A running game with the ball at team-mate `from`, a free team-mate `to` ahead, and every opponent far away. */
  function setup(seed: string) {
    const g = createArcade({ seed, xiA: xiOf(0), xiB: xiOf(1), autopilot: true });
    for (let i = 0; i < 200 && g.phase !== "play"; i++) stepArcade(g);
    const mates = g.bodies.filter((b) => b.side === "A" && b.pos !== "GK");
    const foes = g.bodies.filter((b) => b.side === "B" && b.pos !== "GK");
    mates.forEach((m, i) => {
      m.x = 10 + i;
      m.y = 6 + i * 5;
      m.tx = m.x;
      m.ty = m.y;
    });
    foes.forEach((f, i) => {
      f.x = 90;
      f.y = 4 + i * 5.5;
      f.tx = f.x;
      f.ty = f.y;
    });
    const [from, to] = mates;
    from.x = 30;
    from.y = 32;
    to.x = 56;
    to.y = 32;
    to.tx = to.x;
    to.ty = to.y;
    g.restartHold = 0;
    giveBall(g, from.index);
    return { g, from, to, foes };
  }

  /** Plays the pass out; returns the side that ended up with the ball (or null if nobody did). */
  function passOutcome(g: ArcadeGame, from: number, to: number): { side: "A" | "B" | null; owner: number | null } {
    kickPass(g, from, 1, 0, to);
    for (let i = 0; i < 150; i++) {
      stepArcade(g);
      if (g.ball.owner !== null) break;
    }
    return g.ball.owner === null ? { side: null, owner: null } : { side: g.bodies[g.ball.owner].side, owner: g.ball.owner };
  }

  it("a pass down a clear lane is received almost every time, whoever the receiver is", () => {
    let got = 0;
    const N = 60;
    for (let i = 0; i < N; i++) {
      const { g, from, to } = setup(`recv${i}`);
      if (passOutcome(g, from.index, to.index).owner === to.index) got += 1;
    }
    expect(got / N).toBeGreaterThanOrEqual(0.95);
  });

  it("the receiver heads for the line of a pass that is not coming straight at him, not for where he stood", () => {
    const { g, from, to } = setup("meet");
    to.y = 20;
    kickPass(g, from.index, 1, 0, to.index);
    to.y = 27; // he is a few units off the line of the ball
    const off = (x: number, y: number) => {
      const sp = Math.hypot(g.ball.vx, g.ball.vy);
      return Math.abs((x - g.ball.x) * (g.ball.vy / sp) - (y - g.ball.y) * (g.ball.vx / sp));
    };
    for (let i = 0; i < 3; i++) stepArcade(g);
    expect(g.ball.flight?.target).toBe(to.index);
    expect(off(to.x, to.y)).toBeGreaterThan(3); // he really is off the line
    expect(off(to.tx, to.ty)).toBeLessThan(0.6); // but he is running to a point on it
  });

  it("an opponent standing in the lane of a pass usually cuts it out; with a clear lane nobody does", () => {
    let cut = 0;
    let clearCut = 0;
    const N = 80;
    for (let i = 0; i < N; i++) {
      const blocked = setup(`lane${i}`);
      blocked.foes[0].x = 43;
      blocked.foes[0].y = 32;
      blocked.foes[0].tx = 43;
      blocked.foes[0].ty = 32;
      if (passOutcome(blocked.g, blocked.from.index, blocked.to.index).side === "B") cut += 1;
      const clear = setup(`lane${i}`);
      if (passOutcome(clear.g, clear.from.index, clear.to.index).side === "B") clearCut += 1;
    }
    expect(cut / N).toBeGreaterThanOrEqual(0.55);
    expect(clearCut).toBe(0);
  });

  it("the pass picker prefers a team-mate whose lane is open to one standing behind a defender", () => {
    const { g, from, to, foes } = setup("pick");
    const other = g.bodies.filter((b) => b.side === "A" && b.pos !== "GK")[2];
    other.x = 52;
    other.y = 46; // similar distance and angle, lane free
    foes[0].x = 43;
    foes[0].y = 32; // sits in the lane to `to`
    const target = kickPass(g, from.index, 1, 0.15);
    expect(target).toBe(other.index);
    expect(target).not.toBe(to.index);
  });

  it("the contest button pulls the nearest 4 team-mates and the nearest opponent at the ball, then recharges", () => {
    const { g, foes } = setup("contest");
    const carrier = foes[0];
    carrier.x = 33;
    carrier.y = 32;
    giveBall(g, carrier.index);
    g.ctl.A.human = true;
    g.ctl.A.controlled = g.bodies.filter((b) => b.side === "A" && b.pos !== "GK")[0].index;
    expect(startContest(g, "A")).toBe(true);
    expect(g.contest!.ids).toHaveLength(ARCADE.CONTEST_PLAYERS);
    expect(g.contest!.ids).toContain(g.ctl.A.controlled);
    expect(g.contest!.foeId).toBe(carrier.index);
    expect(startContest(g, "A")).toBe(false); // still running / recharging
    g.contest = null;
    expect(startContest(g, "A")).toBe(false); // recharging
    g.contestCd = 0;
    giveBall(g, g.ctl.A.controlled); // my own team has the ball: nothing to contest
    expect(startContest(g, "A")).toBe(false);
  });

  it("with the button pressed the user's team wins the ball back clearly more often", () => {
    let withContest = 0;
    let without = 0;
    const N = 60;
    for (const press of [true, false]) {
      for (let i = 0; i < N; i++) {
        const { g, foes } = setup(`duel${i}`);
        const carrier = foes[0];
        carrier.x = 40;
        carrier.y = 32;
        giveBall(g, carrier.index);
        g.ctl.A.human = true;
        const mates = g.bodies.filter((b) => b.side === "A" && b.pos !== "GK");
        mates.slice(0, 4).forEach((m, k) => {
          m.x = 28 + k * 2;
          m.y = 26 + k * 4;
        });
        g.ctl.A.controlled = mates[0].index;
        let won = false;
        for (let s = 0; s < 90 && !won; s++) {
          stepArcade(g, { ...NO_INPUT, contest: press && s === 0 });
          won = g.ball.owner !== null && g.bodies[g.ball.owner].side === "A";
        }
        if (won && press) withContest += 1;
        if (won && !press) without += 1;
      }
    }
    expect(withContest).toBeGreaterThan(without + N * 0.1);
  });
});

describe("two people on one match (online 1v1)", () => {
  const startPlay = (seed: string) => {
    const g = createArcade({ seed, xiA: xiOf(0), xiB: xiOf(1), humanB: true });
    while (g.phase !== "play") stepArcade(g);
    g.restartHold = 0;
    return g;
  };

  it("each person moves only his own team's player, and the computer plays the rest", () => {
    const g = startPlay("two");
    expect(g.ctl.A.human).toBe(true);
    expect(g.ctl.B.human).toBe(true);
    const a = g.bodies[g.ctl.A.controlled];
    const b = g.bodies[g.ctl.B.controlled];
    expect(a.side).toBe("A");
    expect(b.side).toBe("B");
    const ax = a.x;
    const bx = b.x;
    for (let i = 0; i < 20; i++) stepArcade(g, { ...NO_INPUT, dx: 1 }, { ...NO_INPUT, dx: 1 });
    // both are steering to the right of the pitch: the controlled players are not computer-played now
    expect(g.bodies[g.ctl.A.controlled].side).toBe("A");
    expect(g.bodies[g.ctl.B.controlled].side).toBe("B");
    const a2 = g.bodies[a.index];
    const b2 = g.bodies[b.index];
    if (g.ctl.A.controlled === a.index) expect(a2.x).toBeGreaterThan(ax);
    if (g.ctl.B.controlled === b.index) expect(b2.x).toBeGreaterThan(bx);
  });

  it("side B's person can pass and shoot at the goal on the left", () => {
    const g = startPlay("shoot-b");
    const carrier = g.bodies.find((x) => x.side === "B" && x.pos !== "GK")!;
    carrier.x = 30;
    carrier.y = 32;
    giveBall(g, carrier.index);
    g.ctl.B.controlled = carrier.index;
    const before = g.shots.B;
    stepArcade(g, NO_INPUT, { ...NO_INPUT, dx: -1, shoot: true });
    expect(g.shots.B).toBe(before + 1);
    expect(g.ball.vx).toBeLessThan(0); // towards x = 0
  });

  it("an idle second person is played by the computer after a moment, like the first", () => {
    const g = startPlay("idle-b");
    for (let i = 0; i < 80; i++) stepArcade(g, NO_INPUT, NO_INPUT);
    expect(g.ctl.B.assisted).toBe(true);
    stepArcade(g, NO_INPUT, { ...NO_INPUT, dy: 1 });
    expect(g.ctl.B.assisted).toBe(false);
  });

  it("a snapshot carries what the guest needs to draw the match", async () => {
    const { snapshotOf, frameFromGame, frameFromSnapshot, lerpFrames, toPitchInput } = await import("./arcadeSnapshot");
    const g = startPlay("snap");
    for (let i = 0; i < 40; i++) stepArcade(g, { ...NO_INPUT, dx: 1 }, { ...NO_INPUT, dx: -1 });
    const s = snapshotOf(g, 40);
    const wire = JSON.parse(JSON.stringify(s));
    const f = frameFromSnapshot(wire);
    const direct = frameFromGame(g);
    expect(f.bodies).toHaveLength(22);
    f.bodies.forEach((b, i) => {
      expect(b.x).toBeCloseTo(direct.bodies[i].x, 1);
      expect(b.y).toBeCloseTo(direct.bodies[i].y, 1);
    });
    expect(f.controlled).toEqual([g.ctl.A.controlled, g.ctl.B.controlled]);
    expect(JSON.stringify(s).length).toBeLessThan(1500); // small enough to send 30 times a second
    const mid = lerpFrames(f, { ...f, bodies: f.bodies.map((b) => ({ ...b, x: b.x + 10 })) }, 0.5);
    expect(mid.bodies[0].x).toBeCloseTo(f.bodies[0].x + 5, 5);
    expect(toPitchInput({ dx: 1, dy: -0.5 }, true)).toEqual({ dx: -1, dy: 0.5 });
    expect(toPitchInput({ dx: 1, dy: -0.5 }, false)).toEqual({ dx: 1, dy: -0.5 });
  });
});

describe("passing and goalkeeping you can feel", () => {
  const start = (seed: string) => {
    const g = createArcade({ seed, xiA: xiOf(0), xiB: xiOf(1), autopilot: true });
    while (g.phase !== "play") stepArcade(g);
    g.restartHold = 0;
    return g;
  };

  it("a pass goes to the team-mate the stick points at, even when another one is more open", () => {
    const g = start("aim-pass");
    const mates = g.bodies.filter((b) => b.side === "A" && b.pos !== "GK");
    const carrier = mates[0];
    const ahead = mates[1];
    const below = mates[2];
    for (const b of g.bodies) if (b.index !== carrier.index && b.index !== ahead.index && b.index !== below.index) { b.x = 5; b.y = 5 + (b.index % 9) * 6; }
    carrier.x = 50; carrier.y = 20; ahead.x = 66; ahead.y = 31; below.x = 52; below.y = 42;
    // an opponent right next to the one below, nobody near the one ahead
    const foe = g.bodies.find((b) => b.side === "B" && b.pos !== "GK")!;
    foe.x = 52; foe.y = 40;
    giveBall(g, carrier.index);
    expect(kickPass(g, carrier.index, 0.1, 1)).toBe(below.index);
  });

  it("the keeper does not stop everything: well-placed shots from close range score, and plenty are still saved", () => {
    let goals = 0;
    let saves = 0;
    const n = 120;
    for (let k = 0; k < n; k++) {
      const g = start(`gk${k}`);
      const shooter = g.bodies.find((b) => b.side === "A" && b.pos === "ST") ?? g.bodies.find((b) => b.side === "A" && b.pos !== "GK")!;
      for (const b of g.bodies) if (b.index !== shooter.index && b.pos !== "GK") { b.x = 40; b.y = 5 + (b.index % 6) * 8; b.tx = b.x; b.ty = b.y; }
      shooter.x = 90; shooter.y = 32 + ((k % 7) - 3) * 1.5; shooter.vx = 0; shooter.vy = 0;
      giveBall(g, shooter.index);
      const keeper = g.bodies.find((b) => b.side === "B" && b.pos === "GK")!;
      kickShot(g, shooter.index, keeper.y > 32 ? -0.55 : 0.55);
      const before = g.score.A;
      const ev = g.event?.seq ?? 0;
      for (let i = 0; i < 90 && g.phase === "play"; i++) {
        stepArcade(g);
        if (g.event && g.event.seq !== ev && g.event.kind === "save") saves += 1, (i = 90);
        if (g.score.A > before) break;
      }
      if (g.score.A > before) goals += 1;
    }
    expect(goals / n).toBeGreaterThan(0.1);
    expect(saves / n).toBeGreaterThan(0.25);
  });

  it("players keep their distance: nobody stands on top of someone else for long", () => {
    const g = createArcade({ seed: "space", xiA: xiOf(0), xiB: xiOf(1), autopilot: true });
    let close = 0;
    let samples = 0;
    for (let i = 0; i < 1800 && g.phase !== "ended"; i++) {
      stepArcade(g);
      if (g.phase !== "play" || i % 15 !== 0) continue;
      for (let p = 0; p < g.bodies.length; p++)
        for (let q = p + 1; q < g.bodies.length; q++) {
          samples += 1;
          if (Math.hypot(g.bodies[p].x - g.bodies[q].x, g.bodies[p].y - g.bodies[q].y) < 1.5) close += 1;
        }
    }
    expect(close / samples).toBeLessThan(0.002);
  });
});
