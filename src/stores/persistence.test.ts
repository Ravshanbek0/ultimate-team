import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import uclPlayersData from "../data/ucl/players.json";
import uclSquadsData from "../data/ucl/squads.json";
import type { Player, Squad } from "../engine/types";
import { pickBestXI } from "../engine/worldcup";

/** A fake localStorage that survives `vi.resetModules()`, like a real one survives a page reload. */
let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
  vi.resetModules();
});
afterEach(() => vi.unstubAllGlobals());

/** "Reloads the page": fresh module instances that read whatever is saved. */
async function reload() {
  vi.resetModules();
  return {
    draft: (await import("./draftStore")).useDraftStore,
    budget: (await import("./budgetStore")).useBudgetStore,
    wc: (await import("./tournamentStore")).useTournamentStore,
    ucl: (await import("./uclTournamentStore")).useUclTournamentStore,
  };
}

describe("a game in progress survives a page reload", () => {
  it("draft: formation, competition, picked players, the spun squad and the free re-spin", async () => {
    const { draft } = await reload();
    const d = () => draft.getState();
    d().setCompetition("ucl");
    d().setFormation("4-4-2");
    d().spin();
    const first = d().currentSpin!;
    const offer = (await import("../engine/draftTiers")).buildOffer(
      first.squad.playerIds.map((id) => (uclPlayersData as Player[]).find((p) => p.id === id)!),
      first.slot.position,
      new Set(),
    );
    d().pickPlayer(offer[0].id);
    d().spin();
    d().respin();
    const before = d();

    const { draft: after } = await reload();
    const a = after.getState();
    expect(a.competition).toBe("ucl");
    expect(a.formation).toBe("4-4-2");
    expect(a.assignments).toEqual(before.assignments);
    expect(a.currentSpin?.squad.id).toBe(before.currentSpin?.squad.id);
    expect(a.currentSpin?.slot.id).toBe(before.currentSpin?.slot.id);
    expect(a.currentSpin?.tier).toBe(before.currentSpin?.tier);
    expect(a.freeRespinsLeft).toBe(0);
    expect(a.slots).toHaveLength(11);
  });

  it("budget: formation and bought players", async () => {
    const { budget } = await reload();
    const b = () => budget.getState();
    b().setFormation("3-5-2");
    const cheap = (playersData as Player[]).filter((p) => p.positions[0] === "GK").sort((x, y) => x.rating - y.rating)[0];
    b().selectSlot("GK");
    b().buyPlayer(cheap.id);
    expect(b().assignments.GK).toBe(cheap.id);

    const { budget: after } = await reload();
    expect(after.getState().formation).toBe("3-5-2");
    expect(after.getState().assignments.GK).toBe(cheap.id);
  });

  it("World Cup tournament: the same group, results and next fixture", async () => {
    const { wc } = await reload();
    const players = playersData as Player[];
    const squad = (squadsData as Squad[])[0];
    const xi = pickBestXI(players.filter((p) => squad.playerIds.includes(p.id)));
    const s = () => wc.getState();
    s().begin(xi, "Me");
    s().setTactic("attacking");
    for (let i = 0; i < 2; i++) {
      s().kickOff();
      s().liveFinished();
      expect(s().phase).toBe("after");
      s().continueTournament();
    }
    const before = s().play!;

    const { wc: after } = await reload();
    const a = after.getState();
    expect(a.play).not.toBeNull();
    expect(a.phase).toBe("hub");
    expect(a.tactic).toBe("attacking");
    expect(a.userXi.map((e) => e.player.id)).toEqual(xi.map((e) => e.player.id));
    expect(a.play!.stage).toBe(before.stage);
    expect(a.play!.matchday).toBe(before.matchday);
    expect(a.play!.results).toEqual(before.results);
  });

  it("World Cup tournament: a lineup changed between matches is what comes back, with the same results", async () => {
    const { wc } = await reload();
    const { rearrange, swapSlots } = await import("../engine/lineup");
    const players = playersData as Player[];
    const squad = (squadsData as Squad[])[0];
    const xi = pickBestXI(players.filter((p) => squad.playerIds.includes(p.id)));
    const s = () => wc.getState();
    s().begin(xi, "Me", "draft", "4-3-3");
    s().kickOff();
    s().liveFinished();
    s().continueTournament();
    const next = swapSlots(rearrange(xi.map((e) => e.player), "5-3-2"), "CB1", "RWB");
    s().setLineup(next, "5-3-2");
    const before = s().play!;

    const { wc: after } = await reload();
    const a = after.getState();
    expect(a.userFormation).toBe("5-3-2");
    expect(a.userXi.map((e) => [e.slot.id, e.player.id])).toEqual(next.map((e) => [e.slot.id, e.player.id]));
    expect(a.play!.results).toEqual(before.results);
    expect(a.phase).toBe("hub");
  });

  it("Champions League season: the same table, ties and next fixture", async () => {
    const { ucl } = await reload();
    const players = uclPlayersData as Player[];
    const squad = (uclSquadsData as Squad[]).find((q) => q.id === "arsenal-ucl")!;
    const xi = pickBestXI(players.filter((p) => squad.playerIds.includes(p.id)));
    const s = () => ucl.getState();
    s().begin(xi, "Me");
    for (let i = 0; i < 9; i++) {
      s().kickOff();
      s().liveFinished();
      if (s().phase === "shootout") break;
      s().continueTournament();
      if (s().phase === "done") break;
    }
    const before = s().play!;
    if (s().phase !== "hub" && s().phase !== "done") return; // stopped inside a shootout: nothing to compare

    const { ucl: after } = await reload();
    const a = after.getState();
    expect(a.play).not.toBeNull();
    expect(a.play!.stage).toBe(before.stage);
    expect(a.play!.matchday).toBe(before.matchday);
    expect(a.play!.results).toEqual(before.results);
    expect(a.play!.ties).toEqual(before.ties);
    expect(a.outcomes).toEqual(s().outcomes);
  });

  it("garbage or outdated saves are ignored and the game starts fresh", async () => {
    storage.set("ultimate-xi.draft.v1", "{not json");
    storage.set("ultimate-xi.budget.v1", JSON.stringify({ formation: "9-9-9", assignments: {} }));
    storage.set("ultimate-xi.tournament.v1", JSON.stringify({ seed: "x", xi: [{ slot: { id: "GK", position: "GK" }, playerId: "nobody" }], outcomes: [] }));
    storage.set("ultimate-xi.uclTournament.v1", JSON.stringify({ seed: 5 }));
    const { draft, budget, wc, ucl } = await reload();
    expect(draft.getState().competition).toBe("worldcup");
    expect(Object.values(draft.getState().assignments).every((v) => v === null)).toBe(true);
    expect(Object.values(budget.getState().assignments).every((v) => v === null)).toBe(true);
    expect(wc.getState().play).toBeNull();
    expect(ucl.getState().play).toBeNull();
  });

  it("a saved draft player that no longer exists is dropped, the rest is kept", async () => {
    const real = (playersData as Player[])[0].id;
    storage.set(
      "ultimate-xi.draft.v1",
      JSON.stringify({ competition: "worldcup", formation: "4-3-3", assignments: { GK: real, ST: "ghost-player" }, spin: null, freeRespinsLeft: 1, noEliteStreak: 0 }),
    );
    const { draft } = await reload();
    expect(draft.getState().assignments.GK).toBe(real);
    expect(draft.getState().assignments.ST).toBeNull();
  });
});
