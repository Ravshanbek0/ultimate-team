import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import type { Player } from "./types";
import { auctionPool, autoFillRemaining, createAuction } from "./auction";
import { mulberry32 } from "./rng";
import type { Side } from "./match";
import type { XIEntry } from "./strength";
import { PENALTY_MODEL } from "./config";
import {
  PENALTY_DIRS,
  autoPenaltyDir,
  penaltyCommit,
  penaltyTakers,
  replayShootout,
  resolvePenalty,
  shootoutWinner,
  type PenaltyDir,
  type PenaltyEvent,
} from "./penalty";

const PLAYERS = playersData as Player[];
const BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

function teams(seed = 3): { xiA: XIEntry[]; xiB: XIEntry[] } {
  const pool = auctionPool(PLAYERS);
  const empty = createAuction(mulberry32(seed), pool, BY_ID, "4-3-3", 250, 0);
  const done = autoFillRemaining({ ...empty, currentLot: null, status: "complete" }, pool);
  const build = (side: Side): XIEntry[] =>
    done.slots.flatMap((slot) => {
      const p = BY_ID.get(done.sides[side].assignments[slot.id] ?? "");
      return p ? [{ slot, player: p }] : [];
    });
  return { xiA: build("A"), xiB: build("B") };
}

const { xiA, xiB } = teams();
const other = (s: Side): Side => (s === "A" ? "B" : "A");

/** Drives an honest shootout: both sides commit and reveal in order, advancing the clock by 1s per event. */
function playHonest(seed: number, pick: (kick: number, side: Side) => PenaltyDir, maxKicks = 60): PenaltyEvent[] {
  const events: PenaltyEvent[] = [{ side: "A", type: "start", at: 1000 }];
  let at = 1000;
  for (let kick = 0; kick < maxKicks; kick++) {
    const state = replayShootout(seed, xiA, xiB, events);
    if (state.status === "finished") break;
    for (const side of ["A", "B"] as Side[]) {
      const dir = pick(kick, side);
      at += 1000;
      events.push({ side, type: "commit", kick, commit: penaltyCommit(seed, kick, side, dir, `salt-${kick}-${side}`), at });
    }
    for (const side of ["A", "B"] as Side[]) {
      const dir = pick(kick, side);
      at += 1000;
      events.push({ side, type: "reveal", kick, dir, salt: `salt-${kick}-${side}`, at });
    }
  }
  return events;
}

describe("shootoutWinner", () => {
  it("ends early when the trailing side cannot catch up within its five kicks", () => {
    expect(shootoutWinner({ A: 3, B: 3 }, { A: 3, B: 0 })).toBe("A"); // B has 2 left, can reach only 2
    expect(shootoutWinner({ A: 3, B: 3 }, { A: 2, B: 0 })).toBeNull();
    expect(shootoutWinner({ A: 5, B: 4 }, { A: 4, B: 3 })).toBeNull(); // B still has one kick and can level
    expect(shootoutWinner({ A: 5, B: 5 }, { A: 4, B: 3 })).toBe("A");
  });

  it("only decides sudden death after both sides have kicked the same number of times", () => {
    expect(shootoutWinner({ A: 6, B: 5 }, { A: 5, B: 4 })).toBeNull();
    expect(shootoutWinner({ A: 6, B: 6 }, { A: 5, B: 5 })).toBeNull();
    expect(shootoutWinner({ A: 6, B: 6 }, { A: 6, B: 5 })).toBe("A");
  });
});

describe("resolvePenalty", () => {
  it("never saves a shot the keeper did not dive towards, and scores when the keeper forfeits", () => {
    for (let kick = 0; kick < 300; kick++) {
      for (const shot of PENALTY_DIRS) {
        for (const dive of PENALTY_DIRS) {
          if (shot === dive) continue;
          expect(resolvePenalty(7, kick, 80, 85, shot, dive)).not.toBe("saved");
        }
        expect(resolvePenalty(7, kick, 80, 85, shot, null)).not.toBe("saved");
      }
      expect(resolvePenalty(7, kick, 80, 85, null, "L")).toBe("miss");
    }
  });

  it("saves a fair share of correctly-guessed shots, more against weaker kickers", () => {
    const rate = (kicker: number) => {
      let saved = 0;
      for (let kick = 0; kick < 4000; kick++) if (resolvePenalty(11, kick, kicker, 85, "L", "L") === "saved") saved += 1;
      return saved / 4000;
    };
    expect(rate(70)).toBeGreaterThan(0.45);
    expect(rate(70)).toBeLessThan(0.85);
    expect(rate(70)).toBeGreaterThan(rate(95));
  });

  it("is deterministic from seed and kick number", () => {
    expect(resolvePenalty(5, 3, 80, 80, "C", "C")).toBe(resolvePenalty(5, 3, 80, 80, "C", "C"));
  });
});

