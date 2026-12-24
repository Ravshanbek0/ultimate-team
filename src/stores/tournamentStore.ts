import { create } from "zustand";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import worldcupData from "../data/competitions/worldcup.json";
import type { Player, Squad } from "../engine/types";
import type { XIEntry } from "../engine/strength";
import { hashSeed } from "../engine/rng";
import type { Tactic } from "../engine/config";
import { simulateDuel, type DuelReport } from "../engine/duel";
import { playExtraTime, type ExtraTimeResult } from "../engine/extraTime";
import {
  replayShootout,
  type PenaltyDir,
  type PenaltyEvent,
  type ShootoutState,
} from "../engine/penalty";
import { soloKickEvents } from "../engine/penaltySolo";
import {
  createPlayableTournament,
  currentFixture,
  playUserMatch,
  type PlayState,
  type UserFixture,
  type UserOutcome,
} from "../engine/tournamentPlay";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const GROUPS = worldcupData.groups as { id: string; teamIds: string[] }[];

/** The user is always side A in the match report (a World Cup match is on neutral ground). */
export const USER_SIDE = "A" as const;

export type TournamentPhase = "hub" | "live" | "shootout" | "after" | "done";

export interface ActiveMatch {
  fixture: UserFixture;
  /** Numeric seed of this match (drives the score, extra time and the shootout rolls). */
  seed: number;
  tactic: Tactic;
  xiUser: XIEntry[];
  xiOpp: XIEntry[];
  /** The 90-minute report: score, scorers, stats, ratings and the explanation. */
  report: DuelReport;
  /** Extra time, only for a knockout match that was level after 90 minutes. */
  extra: ExtraTimeResult | null;
  /** Totals after extra time (a shootout is not counted). */
  goalsUser: number;
  goalsOpp: number;
  needsShootout: boolean;
  /** Final shootout score once it has been played. */
  shootoutScore: { user: number; opp: number } | null;
}

interface TournamentState {
  play: PlayState | null;
  userXi: XIEntry[];
  userName: string;
  /** Which mode the XI came from, so "see the report" goes back to the right results page. */
  mode: "draft" | "budget";
  phase: TournamentPhase;
  tactic: Tactic;
  match: ActiveMatch | null;
  shootoutEvents: PenaltyEvent[];
  shootout: ShootoutState | null;
  penaltyPick: { kick: number; dir: PenaltyDir } | null;

  /** Starts a fresh tournament for this XI. */
  begin: (xi: XIEntry[], userName: string, mode?: "draft" | "budget") => void;
  setTactic: (tactic: Tactic) => void;
  kickOff: () => void;
  /** The live broadcast is over (or was skipped). */
  liveFinished: () => void;
  pickPenalty: (dir: PenaltyDir) => void;
  penaltyTick: () => void;
  /** Leaves the post-match screen: on to the next match, or to the end screen. */
  continueTournament: () => void;
  reset: () => void;
}

