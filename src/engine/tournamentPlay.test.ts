import { describe, expect, it } from "vitest";
import type { Player, Squad } from "./types";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import worldcupData from "../data/competitions/worldcup.json";
import { pickBestXI, USER_TEAM_ID } from "./worldcup";
import {
  createPlayableTournament,
  currentFixture,
  groupStandings,
  playUserMatch,
  qualifiedTeamIds,
  userResults,
  type PlayState,
  type UserFixture,
  type UserOutcome,
} from "./tournamentPlay";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const GROUPS = worldcupData.groups as { id: string; teamIds: string[] }[];

function userXi() {
  const squad = SQUADS.find((s) => s.code === "ESP") ?? SQUADS[0];
  return pickBestXI(PLAYERS.filter((p) => squad.playerIds.includes(p.id)));
}

function start(seed: string): PlayState {
  return createPlayableTournament({ seed, xi: userXi(), userTeamName: "Me", squads: SQUADS, players: PLAYERS, groups: GROUPS });
}

type Policy = (fixture: UserFixture) => UserOutcome;
const win: UserOutcome = { goalsUser: 2, goalsOpp: 0, extraTime: false, shootout: null };
const lose: UserOutcome = { goalsUser: 0, goalsOpp: 1, extraTime: false, shootout: null };
const drawThenPens = (userWins: boolean): UserOutcome => ({
  goalsUser: 1,
  goalsOpp: 1,
  extraTime: true,
  shootout: userWins ? { user: 4, opp: 3 } : { user: 3, opp: 4 },
});

function playAll(state: PlayState, policy: Policy): { state: PlayState; fixtures: UserFixture[] } {
  const fixtures: UserFixture[] = [];
  let s = state;
  for (let i = 0; i < 20 && s.stage !== "done"; i++) {
    const fixture = currentFixture(s);
    if (!fixture) throw new Error(`no fixture in stage ${s.stage}`);
    fixtures.push(fixture);
    s = playUserMatch(s, policy(fixture));
  }
  return { state: s, fixtures };
}

describe("playable tournament", () => {
  it("starts in the user's group on matchday 1 against a team of the same group", () => {
    const s = start("t1");
    const fixture = currentFixture(s)!;
    expect(s.stage).toBe("group");
    expect(fixture.round).toBe("group");
    expect(fixture.matchday).toBe(1);
    expect(fixture.opponent.groupId).toBe(fixture.user.groupId);
    expect(fixture.opponent.isUser).toBe(false);
  });

  it("the user meets each of the three group opponents once", () => {
    const { fixtures } = playAll(start("t2"), () => win);
    const group = fixtures.filter((f) => f.round === "group");
    expect(group).toHaveLength(3);
    expect(new Set(group.map((f) => f.opponent.id)).size).toBe(3);
  });

  it("winning everything makes the user champion after exactly 8 matches (3 group + 5 knockout)", () => {
    const { state, fixtures } = playAll(start("t3"), () => win);
    expect(fixtures.map((f) => f.round)).toEqual(["group", "group", "group", "r32", "r16", "qf", "sf", "final"]);
    expect(state.stage).toBe("done");
    expect(state.finish).toBe("champion");
    expect(state.championId).toBe(USER_TEAM_ID);
    expect(state.results).toHaveLength(104); // 72 group + 32 knockout matches, every one played
    expect(userResults(state)).toHaveLength(8);
  });

  it("losing every group match ends the user's run at the group stage, and the rest is still played out", () => {
    const { state, fixtures } = playAll(start("t4"), () => lose);
    expect(fixtures).toHaveLength(3);
    expect(state.finish).toBe("group");
    expect(state.stage).toBe("done");
    expect(state.championId).toBeTruthy();
    expect(state.championId).not.toBe(USER_TEAM_ID);
    expect(state.results).toHaveLength(104);
    expect(qualifiedTeamIds(state).has(USER_TEAM_ID)).toBe(false);
  });

  it("a semi-final loss leads to the third-place match, and finishes as 'sf'", () => {
    const { state, fixtures } = playAll(start("t5"), (f) => (f.round === "sf" ? lose : win));
    expect(fixtures.map((f) => f.round).slice(-2)).toEqual(["sf", "thirdPlace"]);
    expect(state.finish).toBe("sf");
    expect(state.results).toHaveLength(104);
  });

  it("a knockout draw is decided by the penalty shootout the user played", () => {
    const { state } = playAll(start("t6"), (f) => (f.round === "r16" ? drawThenPens(false) : win));
    const last = userResults(state).at(-1)!;
    expect(last.round).toBe("r16");
    expect(last.wentToPenalties).toBe(true);
    expect(last.winnerId).not.toBe(USER_TEAM_ID);
    expect(state.finish).toBe("r16");
    const r16Win = playAll(start("t6"), (f) => (f.round === "r16" ? drawThenPens(true) : win)).state;
    expect(r16Win.winners[userResults(r16Win).find((r) => r.round === "r16")!.matchNumber!]).toBe(USER_TEAM_ID);
  });

  it("is deterministic: same seed and same user results give identical tournaments", () => {
    const a = playAll(start("same"), (f) => (f.matchday === 2 ? lose : win)).state;
    const b = playAll(start("same"), (f) => (f.matchday === 2 ? lose : win)).state;
    expect(a.results).toEqual(b.results);
    expect(a.championId).toBe(b.championId);
  });

  it("group tables are consistent: every team plays 3 games and 8 of the thirds plus 24 others advance", () => {
    const { state } = playAll(start("t7"), () => win);
    for (const g of state.groups) {
      const rows = groupStandings(state, g.id);
      expect(rows.every((r) => r.played === 3)).toBe(true);
      expect(rows.reduce((n, r) => n + r.won, 0)).toBe(rows.reduce((n, r) => n + r.lost, 0));
    }
    expect(qualifiedTeamIds(state).size).toBe(32);
  });

  it("knockout pairings feed correctly: every later match is between the winners of its feeder matches", () => {
    const { state } = playAll(start("t8"), () => win);
    expect(state.pairings[104]).toEqual([state.winners[101], state.winners[102]]);
    expect(state.pairings[101]).toEqual([state.winners[97], state.winners[98]]);
    expect(state.pairings[103]).toEqual([state.losers[101], state.losers[102]]);
    expect(state.winners[104]).toBe(USER_TEAM_ID);
  });
});
