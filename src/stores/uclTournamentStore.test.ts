import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playersData from "../data/ucl/players.json";
import squadsData from "../data/ucl/squads.json";
import type { Player, Squad } from "../engine/types";
import { pickBestXI } from "../engine/worldcup";
import { PENALTY_DIRS } from "../engine/penalty";
import { leagueTable } from "../engine/uclPlay";
import { useUclTournamentStore } from "./uclTournamentStore";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];

function xi(squadId = "arsenal-ucl") {
  const squad = SQUADS.find((s) => s.id === squadId)!;
  return pickBestXI(PLAYERS.filter((p) => squad.playerIds.includes(p.id)));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
  useUclTournamentStore.getState().reset();
});
afterEach(() => vi.useRealTimers());

const s = () => useUclTournamentStore.getState();

/** Plays one whole match the way the UI would, including the shootout if there is one. */
function playMatch() {
  s().kickOff();
  expect(s().phase).toBe("live");
  s().liveFinished();
  if (s().phase === "shootout") {
    for (let i = 0; i < 60 && s().shootout?.status !== "finished"; i++) s().pickPenalty(PENALTY_DIRS[i % 3]);
    expect(s().shootout?.status).toBe("finished");
    s().penaltyTick();
    vi.advanceTimersByTime(3000);
    s().penaltyTick();
  }
  expect(s().phase).toBe("after");
}

describe("Champions League tournament store", () => {
  it("plays a whole season match by match until it is over", () => {
    s().begin(xi(), "Me");
    expect(s().phase).toBe("hub");
    let matches = 0;
    while (s().phase !== "done" && matches < 30) {
      s().setTactic(matches % 2 === 0 ? "attacking" : "balanced");
      playMatch();
      matches += 1;
      s().continueTournament();
    }
    expect(s().phase).toBe("done");
    const play = s().play!;
    expect(play.finish).toBeTruthy();
    expect(play.results).toHaveLength(144);
    expect(leagueTable(play)).toHaveLength(36);
    expect(play.championId).toBeTruthy();
    expect(matches).toBeGreaterThanOrEqual(8);
  });

  it("only the deciding match of a tie can go to extra time, and a level tie gets a shootout the player takes part in", () => {
    let sawExtra = false;
    let sawShootout = false;
    for (let run = 0; run < 40 && !(sawExtra && sawShootout); run++) {
      s().begin(xi(), "Me");
      for (let i = 0; i < 30 && s().phase !== "done"; i++) {
        playMatch();
        const m = s().match!;
        if (!m.fixture.decider) expect(m.extra).toBeNull();
        if (m.extra) sawExtra = true;
        if (m.shootoutScore) {
          sawShootout = true;
          expect(m.shootoutScore.user).not.toBe(m.shootoutScore.opp);
        }
        s().continueTournament();
      }
    }
    expect(sawExtra).toBe(true);
    expect(sawShootout).toBe(true);
  });
});
