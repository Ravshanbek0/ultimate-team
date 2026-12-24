import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import wcPlayers from "../data/players.json";
import wcSquads from "../data/squads.json";
import uclPlayers from "../data/ucl/players.json";
import uclSquads from "../data/ucl/squads.json";
import { createArcade, playedMatch, stepArcade } from "../engine/arcade";
import { PENALTY_DIRS } from "../engine/penalty";
import type { XIEntry } from "../engine/strength";
import type { Player, Squad } from "../engine/types";
import { pickBestXI } from "../engine/worldcup";
import { useTournamentStore } from "./tournamentStore";
import { useUclTournamentStore } from "./uclTournamentStore";

const wcXi = (): XIEntry[] => pickBestXI((wcPlayers as Player[]).filter((p) => (wcSquads as Squad[])[0].playerIds.includes(p.id)));
const uclXi = (): XIEntry[] => {
  const squad = (uclSquads as Squad[]).find((s) => s.id === "arsenal-ucl")!;
  return pickBestXI((uclPlayers as Player[]).filter((p) => squad.playerIds.includes(p.id)));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
  useTournamentStore.getState().reset();
  useUclTournamentStore.getState().reset();
});
afterEach(() => vi.useRealTimers());

interface Store {
  phase: string;
  arcade: { seed: string; xiOpp: XIEntry[] } | null;
  userXi: XIEntry[];
  startArcade: () => void;
  arcadeFinished: (p: ReturnType<typeof playedMatch>) => void;
  shootout: { status: string } | null;
  pickPenalty: (d: (typeof PENALTY_DIRS)[number]) => void;
  penaltyTick: () => void;
  continueTournament: () => void;
}

/** Plays one match "by hand" (the engine's autopilot stands in for the person), including a shootout. */
function playByHand(get: () => Store) {
  get().startArcade();
  expect(get().phase).toBe("arcade");
  const { seed, xiOpp } = get().arcade!;
  const g = createArcade({ seed, xiA: get().userXi, xiB: xiOpp, autopilot: true });
  let guard = 0;
  while (g.phase !== "ended" && guard++ < 40000) stepArcade(g);
  get().arcadeFinished(playedMatch(g));
  if (get().phase === "shootout") {
    for (let i = 0; i < 60 && get().shootout?.status !== "finished"; i++) get().pickPenalty(PENALTY_DIRS[i % 3]);
    get().penaltyTick();
    vi.advanceTimersByTime(3000);
    get().penaltyTick();
  }
  expect(get().phase).toBe("after");
  return g;
}

describe("hand-played matches in the tournaments", () => {
  it("World Cup: the played score is the booked score, scorers are in the report, and the whole tournament can be played by hand", () => {
    const s = () => useTournamentStore.getState();
    s().begin(wcXi(), "Me");
    let matches = 0;
    while (s().phase !== "done" && matches < 12) {
      const g = playByHand(s as unknown as () => Store);
      const m = s().match!;
      // the 90-minute score of the report is exactly what happened on the pitch
      expect([m.report.goalsA, m.report.goalsB]).toEqual([g.score.A, g.score.B]);
      const goalMoments = m.report.moments.filter((x) => x.kind === "goal");
      expect(goalMoments.map((x) => (x.kind === "goal" ? x.scorerId : ""))).toEqual(
        [...g.goals].sort((a, b) => a.minute - b.minute).map((x) => x.scorerId),
      );
      matches += 1;
      s().continueTournament();
    }
    expect(s().phase).toBe("done");
    expect(s().play!.results).toHaveLength(104);
    expect(s().outcomes.length).toBe(matches);
  });

  it("leaving a hand-played match books nothing and returns to the hub", () => {
    const s = () => useTournamentStore.getState();
    s().begin(wcXi(), "Me");
    s().startArcade();
    expect(s().phase).toBe("arcade");
    s().arcadeAbort();
    expect(s().phase).toBe("hub");
    expect(s().outcomes).toHaveLength(0);
    expect(s().arcade).toBeNull();
    // a result that arrives with no match in progress is ignored
    s().arcadeFinished({ goals: [] });
    expect(s().phase).toBe("hub");
  });

  it("Champions League: whole seasons can be played by hand (two legs, extra time, shootouts included)", () => {
    const s = () => useUclTournamentStore.getState();
    s().begin(uclXi(), "Me");
    let matches = 0;
    while (s().phase !== "done" && matches < 30) {
      playByHand(s as unknown as () => Store);
      matches += 1;
      s().continueTournament();
    }
    expect(s().phase).toBe("done");
    expect(s().play!.results).toHaveLength(144);
    expect(matches).toBeGreaterThanOrEqual(8);
  });
});
