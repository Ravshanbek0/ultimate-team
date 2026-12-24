import { describe, expect, it } from "vitest";
import players from "../data/ucl/players.json";
import squads from "../data/ucl/squads.json";
import uclData from "../data/competitions/ucl.json";
import type { Player, Squad } from "./types";
import { createRng } from "./rng";
import { pickBestXI } from "./worldcup";
import { drawLeaguePhase, playLegGoals } from "./ucl";
import { UCL_USER_ID } from "./uclMonteCarlo";
import {
  UCL_MATCHDAYS,
  createPlayableUcl,
  currentFixture,
  leagueTable,
  playUserMatch,
  scheduleMatchdays,
  userFinish,
  userMatches,
  type UclPlayState,
  type UclUserOutcome,
} from "./uclPlay";

const PLAYERS = players as Player[];
const SQUADS = squads as Squad[];
const POTS = uclData.pots as Record<string, string[]>;
const byId = new Map(PLAYERS.map((p) => [p.id, p]));
const xiOf = (squadId: string) => pickBestXI(SQUADS.find((s) => s.id === squadId)!.playerIds.map((id) => byId.get(id)!));

const start = (seed: string, club = "real-madrid-ucl", replaced = "sabah-ucl") =>
  createPlayableUcl({ seed, xi: xiOf(club), userTeamName: "Me", squads: SQUADS, players: PLAYERS, pots: POTS, replacedTeamId: replaced });

/** A bot that plays the user's matches with the plain match model (a level tie goes to a coin-flip shootout). */
function botOutcome(state: UclPlayState, n: number): UclUserOutcome {
  const f = currentFixture(state)!;
  const rng = createRng(`${state.seed}#bot${n}`);
  const [h, a] = playLegGoals(rng, f.home === "opp" ? f.opponent : f.user, f.home === "opp" ? f.user : f.opponent);
  let goalsUser = f.home === "opp" ? a : h;
  let goalsOpp = f.home === "opp" ? h : a;
  let extraTime = false;
  let shootout: UclUserOutcome["shootout"] = null;
  if (f.decider && goalsUser + (f.prior?.user ?? 0) === goalsOpp + (f.prior?.opp ?? 0)) {
    extraTime = true;
    const etRoll = rng();
    if (etRoll < 0.5) goalsUser += 1;
    else if (etRoll < 0.75) goalsOpp += 1;
    if (goalsUser + (f.prior?.user ?? 0) === goalsOpp + (f.prior?.opp ?? 0)) {
      shootout = rng() < 0.5 ? { user: 4, opp: 3 } : { user: 3, opp: 5 };
    }
  }
  return { goalsUser, goalsOpp, extraTime, shootout };
}

function playSeason(seed: string, club?: string): { state: UclPlayState; played: number } {
  let state = start(seed, club);
  let n = 0;
  while (state.stage !== "done") {
    const before = state;
    state = playUserMatch(state, botOutcome(state, n++));
    expect(state).not.toBe(before);
    if (n > 40) throw new Error("season did not end");
  }
  return { state, played: n };
}

describe("league-phase schedule", () => {
  it("has 8 days, 144 matches, one user match per day, and every club plays once a day (60 seeds)", () => {
    let perfect = 0;
    for (let i = 0; i < 60; i++) {
      const state = start(`sch${i}`);
      expect(state.matchdays).toHaveLength(UCL_MATCHDAYS);
      expect(state.matchdays.flat()).toHaveLength(144);
      for (const day of state.matchdays) {
        expect(day.filter((f) => f.homeId === UCL_USER_ID || f.awayId === UCL_USER_ID)).toHaveLength(1);
      }
      const clean = state.matchdays.every((day) => {
        const ids = day.flatMap((f) => [f.homeId, f.awayId]);
        return new Set(ids).size === ids.length;
      });
      if (clean) perfect++;
    }
    expect(perfect).toBe(60);
  });

  it("keeps the drawn fixtures: 8 different opponents per club, 4 home and 4 away", () => {
    const state = start("fx");
    const games = state.matchdays.flat();
    for (const team of state.teams) {
      const mine = games.filter((f) => f.homeId === team.id || f.awayId === team.id);
      expect(mine).toHaveLength(8);
      expect(mine.filter((f) => f.homeId === team.id)).toHaveLength(4);
      expect(new Set(mine.map((f) => (f.homeId === team.id ? f.awayId : f.homeId))).size).toBe(8);
    }
    const fixtures = drawLeaguePhase(createRng("x"), state.teams);
    expect(scheduleMatchdays(createRng("y"), fixtures).flat()).toHaveLength(144);
  });
});

