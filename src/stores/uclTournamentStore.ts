import { create } from "zustand";
import uclPlayersData from "../data/ucl/players.json";
import uclSquadsData from "../data/ucl/squads.json";
import uclData from "../data/competitions/ucl.json";
import type { Player, Squad } from "../engine/types";
import type { XIEntry } from "../engine/strength";
import { hashSeed } from "../engine/rng";
import type { Tactic } from "../engine/config";
import { simulateDuel, type DuelReport } from "../engine/duel";
import { playExtraTime, type ExtraTimeResult } from "../engine/extraTime";
import { replayShootout, type PenaltyDir, type PenaltyEvent, type ShootoutState } from "../engine/penalty";
import { soloKickEvents } from "../engine/penaltySolo";
import {
  createPlayableUcl,
  currentFixture,
  playUserMatch,
  userMatches,
  type UclPlayState,
  type UclUserFixture,
  type UclUserOutcome,
} from "../engine/uclPlay";

const PLAYERS = uclPlayersData as Player[];
const SQUADS = uclSquadsData as Squad[];
const POTS = uclData.pots as Record<string, string[]>;

/** The user is always side A in the match report. */
export const UCL_USER_SIDE = "A" as const;

export type UclTournamentPhase = "hub" | "live" | "shootout" | "after" | "done";

export interface UclActiveMatch {
  fixture: UclUserFixture;
  seed: number;
  tactic: Tactic;
  xiUser: XIEntry[];
  xiOpp: XIEntry[];
  /** The 90-minute report: score, scorers, stats, ratings and the explanation. */
  report: DuelReport;
  /** Extra time, only for the deciding match of a tie that was level on aggregate after 90 minutes. */
  extra: ExtraTimeResult | null;
  /** Goals of this match after extra time (a shootout is not counted). */
  goalsUser: number;
  goalsOpp: number;
  needsShootout: boolean;
  shootoutScore: { user: number; opp: number } | null;
}

interface UclTournamentState {
  play: UclPlayState | null;
  userXi: XIEntry[];
  userName: string;
  phase: UclTournamentPhase;
  tactic: Tactic;
  match: UclActiveMatch | null;
  shootoutEvents: PenaltyEvent[];
  shootout: ShootoutState | null;
  penaltyPick: { kick: number; dir: PenaltyDir } | null;

  begin: (xi: XIEntry[], userName: string) => void;
  setTactic: (tactic: Tactic) => void;
  kickOff: () => void;
  liveFinished: () => void;
  pickPenalty: (dir: PenaltyDir) => void;
  penaltyTick: () => void;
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
  phase: "hub" as UclTournamentPhase,
  tactic: "balanced" as Tactic,
  match: null,
  shootoutEvents: [] as PenaltyEvent[],
  shootout: null,
  penaltyPick: null,
};

let finishSeenAt = 0;
const SHOOTOUT_RESULT_PAUSE_MS = 2500;

export const useUclTournamentStore = create<UclTournamentState>((set, get) => {
  const finalize = (match: UclActiveMatch) => {
    const { play } = get();
    if (!play) return;
    const outcome: UclUserOutcome = {
      goalsUser: match.goalsUser,
      goalsOpp: match.goalsOpp,
      extraTime: match.extra !== null,
      shootout: match.shootoutScore,
    };
    set({ play: playUserMatch(play, outcome), match, phase: "after" });
  };

  return {
    ...initial,

    begin: (xi, userName) => {
      const play = createPlayableUcl({ seed: newSeed(), xi, userTeamName: userName, squads: SQUADS, players: PLAYERS, pots: POTS });
      set({ ...initial, play, userXi: xi, userName });
    },

    setTactic: (tactic) => set({ tactic }),

    kickOff: () => {
      const { play, userXi, tactic } = get();
      if (!play) return;
      const fixture = currentFixture(play);
      if (!fixture) return;
      const seed = hashSeed(`${play.seed}#match${userMatches(play).length}`);
      const xiOpp = fixture.opponent.xi;
      const home = fixture.home === "user" ? "A" : fixture.home === "opp" ? "B" : undefined;
      const report = simulateDuel(seed, userXi, xiOpp, { tactics: { A: tactic }, home });
      const aggregateLevel = (user: number, opp: number) =>
        (fixture.prior?.user ?? 0) + user === (fixture.prior?.opp ?? 0) + opp;
      const level = fixture.decider && aggregateLevel(report.goalsA, report.goalsB);
      const extra = level ? playExtraTime(seed, report, userXi, xiOpp) : null;
      const goalsUser = report.goalsA + (extra?.goalsA ?? 0);
      const goalsOpp = report.goalsB + (extra?.goalsB ?? 0);
      const match: UclActiveMatch = {
        fixture,
        seed,
        tactic,
        xiUser: userXi,
        xiOpp,
        report,
        extra,
        goalsUser,
        goalsOpp,
        needsShootout: fixture.decider && aggregateLevel(goalsUser, goalsOpp),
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
      const events: PenaltyEvent[] = [{ side: UCL_USER_SIDE, type: "start", at: Date.now() }];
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
      const events = [...shootoutEvents, ...soloKickEvents(match.seed, current.index, UCL_USER_SIDE, dir, randomSalt(), Date.now())];
      set({
        shootoutEvents: events,
        shootout: replayShootout(match.seed, match.xiUser, match.xiOpp, events),
        penaltyPick: { kick: current.index, dir },
      });
    },

    penaltyTick: () => {
      const { match, shootout, shootoutEvents, phase } = get();
      if (!match || phase !== "shootout" || !shootout) return;
      if (shootout.status === "finished") {
        if (finishSeenAt === 0) finishSeenAt = Date.now();
        if (Date.now() - finishSeenAt < SHOOTOUT_RESULT_PAUSE_MS) return;
        finishSeenAt = 0;
        finalize({ ...match, shootoutScore: { user: shootout.score[UCL_USER_SIDE], opp: shootout.score.B } });
        return;
      }
      const current = shootout.current;
      if (!current || Date.now() < current.deadline) return;
      const events = [
        ...shootoutEvents,
        { side: UCL_USER_SIDE, type: "timeout" as const, kick: current.index, phase: current.phase, at: Date.now() },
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
