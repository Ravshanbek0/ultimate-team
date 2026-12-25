import { create } from "zustand";
import uclPlayersData from "../data/ucl/players.json";
import uclSquadsData from "../data/ucl/squads.json";
import uclData from "../data/competitions/ucl.json";
import type { Player, Squad } from "../engine/types";
import type { XIEntry } from "../engine/strength";
import { hashSeed } from "../engine/rng";
import { FORMATIONS, type FormationName } from "../engine/formations";
import { detectFormation } from "../engine/lineup";
import { clearSaved, isRecord, readSaved, writeSaved } from "./persist";
import { USER_EDGE, type Tactic } from "../engine/config";
import { simulateDuel, type DuelReport, type PlayedMatch } from "../engine/duel";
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

export type UclTournamentPhase = "hub" | "live" | "arcade" | "shootout" | "after" | "done";

/** A match the user is about to play by hand (engine/arcade.ts). */
export interface UclArcadePending {
  fixture: UclUserFixture;
  seed: string;
  tactic: Tactic;
  xiOpp: XIEntry[];
}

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
  /** The user's finished matches, in order: the season is rebuilt from the seed plus these after a reload. */
  outcomes: UclUserOutcome[];
  userXi: XIEntry[];
  userName: string;
  /** The formation of `userXi` (3-5-2 and 5-3-2 share their slots, so it cannot always be read back from them). */
  userFormation: FormationName;
  phase: UclTournamentPhase;
  tactic: Tactic;
  match: UclActiveMatch | null;
  shootoutEvents: PenaltyEvent[];
  shootout: ShootoutState | null;
  penaltyPick: { kick: number; dir: PenaltyDir } | null;
  arcade: UclArcadePending | null;

  begin: (xi: XIEntry[], userName: string, formation?: FormationName) => void;
  /** Re-forms the XI between matches: another formation and/or players moved between slots. Past results stay as they were. */
  setLineup: (xi: XIEntry[], formation: FormationName) => void;
  setTactic: (tactic: Tactic) => void;
  kickOff: () => void;
  startArcade: () => void;
  arcadeFinished: (played: PlayedMatch) => void;
  arcadeAbort: () => void;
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
  outcomes: [] as UclUserOutcome[],
  userXi: [] as XIEntry[],
  userFormation: "4-3-3" as FormationName,
  userName: "",
  phase: "hub" as UclTournamentPhase,
  tactic: "balanced" as Tactic,
  match: null,
  shootoutEvents: [] as PenaltyEvent[],
  shootout: null,
  penaltyPick: null,
  arcade: null as UclArcadePending | null,
};

const SAVE_KEY = "ultimate-xi.uclTournament.v1";

function isOutcome(v: unknown): v is UclUserOutcome {
  return (
    isRecord(v) &&
    typeof v.goalsUser === "number" &&
    typeof v.goalsOpp === "number" &&
    typeof v.extraTime === "boolean" &&
    (v.shootout === null || (isRecord(v.shootout) && typeof v.shootout.user === "number" && typeof v.shootout.opp === "number"))
  );
}

function savedFormation(value: unknown, xi: XIEntry[]): FormationName {
  if (typeof value === "string" && value in FORMATIONS) return value as FormationName;
  return detectFormation(xi) ?? "4-3-3";
}

/** The same season (seed, field, draw) with the user's finished results replayed: used when the XI changes. */
function rebuildPlay(seed: string, xi: XIEntry[], userName: string, outcomes: UclUserOutcome[]): UclPlayState | null {
  let play = createPlayableUcl({ seed, xi, userTeamName: userName, squads: SQUADS, players: PLAYERS, pots: POTS });
  for (const outcome of outcomes) {
    if (!currentFixture(play)) return null;
    play = playUserMatch(play, outcome);
  }
  return play;
}

/** Rebuilds a season in progress from localStorage: same seed, then the user's results replayed in order. */
function restoreSeason(): Partial<UclTournamentState> | null {
  const raw = readSaved(SAVE_KEY);
  if (!isRecord(raw) || typeof raw.seed !== "string" || !Array.isArray(raw.xi) || !Array.isArray(raw.outcomes)) return null;
  try {
    const playersById = new Map(PLAYERS.map((p) => [p.id, p]));
    const xi: XIEntry[] = [];
    for (const e of raw.xi) {
      if (!isRecord(e) || !isRecord(e.slot) || typeof e.slot.id !== "string" || typeof e.slot.position !== "string") return null;
      const player = typeof e.playerId === "string" ? playersById.get(e.playerId) : undefined;
      if (!player) return null;
      xi.push({ slot: { id: e.slot.id, position: e.slot.position as XIEntry["slot"]["position"] }, player });
    }
    if (xi.length !== 11 || !raw.outcomes.every(isOutcome)) return null;
    const userName = typeof raw.userName === "string" ? raw.userName : "";
    let play = createPlayableUcl({ seed: raw.seed, xi, userTeamName: userName, squads: SQUADS, players: PLAYERS, pots: POTS });
    for (const outcome of raw.outcomes) {
      if (!currentFixture(play)) return null;
      play = playUserMatch(play, outcome);
    }
    const tactic = raw.tactic === "attacking" || raw.tactic === "defensive" ? raw.tactic : "balanced";
    return { play, outcomes: raw.outcomes, userXi: xi, userFormation: savedFormation(raw.formation, xi), userName, tactic, phase: play.stage === "done" ? "done" : "hub" };
  } catch {
    return null;
  }
}