describe("a playable Champions League season", () => {
  it("plays out: 8 league matches, full table, a champion, and a finish for the user", () => {
    const { state, played } = playSeason("season-a");
    expect(state.stage).toBe("done");
    expect(state.results).toHaveLength(144);
    const table = leagueTable(state);
    expect(table).toHaveLength(36);
    for (const row of table) expect(row.played).toBe(8);
    expect(state.ties.filter((t) => t.round === "playoff")).toHaveLength(8);
    expect(state.ties.filter((t) => t.round === "r16")).toHaveLength(8);
    expect(state.ties.filter((t) => t.round === "qf")).toHaveLength(4);
    expect(state.ties.filter((t) => t.round === "sf")).toHaveLength(2);
    expect(state.ties.filter((t) => t.round === "final")).toHaveLength(1);
    expect(state.ties.every((t) => t.winnerId !== null)).toBe(true);
    expect(state.championId).toBe(state.ties.find((t) => t.round === "final")!.winnerId);
    expect(state.finish).not.toBeNull();
    expect(userMatches(state)).toHaveLength(played);
    expect(played).toBeGreaterThanOrEqual(8);
  });

  it("is deterministic from the seed and the user's results", () => {
    const a = playSeason("same").state;
    const b = playSeason("same").state;
    expect(a.championId).toBe(b.championId);
    expect(a.ties.map((t) => t.winnerId)).toEqual(b.ties.map((t) => t.winnerId));
    expect(leagueTable(a).map((r) => r.teamId)).toEqual(leagueTable(b).map((r) => r.teamId));
  });

  it("two-legged ties: aggregate decides, a level one goes on to penalties with a shootout score", () => {
    for (let i = 0; i < 12; i++) {
      const { state } = playSeason(`agg${i}`);
      for (const tie of state.ties) {
        const a = tie.legs.reduce((s, l) => s + (l.homeId === tie.teamA ? l.homeGoals : l.awayGoals), 0);
        const b = tie.legs.reduce((s, l) => s + (l.homeId === tie.teamB ? l.homeGoals : l.awayGoals), 0);
        expect(tie.legs).toHaveLength(tie.round === "final" ? 1 : 2);
        if (a !== b) expect(tie.winnerId).toBe(a > b ? tie.teamA : tie.teamB);
        else {
          expect(tie.penalties).toBe(true);
          expect(tie.shootout).not.toBeNull();
          const so = tie.shootout!;
          expect(tie.winnerId).toBe(so.a > so.b ? tie.teamA : tie.teamB);
        }
      }
    }
  });

  it("serves the user a league match each day with home/away, then knockout legs in order", () => {
    let state = start("order", "psg-ucl");
    const seen: string[] = [];
    let n = 0;
    while (state.stage !== "done") {
      const f = currentFixture(state)!;
      expect(f).not.toBeNull();
      seen.push(`${f.round}${f.leg ?? ""}`);
      state = playUserMatch(state, botOutcome(state, n++));
    }
    expect(seen.slice(0, 8).every((s) => s === "league")).toBe(true);
    const ko = seen.slice(8);
    // each two-legged round shows leg 1 then leg 2; the final has a single match
    for (let i = 0; i < ko.length; i++) {
      if (ko[i].endsWith("1")) expect(ko[i + 1]).toBe(ko[i].slice(0, -1) + "2");
    }
    if (ko.length) expect(ko.at(-1) === "final" || ko.at(-1)!.endsWith("2")).toBe(true);
  });

  it("a user who finishes in the top 8 skips the play-off; one who finishes below 24 is out at once", () => {
    let top8 = 0;
    let out = 0;
    for (let i = 0; i < 24 && (top8 === 0 || out === 0); i++) {
      for (const club of ["real-madrid-ucl", "viking-ucl"]) {
        let state = start(`skip${i}`, club);
        for (let n = 0; n < UCL_MATCHDAYS; n++) state = playUserMatch(state, botOutcome(state, n));
        const pos = leagueTable(state).findIndex((r) => r.teamId === UCL_USER_ID) + 1;
        if (pos <= 8) {
          top8++;
          expect(state.ties.some((t) => t.round === "playoff" && t.involvesUser)).toBe(false);
          expect(currentFixture(state)?.round).toBe("r16");
          expect(currentFixture(state)?.leg).toBe(1);
        } else if (pos > 24) {
          out++;
          expect(state.stage).toBe("done");
          expect(userFinish(state)).toBe("league");
          expect(currentFixture(state)).toBeNull();
          expect(state.championId).not.toBeNull();
        }
      }
    }
    expect(top8).toBeGreaterThan(0);
    expect(out).toBeGreaterThan(0);
  });

  it("the second leg is hosted by the first leg's visitor and knows the first leg's score", () => {
    let state = start("legs", "real-madrid-ucl");
    for (let n = 0; n < UCL_MATCHDAYS; n++) state = playUserMatch(state, botOutcome(state, n));
    const first = currentFixture(state)!;
    expect(first.leg).toBe(1);
    state = playUserMatch(state, { goalsUser: 2, goalsOpp: 1, extraTime: false, shootout: null });
    const second = currentFixture(state)!;
    expect(second.leg).toBe(2);
    expect(second.round).toBe(first.round);
    expect(second.opponent.id).toBe(first.opponent.id);
    expect(second.home).toBe(first.home === "user" ? "opp" : "user");
    expect(second.prior).toEqual({ user: 2, opp: 1 });
    expect(second.decider).toBe(true);
  });
});