function newSeed(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random()}`;
}

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const initial = {
  play: null,
  userXi: [] as XIEntry[],
  userName: "",
  mode: "draft" as "draft" | "budget",
  phase: "hub" as TournamentPhase,
  tactic: "balanced" as Tactic,
  match: null,
  shootoutEvents: [] as PenaltyEvent[],
  shootout: null,
  penaltyPick: null,
};

/** When the finished shootout was first seen, so its last kick stays on screen for a moment. */
let finishSeenAt = 0;
const SHOOTOUT_RESULT_PAUSE_MS = 2500;

export const useTournamentStore = create<TournamentState>((set, get) => {
  /** Books the finished match into the tournament and shows the post-match screen. */
  const finalize = (match: ActiveMatch) => {
    const { play } = get();
    if (!play) return;
    const outcome: UserOutcome = {
      goalsUser: match.goalsUser,
      goalsOpp: match.goalsOpp,
      extraTime: match.extra !== null,
      shootout: match.shootoutScore,
    };
    set({ play: playUserMatch(play, outcome), match, phase: "after" });
  };

  return {
    ...initial,

    begin: (xi, userName, mode = "draft") => {
      const play = createPlayableTournament({
        seed: newSeed(),
        xi,
        userTeamName: userName,
        squads: SQUADS,
        players: PLAYERS,
        groups: GROUPS,
      });
      set({ ...initial, play, userXi: xi, userName, mode });
    },

    setTactic: (tactic) => set({ tactic }),

    kickOff: () => {
      const { play, userXi, tactic } = get();
      if (!play) return;
      const fixture = currentFixture(play);
      if (!fixture) return;
      const seed = hashSeed(`${play.seed}#match${play.results.length}`);
      const xiOpp = fixture.opponent.xi;
      const report = simulateDuel(seed, userXi, xiOpp, { tactics: { A: tactic } });
      const level = report.goalsA === report.goalsB;
      const extra = fixture.knockout && level ? playExtraTime(seed, report, userXi, xiOpp) : null;
      const goalsUser = report.goalsA + (extra?.goalsA ?? 0);
      const goalsOpp = report.goalsB + (extra?.goalsB ?? 0);
      const match: ActiveMatch = {
        fixture,
        seed,
        tactic,
        xiUser: userXi,
        xiOpp,
        report,
        extra,
        goalsUser,
        goalsOpp,
        needsShootout: fixture.knockout && goalsUser === goalsOpp,
        shootoutScore: null,
      };
      finishSeenAt = 0;
      set({ match, phase: "live", shootoutEvents: [], shootout: null, penaltyPick: null });
    },

    liveFinished: () => {
      const { match, phase } = get();
      if (!match || phase !== "live") return;
      if (!match.needsShootout) {
        finalize(match);
        return;
      }
      const events: PenaltyEvent[] = [{ side: USER_SIDE, type: "start", at: Date.now() }];
      set({
        phase: "shootout",
        shootoutEvents: events,
        shootout: replayShootout(match.seed, match.xiUser, match.xiOpp, events),
        penaltyPick: null,
      });
    },

    pickPenalty: (dir) => {
      const { match, shootout, shootoutEvents, penaltyPick, phase } = get();
      const current = shootout?.current;
      if (!match || phase !== "shootout" || !shootout || !current || current.phase !== "commit") return;
      if (penaltyPick?.kick === current.index) return;
      const events = [...shootoutEvents, ...soloKickEvents(match.seed, current.index, USER_SIDE, dir, randomSalt(), Date.now())];
      const next = replayShootout(match.seed, match.xiUser, match.xiOpp, events);
      set({ shootoutEvents: events, shootout: next, penaltyPick: { kick: current.index, dir } });
    },

    penaltyTick: () => {
      const { match, shootout, shootoutEvents, phase } = get();
      if (!match || phase !== "shootout" || !shootout) return;
      if (shootout.status === "finished") {
        // Keep the last kick on screen for a moment, then close the match.
        if (finishSeenAt === 0) finishSeenAt = Date.now();
        if (Date.now() - finishSeenAt < SHOOTOUT_RESULT_PAUSE_MS) return;
        finishSeenAt = 0;
        const score = { user: shootout.score[USER_SIDE], opp: shootout.score.B };
        finalize({ ...match, shootoutScore: score });
        return;
      }
      const current = shootout.current;
      if (!current || Date.now() < current.deadline) return;
      // The player did not choose in time: the kick is settled with automatic picks.
      const events = [
        ...shootoutEvents,
        { side: USER_SIDE, type: "timeout" as const, kick: current.index, phase: current.phase, at: Date.now() },
      ];
      set({ shootoutEvents: events, shootout: replayShootout(match.seed, match.xiUser, match.xiOpp, events), penaltyPick: null });
    },

    continueTournament: () => {
      const { play } = get();
      if (!play) return;
      set({ phase: play.stage === "done" ? "done" : "hub" });
    },

    reset: () => set({ ...initial }),
  };
});
