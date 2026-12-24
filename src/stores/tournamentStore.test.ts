import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import type { Player, Squad } from "../engine/types";
import { pickBestXI } from "../engine/worldcup";
import { PENALTY_DIRS } from "../engine/penalty";
import { useTournamentStore } from "./tournamentStore";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];

function xi() {
  const squad = SQUADS[0];
  return pickBestXI(PLAYERS.filter((p) => squad.playerIds.includes(p.id)));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));
  useTournamentStore.getState().reset();
});
afterEach(() => vi.useRealTimers());

/** Plays one whole match the way the UI would, including the shootout if there is one. */
function playMatch() {
  const s = () => useTournamentStore.getState();
  s().kickOff();
  expect(s().phase).toBe("live");
  s().liveFinished();
  if (s().phase === "shootout") {
    for (let i = 0; i < 60 && s().shootout?.status !== "finished"; i++) {
      s().pickPenalty(PENALTY_DIRS[i % 3]);
    }
    expect(s().shootout?.status).toBe("finished");
    s().penaltyTick(); // first sight of the result
    vi.advanceTimersByTime(3000);
    s().penaltyTick(); // pause over: the match is booked
  }
  expect(s().phase).toBe("after");
}

describe("tournament store", () => {
  it("plays the whole tournament match by match until it is over", () => {
    const s = () => useTournamentStore.getState();
    s().begin(xi(), "Me");
    expect(s().phase).toBe("hub");
    let matches = 0;
    while (s().phase !== "done" && matches < 12) {
      s().setTactic(matches % 2 === 0 ? "attacking" : "balanced");
      playMatch();
      matches += 1;
      s().continueTournament();
    }
    expect(s().phase).toBe("done");
    expect(s().play!.finish).toBeTruthy();
    expect(s().play!.results).toHaveLength(104);
    expect(matches).toBeGreaterThanOrEqual(3);
    expect(matches).toBeLessThanOrEqual(8);
  });

  it("a knockout match level after 90 minutes gets extra time, and a still-level one a shootout the player takes part in", () => {
    const s = () => useTournamentStore.getState();
    let sawExtra = false;
    let sawShootout = false;
    for (let run = 0; run < 25 && !(sawExtra && sawShootout); run++) {
      s().begin(xi(), "Me");
      for (let i = 0; i < 12 && s().phase !== "done"; i++) {
        playMatch();
        const m = s().match!;
        if (m.extra) sawExtra = true;
        if (m.shootoutScore) {
          sawShootout = true;
          expect(m.goalsUser).toBe(m.goalsOpp);
          expect(m.shootoutScore.user).not.toBe(m.shootoutScore.opp);
        }
        if (!m.fixture.knockout) expect(m.extra).toBeNull();
        s().continueTournament();
      }
    }
    expect(sawExtra).toBe(true);
    expect(sawShootout).toBe(true);
  });

  it("an unanswered penalty kick is settled automatically once its time is up", () => {
    const s = () => useTournamentStore.getState();
    for (let run = 0; run < 40; run++) {
      s().begin(xi(), "Me");
      for (let i = 0; i < 12 && s().phase !== "done"; i++) {
        s().kickOff();
        s().liveFinished();
        if (s().phase === "shootout") {
          expect(s().shootout?.kicks).toHaveLength(0);
          s().penaltyTick();
          expect(s().shootout?.kicks).toHaveLength(0); // still within the time limit
          vi.advanceTimersByTime(16_000);
          s().penaltyTick();
          expect(s().shootout?.kicks.length).toBeGreaterThanOrEqual(1);
          expect(s().shootout?.kicks[0].shotAuto || s().shootout?.kicks[0].diveAuto).toBe(true);
          return;
        }
        s().continueTournament();
        if (s().phase === "after") s().continueTournament();
      }
    }
    throw new Error("no shootout occurred in 40 tournaments");
  });
});