describe("replayShootout", () => {
  it("waits for a start event, then opens kick 0 in the commit phase", () => {
    expect(replayShootout(2, xiA, xiB, []).status).toBe("waiting");
    const state = replayShootout(2, xiA, xiB, [{ side: "A", type: "start", at: 5000 }]);
    expect(state.status).toBe("running");
    expect(state.current).toMatchObject({ index: 0, phase: "commit", deadline: 5000 + PENALTY_MODEL.COMMIT_MS });
    expect(state.current?.shooterSide).toBe(state.firstSide);
  });

  it("plays an honest shootout to a winner, identically on every replay", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const events = playHonest(seed, (kick, side) => PENALTY_DIRS[(kick + (side === "A" ? 0 : 1) + seed) % 3]);
      const a = replayShootout(seed, xiA, xiB, events);
      const b = replayShootout(seed, xiA, xiB, structuredClone(events));
      expect(a).toEqual(b);
      expect(a.status).toBe("finished");
      expect(a.winner).not.toBeNull();
      expect(a.score[a.winner!]).toBeGreaterThan(a.score[other(a.winner!)]);
      // Kicks alternate sides starting with the drawn first side.
      a.kicks.forEach((k, i) => expect(k.shooterSide).toBe(i % 2 === 0 ? a.firstSide : other(a.firstSide)));
    }
  });

  it("uses the best attackers first and the goalkeeper last", () => {
    const order = penaltyTakers(xiA);
    expect(order[order.length - 1].slot.position).toBe("GK");
    const field = order.slice(0, -1).map((e) => e.player.attack);
    expect(field).toEqual([...field].sort((x, y) => y - x));
  });

  it("moves to the reveal phase only once both sides have committed", () => {
    const seed = 4;
    const events: PenaltyEvent[] = [
      { side: "A", type: "start", at: 0 },
      { side: "A", type: "commit", kick: 0, commit: penaltyCommit(seed, 0, "A", "L", "x"), at: 100 },
    ];
    expect(replayShootout(seed, xiA, xiB, events).current).toMatchObject({ phase: "commit", committed: ["A"] });
    events.push({ side: "B", type: "commit", kick: 0, commit: penaltyCommit(seed, 0, "B", "R", "y"), at: 200 });
    expect(replayShootout(seed, xiA, xiB, events).current).toMatchObject({ phase: "reveal", phaseStartedAt: 200 });
  });

  it("ignores a reveal that does not match the earlier commit (changing your pick after seeing theirs)", () => {
    const seed = 4;
    const events: PenaltyEvent[] = [
      { side: "A", type: "start", at: 0 },
      { side: "A", type: "commit", kick: 0, commit: penaltyCommit(seed, 0, "A", "L", "x"), at: 100 },
      { side: "B", type: "commit", kick: 0, commit: penaltyCommit(seed, 0, "B", "R", "y"), at: 200 },
      { side: "B", type: "reveal", kick: 0, dir: "R", salt: "y", at: 300 },
      { side: "A", type: "reveal", kick: 0, dir: "C", salt: "x", at: 400 }, // lies: committed to L
    ];
    const state = replayShootout(seed, xiA, xiB, events);
    expect(state.kicks).toHaveLength(0);
    expect(state.current?.revealed).toEqual(["B"]);
  });

  it("ignores a second commit for the same kick and events for the wrong kick", () => {
    const seed = 4;
    const first = penaltyCommit(seed, 0, "A", "L", "x");
    const events: PenaltyEvent[] = [
      { side: "A", type: "start", at: 0 },
      { side: "A", type: "commit", kick: 0, commit: first, at: 100 },
      { side: "A", type: "commit", kick: 0, commit: penaltyCommit(seed, 0, "A", "R", "z"), at: 150 },
      { side: "B", type: "commit", kick: 5, commit: "whatever", at: 160 },
    ];
    const state = replayShootout(seed, xiA, xiB, events);
    expect(state.current?.committed).toEqual(["A"]);
    events.push({ side: "B", type: "commit", kick: 0, commit: penaltyCommit(seed, 0, "B", "C", "y"), at: 200 });
    events.push({ side: "A", type: "reveal", kick: 0, dir: "L", salt: "x", at: 300 });
    events.push({ side: "B", type: "reveal", kick: 0, dir: "C", salt: "y", at: 310 });
    expect(replayShootout(seed, xiA, xiB, events).kicks[0]).toMatchObject({ index: 0, shotAuto: false, diveAuto: false });
  });

  it("rejects an early timeout and accepts one after the deadline, giving the silent side an automatic pick", () => {
    const seed = 6;
    const base: PenaltyEvent[] = [
      { side: "A", type: "start", at: 0 },
      { side: "A", type: "commit", kick: 0, commit: penaltyCommit(seed, 0, "A", "L", "x"), at: 1000 },
    ];
    const early: PenaltyEvent = { side: "A", type: "timeout", kick: 0, phase: "commit", at: PENALTY_MODEL.COMMIT_MS - 1 };
    expect(replayShootout(seed, xiA, xiB, [...base, early]).current?.phase).toBe("commit");
    const late: PenaltyEvent = { side: "A", type: "timeout", kick: 0, phase: "commit", at: PENALTY_MODEL.COMMIT_MS + 1 };
    const afterTimeout = replayShootout(seed, xiA, xiB, [...base, late]);
    // A had committed so still has to reveal; B is automatic and needs no reveal.
    expect(afterTimeout.current).toMatchObject({ phase: "reveal", committed: ["A"] });
    const done = replayShootout(seed, xiA, xiB, [
      ...base,
      late,
      { side: "A", type: "reveal", kick: 0, dir: "L", salt: "x", at: PENALTY_MODEL.COMMIT_MS + 500 },
    ]);
    const shooter = done.firstSide;
    const kick = done.kicks[0];
    expect(kick.shooterSide).toBe(shooter);
    expect(kick[shooter === "A" ? "shotAuto" : "diveAuto"]).toBe(false);
    expect(kick[shooter === "B" ? "shotAuto" : "diveAuto"]).toBe(true);
    expect(shooter === "B" ? kick.shotDir : kick.diveDir).toBe(autoPenaltyDir(seed, 0, "B"));
  });

  it("resolves a kick on a commit timeout when nobody picked, both automatic", () => {
    const events: PenaltyEvent[] = [
      { side: "A", type: "start", at: 0 },
      { side: "B", type: "timeout", kick: 0, phase: "commit", at: PENALTY_MODEL.COMMIT_MS },
    ];
    const state = replayShootout(9, xiA, xiB, events);
    expect(state.kicks).toHaveLength(1);
    expect(state.kicks[0].shotAuto && state.kicks[0].diveAuto).toBe(true);
    expect(state.current?.index).toBe(1);
    expect(state.current?.phaseStartedAt).toBe(PENALTY_MODEL.COMMIT_MS);
  });

  it("forfeits a committed pick that is never revealed: a shooter misses, a keeper cannot save", () => {
    const seed = 8;
    const first = replayShootout(seed, xiA, xiB, [{ side: "A", type: "start", at: 0 }]).firstSide;
    const events: PenaltyEvent[] = [
      { side: "A", type: "start", at: 0 },
      { side: "A", type: "commit", kick: 0, commit: penaltyCommit(seed, 0, "A", "L", "x"), at: 10 },
      { side: "B", type: "commit", kick: 0, commit: penaltyCommit(seed, 0, "B", "L", "y"), at: 20 },
      { side: "A", type: "reveal", kick: 0, dir: "L", salt: "x", at: 30 },
      { side: "B", type: "timeout", kick: 0, phase: "reveal", at: 20 + PENALTY_MODEL.REVEAL_MS },
    ];
    const state = replayShootout(seed, xiA, xiB, events);
    const kick = state.kicks[0];
    if (first === "A") {
      expect(kick.diveDir).toBeNull(); // B is the keeper and withheld the dive
      expect(kick.outcome).not.toBe("saved");
    } else {
      expect(kick.shotDir).toBeNull(); // B is the shooter and withheld the shot
      expect(kick.outcome).toBe("miss");
    }
  });

  it("goes to sudden death when level after five kicks each, and still finishes", () => {
    // Every shot to the left, every dive to the right: only misses can stop a goal, so rounds are close to level.
    let found = false;
    for (let seed = 1; seed <= 200 && !found; seed++) {
      const events = playHonest(seed, (_kick, side) => {
        const shooter = replayShootout(seed, xiA, xiB, [{ side: "A", type: "start", at: 0 }]).firstSide;
        return side === shooter ? "L" : "R";
      });
      const state = replayShootout(seed, xiA, xiB, events);
      if (state.kicks.length > 10) {
        found = true;
        expect(state.status).toBe("finished");
        expect(state.kicks.length % 2).toBe(0);
      }
    }
    expect(found).toBe(true);
  });
});