/** Builds the whole match (report, extra time, shootout need) for the user's next fixture; `played` is a hand-played result. */
function buildMatch(play: UclPlayState, userXi: XIEntry[], tactic: Tactic, played?: PlayedMatch): UclActiveMatch | null {
  const fixture = currentFixture(play);
  if (!fixture) return null;
  const seed = hashSeed(`${play.seed}#match${userMatches(play).length}`);
  const xiOpp = fixture.opponent.xi;
  const home = fixture.home === "user" ? "A" : fixture.home === "opp" ? "B" : undefined;
  const report = simulateDuel(seed, userXi, xiOpp, { tactics: { A: tactic }, home, edge: { A: USER_EDGE }, played });
  const aggregateLevel = (user: number, opp: number) =>
    (fixture.prior?.user ?? 0) + user === (fixture.prior?.opp ?? 0) + opp;
  const level = fixture.decider && aggregateLevel(report.goalsA, report.goalsB);
  const extra = level ? playExtraTime(seed, report, userXi, xiOpp) : null;
  const goalsUser = report.goalsA + (extra?.goalsA ?? 0);
  const goalsOpp = report.goalsB + (extra?.goalsB ?? 0);
  return {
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
}

const restored = restoreSeason();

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
    set({ play: playUserMatch(play, outcome), outcomes: [...get().outcomes, outcome], match, phase: "after" });
  };

  return {
    ...initial,
    ...restored,

    begin: (xi, userName, formation) => {
      const play = createPlayableUcl({ seed: newSeed(), xi, userTeamName: userName, squads: SQUADS, players: PLAYERS, pots: POTS });
      set({ ...initial, play, userXi: xi, userName, userFormation: formation ?? detectFormation(xi) ?? "4-3-3" });
    },

    setTactic: (tactic) => set({ tactic }),

    setLineup: (xi, formation) => {
      const { play, phase, outcomes, userName } = get();
      if (!play || phase !== "hub" || xi.length !== 11) return;
      const rebuilt = rebuildPlay(play.seed, xi, userName, outcomes);
      if (!rebuilt) return;
      set({ play: rebuilt, userXi: xi, userFormation: formation });
    },

    kickOff: () => {
      const { play, userXi, tactic } = get();
      if (!play) return;
      const match = buildMatch(play, userXi, tactic);
      if (!match) return;
      finishSeenAt = 0;
      set({ match, phase: "live", shootoutEvents: [], shootout: null, penaltyPick: null });
    },

    startArcade: () => {
      const { play, tactic } = get();
      if (!play) return;
      const fixture = currentFixture(play);
      if (!fixture) return;
      set({
        arcade: { fixture, seed: `${play.seed}#arcade${userMatches(play).length}`, tactic, xiOpp: fixture.opponent.xi },
        phase: "arcade",
        match: null,
      });
    },

    arcadeAbort: () => set({ arcade: null, phase: "hub" }),

    arcadeFinished: (played) => {
      const { play, userXi, tactic, arcade, phase } = get();
      if (!play || !arcade || phase !== "arcade") return;
      const match = buildMatch(play, userXi, tactic, played);
      if (!match) return;
      finishSeenAt = 0;
      set({ arcade: null, match });
      // The match was watched while it was played, so there is no broadcast to show.
      get().liveFinished();
    },

    liveFinished: () => {
      const { match, phase } = get();
      if (!match || (phase !== "live" && phase !== "arcade")) return;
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

useUclTournamentStore.subscribe((s) => {
  if (!s.play) {
    clearSaved(SAVE_KEY);
    return;
  }
  writeSaved(SAVE_KEY, {
    seed: s.play.seed,
    userName: s.userName,
    tactic: s.tactic,
    formation: s.userFormation,
    xi: s.userXi.map((e) => ({ slot: { id: e.slot.id, position: e.slot.position }, playerId: e.player.id })),
    outcomes: s.outcomes,
  });
});
