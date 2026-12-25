import { create } from "zustand";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import worldcupData from "../data/competitions/worldcup.json";
import type { Player, Squad } from "../engine/types";
import type { XIEntry } from "../engine/strength";
import { hashSeed } from "../engine/rng";
import { FORMATIONS, type FormationName } from "../engine/formations";
import { detectFormation } from "../engine/lineup";
import { clearSaved, isRecord, readSaved, writeSaved } from "./persist";
import { USER_EDGE, type Tactic } from "../engine/config";
import { simulateDuel, type DuelReport, type PlayedMatch } from "../engine/duel";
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

export type TournamentPhase = "hub" | "live" | "arcade" | "shootout" | "after" | "done";

/** A match the user is about to play by hand (engine/arcade.ts). */
export interface ArcadePending {
  fixture: UserFixture;
  /** Seed of the hand-played match (a string: the arcade engine seeds its own rng from it). */
  seed: string;
  tactic: Tactic;
  xiOpp: XIEntry[];
}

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
  /** The user's finished matches, in order: the tournament is rebuilt from the seed plus these after a reload. */
  outcomes: UserOutcome[];
  userXi: XIEntry[];
  userName: string;
  /** The formation of `userXi` (3-5-2 and 5-3-2 share their slots, so it cannot always be read back from them). */
  userFormation: FormationName;
  /** Which mode the XI came from, so "see the report" goes back to the right results page. */
  mode: "draft" | "budget";
  phase: TournamentPhase;
  tactic: Tactic;
  match: ActiveMatch | null;
  shootoutEvents: PenaltyEvent[];
  shootout: ShootoutState | null;
  penaltyPick: { kick: number; dir: PenaltyDir } | null;
  arcade: ArcadePending | null;

  /** Starts a fresh tournament for this XI. */
  begin: (xi: XIEntry[], userName: string, mode?: "draft" | "budget", formation?: FormationName) => void;
  /** Re-forms the XI between matches: another formation and/or players moved between slots. Past results stay as they were. */
  setLineup: (xi: XIEntry[], formation: FormationName) => void;
  setTactic: (tactic: Tactic) => void;
  kickOff: () => void;
  /** Plays the next match by hand on the 2D pitch instead of watching it. */
  startArcade: () => void;
  /** The hand-played match is over: its result becomes the match report, then extra time / penalties as usual. */
  arcadeFinished: (played: PlayedMatch) => void;
  /** Gives up the hand-played match before it ends and returns to the hub (nothing is booked). */
  arcadeAbort: () => void;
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
  outcomes: [] as UserOutcome[],
  userXi: [] as XIEntry[],
  userName: "",
  userFormation: "4-3-3" as FormationName,
  mode: "draft" as "draft" | "budget",
  phase: "hub" as TournamentPhase,
  tactic: "balanced" as Tactic,
  match: null,
  shootoutEvents: [] as PenaltyEvent[],
  shootout: null,
  penaltyPick: null,
  arcade: null as ArcadePending | null,
};

const SAVE_KEY = "ultimate-xi.tournament.v1";

interface SavedTournament {
  seed: string;
  userName: string;
  mode: "draft" | "budget";
  tactic: Tactic;
  formation?: string;
  xi: { slot: { id: string; position: string }; playerId: string }[];
  outcomes: UserOutcome[];
}

function isOutcome(v: unknown): v is UserOutcome {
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

/** The same tournament (seed, field, groups) with the user's finished results replayed: used when the XI changes. */
function rebuildPlay(seed: string, xi: XIEntry[], userName: string, outcomes: UserOutcome[]): PlayState | null {
  let play = createPlayableTournament({ seed, xi, userTeamName: userName, squads: SQUADS, players: PLAYERS, groups: GROUPS });
  for (const outcome of outcomes) {
    if (!currentFixture(play)) return null;
    play = playUserMatch(play, outcome);
  }
  return play;
}

/** Rebuilds a tournament in progress from localStorage: same seed, then the user's results replayed in order. */
function restoreTournament(): Partial<TournamentState> | null {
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
    let play = createPlayableTournament({ seed: raw.seed, xi, userTeamName: userName, squads: SQUADS, players: PLAYERS, groups: GROUPS });
    for (const outcome of raw.outcomes) {
      if (!currentFixture(play)) return null;
      play = playUserMatch(play, outcome);
    }
    const tactic = raw.tactic === "attacking" || raw.tactic === "defensive" ? raw.tactic : "balanced";
    return {
      play,
      outcomes: raw.outcomes,
      userXi: xi,
      userName,
      userFormation: savedFormation(raw.formation, xi),
      mode: raw.mode === "budget" ? "budget" : "draft",
      tactic,
      phase: play.stage === "done" ? "done" : "hub",
    };
  } catch {
    return null;
  }
}

/** When the finished shootout was first seen, so its last kick stays on screen for a moment. */
let finishSeenAt = 0;
const SHOOTOUT_RESULT_PAUSE_MS = 2500;

/** Builds the whole match (report, extra time, shootout need) for the user's next fixture; `played` is a hand-played result. */
function buildMatch(play: PlayState, userXi: XIEntry[], tactic: Tactic, played?: PlayedMatch): ActiveMatch | null {
  const fixture = currentFixture(play);
  if (!fixture) return null;
  const seed = hashSeed(`${play.seed}#match${play.results.length}`);
  const xiOpp = fixture.opponent.xi;
  const report = simulateDuel(seed, userXi, xiOpp, { tactics: { A: tactic }, edge: { A: USER_EDGE }, played });
  const level = report.goalsA === report.goalsB;
  const extra = fixture.knockout && level ? playExtraTime(seed, report, userXi, xiOpp) : null;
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
    needsShootout: fixture.knockout && goalsUser === goalsOpp,
    shootoutScore: null,
  };
}

const restored = restoreTournament();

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
    set({ play: playUserMatch(play, outcome), outcomes: [...get().outcomes, outcome], match, phase: "after" });
  };

  return {
    ...initial,
    ...restored,

    begin: (xi, userName, mode = "draft", formation) => {
      const play = createPlayableTournament({
        seed: newSeed(),
        xi,
        userTeamName: userName,
        squads: SQUADS,
        players: PLAYERS,
        groups: GROUPS,
      });
      set({ ...initial, play, userXi: xi, userName, mode, userFormation: formation ?? detectFormation(xi) ?? "4-3-3" });
    },

    setTactic: (tactic) => set({ tactic }),

    setLineup: (xi, formation) => {
      const { play, phase, outcomes, userName } = get();
      if (!play || phase !== "hub" || xi.length !== 11) return;
      // the other 47 teams' results do not depend on the user's XI, so rebuilding from the seed keeps every result as it was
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
        arcade: { fixture, seed: `${play.seed}#arcade${play.results.length}`, tactic, xiOpp: fixture.opponent.xi },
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

useTournamentStore.subscribe((s) => {
  if (!s.play) {
    clearSaved(SAVE_KEY);
    return;
  }
  const saved: SavedTournament = {
    seed: s.play.seed,
    userName: s.userName,
    mode: s.mode,
    tactic: s.tactic,
    formation: s.userFormation,
    xi: s.userXi.map((e) => ({ slot: { id: e.slot.id, position: e.slot.position }, playerId: e.player.id })),
    outcomes: s.outcomes,
  };
  writeSaved(SAVE_KEY, saved);
});
