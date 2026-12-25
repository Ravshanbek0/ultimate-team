import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import uclPlayersData from "../data/ucl/players.json";
import uclSquadsData from "../data/ucl/squads.json";
import type { Player, Squad } from "../engine/types";
import { rearrange, swapSlots } from "../engine/lineup";
import { currentFixture } from "../engine/tournamentPlay";
import { useTournamentStore } from "./tournamentStore";
import { useUclTournamentStore } from "./uclTournamentStore";
import { useDraftStore, assignmentsOfXi } from "./draftStore";
import { useBudgetStore } from "./budgetStore";
import { pickBestXI } from "../engine/worldcup";

const wcSquad = (squadsData as Squad[])[0];
const wcPlayers = (playersData as Player[]).filter((p) => wcSquad.playerIds.includes(p.id));
const uclSquad = (uclSquadsData as Squad[]).find((q) => q.id === "arsenal-ucl")!;
const uclPlayers = (uclPlayersData as Player[]).filter((p) => uclSquad.playerIds.includes(p.id));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
  useTournamentStore.getState().reset();
  useUclTournamentStore.getState().reset();
});
afterEach(() => vi.useRealTimers());

describe("re-forming the lineup between matches", () => {
  it("World Cup: another formation and swapped players change the XI used for the next match, not the results already played", () => {
    const s = () => useTournamentStore.getState();
    s().begin(pickBestXI(wcPlayers), "Me", "draft", "4-3-3");
    s().kickOff();
    s().liveFinished();
    s().continueTournament();
    expect(s().phase).toBe("hub");
    const before = s().play!;
    const fixtureBefore = currentFixture(before)!;

    const next = swapSlots(rearrange(s().userXi.map((e) => e.player), "4-4-2"), "CB1", "RB");
    s().setLineup(next, "4-4-2");

    expect(s().userFormation).toBe("4-4-2");
    expect(s().userXi).toBe(next);
    // same tournament: results already played and the next opponent are untouched
    expect(s().play!.results).toHaveLength(before.results.length);
    expect(s().play!.results.map((r) => [r.goalsA, r.goalsB])).toEqual(before.results.map((r) => [r.goalsA, r.goalsB]));
    expect(currentFixture(s().play!)!.opponent.id).toBe(fixtureBefore.opponent.id);
    // and the next match is played with the new XI
    s().kickOff();
    expect(s().match!.xiUser).toBe(next);
  });

  it("World Cup: refuses a change while a match is on, and an XI that is not eleven players", () => {
    const s = () => useTournamentStore.getState();
    const start = pickBestXI(wcPlayers);
    s().begin(start, "Me", "draft", "4-3-3");
    s().setLineup(start.slice(0, 10), "4-3-3");
    expect(s().userXi).toBe(start);
    s().kickOff();
    s().setLineup(rearrange(start.map((e) => e.player), "5-3-2"), "5-3-2");
    expect(s().userXi).toBe(start);
    expect(s().userFormation).toBe("4-3-3");
  });

  it("Champions League: same rules", () => {
    const s = () => useUclTournamentStore.getState();
    s().begin(pickBestXI(uclPlayers), "Me", "4-3-3");
    s().kickOff();
    s().liveFinished();
    s().continueTournament();
    const before = s().play!;
    const next = rearrange(s().userXi.map((e) => e.player), "3-5-2");
    s().setLineup(next, "3-5-2");
    expect(s().userFormation).toBe("3-5-2");
    expect(s().play!.stage).toBe(before.stage);
  });
});

describe("re-forming a finished draft or budget XI", () => {
  it("keeps the same eleven players in the new formation's slots", () => {
    const xi = pickBestXI(wcPlayers);
    const next = rearrange(xi.map((e) => e.player), "5-3-2");
    for (const store of [useDraftStore, useBudgetStore]) {
      store.getState().setLineup("5-3-2", assignmentsOfXi(next));
      const { formation, slots, assignments } = store.getState();
      expect(formation).toBe("5-3-2");
      expect(slots.map((q) => q.id)).toEqual(next.map((e) => e.slot.id));
      expect(new Set(Object.values(assignments))).toEqual(new Set(xi.map((e) => e.player.id)));
      expect(Object.values(assignments).every(Boolean)).toBe(true);
    }
  });
});
