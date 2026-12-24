import { createRng, shuffleInPlace, type RNG } from "./rng";
import { generateShootoutScore } from "./matchEvents";
import type { XIEntry } from "./strength";
import type { Player, Squad } from "./types";
import {
  PLAYOFF_GROUPS,
  QF_PAIRS,
  SF_PAIRS,
  UCL_DIRECT_R16,
  UCL_PLAYOFF_LAST,
  drawLeaguePhase,
  playFinal,
  playLegGoals,
  playTwoLegs,
  rankTable,
  type UclFinish,
  type UclFixture,
  type UclLeagueMatch,
  type UclLeg,
  type UclRound,
  type UclTableRow,
  type UclTeam,
} from "./ucl";
import { UCL_USER_ID, buildUclTeams } from "./uclMonteCarlo";

/**
 * The Champions League played one match at a time (the "play it yourself" mode), the same idea as the
 * playable World Cup (engine/tournamentPlay.ts): pure and deterministic from the seed. The user's own
 * matches are played elsewhere (engine/duel.ts, the live 2D broadcast, a penalty shootout against the
 * computer) and booked here with `playUserMatch`; every other match is simulated with the same match
 * model the Monte Carlo report uses (`playLegGoals`, `playTwoLegs`, `playFinal`), on the same format:
 * 8 league-phase matchdays, a two-legged play-off for positions 9-24, two-legged round of 16 / quarter-finals /
 * semi-finals, and a single final on neutral ground.
 */

export type UclPlayStage = "league" | UclRound | "done";

export const UCL_MATCHDAYS = 8;

const NEXT_ROUND: Record<UclRound, UclPlayStage> = {
  playoff: "r16",
  r16: "qf",
  qf: "sf",
  sf: "final",
  final: "done",
};

export interface UclPlayTie {
  round: UclRound;
  /** Playoff: index of its group of 4 (which two round-of-16 seeds its winner can meet); round of 16: the top-8 seed; later: pair index. */
  meta: number;
  /** Hosts the first leg (the final's single match is "A", on neutral ground). */
  teamA: string;
  teamB: string;
  /** Legs played so far (extra-time goals are inside the last leg, as in the Monte Carlo engine). */
  legs: UclLeg[];
  extraTime: boolean;
  penalties: boolean;
  shootout: { a: number; b: number } | null;
  winnerId: string | null;
  involvesUser: boolean;
}

export interface UclPlayState {
  seed: string;
  teams: UclTeam[];
  /** The 8 league matchdays; each holds the user's match and the other matches played the same day. */
  matchdays: UclFixture[][];
  results: UclLeagueMatch[];
  /** The league-phase matchday the user plays next, 1-8 (9 once the league phase is over). */
  matchday: number;
  stage: UclPlayStage;
  ties: UclPlayTie[];
  /** Where the user's season ended; `null` while it is still going. */
  finish: UclFinish | null;
  championId: string | null;
}

export interface UclUserFixture {
  round: "league" | UclRound;
  /** 1-8 for a league-phase match, otherwise `null`. */
  matchday: number | null;
  /** 1 or 2 for a two-legged tie, otherwise `null`. */
  leg: 1 | 2 | null;
  home: "user" | "opp" | "neutral";
  user: UclTeam;
  opponent: UclTeam;
  knockout: boolean;
  /** The last match of its tie: if the aggregate is level afterwards it goes to extra time, then penalties. */
  decider: boolean;
  /** Goals of the first leg, seen from the user (only for a second leg). */
  prior: { user: number; opp: number } | null;
}

export interface UclUserOutcome {
  /** Goals of the user and the opponent in this match, extra time included. */
  goalsUser: number;
  goalsOpp: number;
  extraTime: boolean;
  /** Set when the tie was still level after extra time. */
  shootout: { user: number; opp: number } | null;
}

export interface UclPlayableInput {
  seed: string;
  xi: XIEntry[];
  userTeamName: string;
  squads: Squad[];
  players: Player[];
  pots: Record<string, string[]>;
  /** Which real club's place (and pot) the user's XI takes; random from the seed when omitted. */
  replacedTeamId?: string;
}

const teamsById = (state: UclPlayState) => new Map(state.teams.map((t) => [t.id, t]));
const isUser = (id: string) => id === UCL_USER_ID;

/**
 * Proper edge colouring of the fixture graph with 8 colours (each club has 8 matches, so each colour is a
 * matchday on which every club plays exactly once): greedy first, then each leftover edge is fixed with a
 * Kempe-chain swap. Returns `null` if it could not be completed (the caller falls back).
 */
function colourFixtures(rng: RNG, fixtures: UclFixture[]): number[] | null {
  const k = UCL_MATCHDAYS;
  const colour = new Array<number>(fixtures.length).fill(-1);
  const at = new Map<string, number[]>(); // club -> colour -> edge index (-1 = free)
  const slot = (id: string) => {
    let a = at.get(id);
    if (!a) at.set(id, (a = new Array<number>(k).fill(-1)));
    return a;
  };
  const order = shuffleInPlace(rng, fixtures.map((_, i) => i));
  const setColour = (e: number, c: number) => {
    colour[e] = c;
    slot(fixtures[e].homeId)[c] = e;
    slot(fixtures[e].awayId)[c] = e;
  };
  const clear = (e: number) => {
    const c = colour[e];
    slot(fixtures[e].homeId)[c] = -1;
    slot(fixtures[e].awayId)[c] = -1;
    colour[e] = -1;
  };
  const otherEnd = (e: number, id: string) => (fixtures[e].homeId === id ? fixtures[e].awayId : fixtures[e].homeId);
  const free = (id: string) => slot(id).map((e, c) => (e < 0 ? c : -1)).filter((c) => c >= 0);

  for (const e of order) {
    const { homeId: u, awayId: v } = fixtures[e];
    let done = false;
    for (let attempt = 0; attempt < 60 && !done; attempt++) {
      const fu = free(u);
      const fv = free(v);
      const both = fu.filter((c) => fv.includes(c));
      if (both.length) {
        setColour(e, both[Math.floor(rng() * both.length)]);
        done = true;
        break;
      }
      // Kempe chain from v along colours c, d, c, ... (c free at u, d free at v)
      const c = fu[Math.floor(rng() * fu.length)];
      const d = fv[Math.floor(rng() * fv.length)];
      const path: number[] = [];
      let cur = v;
      let want = c;
      let hitsU = false;
      for (;;) {
        const next = slot(cur)[want];
        if (next < 0) break;
        path.push(next);
        cur = otherEnd(next, cur);
        if (cur === u) hitsU = true;
        want = want === c ? d : c;
      }
      if (hitsU) continue;
      const old = path.map((x) => colour[x]);
      path.forEach(clear);
      path.forEach((x, i) => setColour(x, old[i] === c ? d : c));
      setColour(e, c);
      done = true;
    }
    if (!done) return null;
  }
  return colour;
}

/**
 * Spreads the 144 league fixtures over 8 matchdays, every club playing once per day, in a random order
 * of days (so the user's 8 matches come in a random order too). Falls back to a plain even split, with
 * exactly one user match per day, in the (practically unseen) case that no colouring was found.
 */
export function scheduleMatchdays(rng: RNG, fixtures: UclFixture[]): UclFixture[][] {
  return tryScheduleMatchdays(rng, fixtures) ?? fallbackSchedule(rng, fixtures);
}

/** The clean schedule (every club once per day), or `null` when no 8-colouring was found for this draw. */
export function tryScheduleMatchdays(rng: RNG, fixtures: UclFixture[]): UclFixture[][] | null {
  for (let attempt = 0; attempt < 20; attempt++) {
    const colour = colourFixtures(rng, fixtures);
    if (!colour) continue;
    const days = shuffleInPlace(rng, Array.from({ length: UCL_MATCHDAYS }, (_, i) => i));
    return days.map((c) => fixtures.filter((_, i) => colour[i] === c));
  }
  return null;
}

function fallbackSchedule(rng: RNG, fixtures: UclFixture[]): UclFixture[][] {
  const mine = fixtures.filter((f) => isUser(f.homeId) || isUser(f.awayId));
  const others = shuffleInPlace(rng, fixtures.filter((f) => !isUser(f.homeId) && !isUser(f.awayId)));
  return Array.from({ length: UCL_MATCHDAYS }, (_, i) => [mine[i], ...others.filter((_, j) => j % UCL_MATCHDAYS === i)]);
}

/** Sets up the 36-club field exactly like the Monte Carlo report does, then starts the season. */
export function createPlayableUcl(input: UclPlayableInput): UclPlayState {
  const playersById = new Map(input.players.map((p) => [p.id, p]));
  const playersBySquad = new Map(
    input.squads.map((s) => [s.id, s.playerIds.map((id) => playersById.get(id)).filter((p): p is Player => p !== undefined)]),
  );
  const potOf = new Map<string, 1 | 2 | 3 | 4>();
  for (const [pot, ids] of Object.entries(input.pots)) for (const id of ids) potOf.set(id, Number(pot) as 1 | 2 | 3 | 4);
  const setup = createRng(`${input.seed}#replace`);
  const replacedTeamId = input.replacedTeamId ?? input.squads[Math.floor(setup() * input.squads.length)].id;
  const teams = buildUclTeams(input.squads, playersBySquad, potOf, input.xi, input.userTeamName, replacedTeamId);
  // Some draws cannot be split into 8 perfect matchdays; draw again (a different, equally valid draw) in that case.
  let matchdays: UclFixture[][] | null = null;
  let fixtures: UclFixture[] = [];
  for (let attempt = 0; attempt < 12 && !matchdays; attempt++) {
    fixtures = drawLeaguePhase(createRng(`${input.seed}#draw${attempt}`), teams);
    matchdays = tryScheduleMatchdays(createRng(`${input.seed}#days${attempt}`), fixtures);
  }
  const state: UclPlayState = {
    seed: input.seed,
    teams,
    matchdays: matchdays ?? fallbackSchedule(createRng(`${input.seed}#days`), fixtures),
    results: [],
    matchday: 1,
    stage: "league",
    ties: [],
    finish: null,
    championId: null,
  };
  return state;
}

/** League table from the matches played so far (the tiebreak draw is fixed by the seed, so it never flickers). */
export function leagueTable(state: UclPlayState): UclTableRow[] {
  return rankTable(createRng(`${state.seed}#table`), state.results, state.teams.map((t) => t.id));
}

export function userPosition(state: UclPlayState): number {
  return leagueTable(state).findIndex((r) => isUser(r.teamId)) + 1;
}

const leagueOver = (state: UclPlayState) => state.matchday > UCL_MATCHDAYS;

function cloneState(state: UclPlayState): UclPlayState {
  return { ...state, results: [...state.results], ties: state.ties.map((t) => ({ ...t, legs: [...t.legs] })) };
}

/** Goals a team has over a tie so far. */
export function tieGoals(tie: UclPlayTie, teamId: string): number {
  return tie.legs.reduce((sum, l) => sum + (l.homeId === teamId ? l.homeGoals : l.awayId === teamId ? l.awayGoals : 0), 0);
}

const twoLegged = (round: UclRound) => round !== "final";

/** The match the user plays next, or `null` if they have none right now (or the season is over). */
export function currentFixture(state: UclPlayState): UclUserFixture | null {
  const byId = teamsById(state);
  const user = byId.get(UCL_USER_ID)!;
  if (state.stage === "done") return null;
  if (state.stage === "league") {
    const f = state.matchdays[state.matchday - 1].find((x) => isUser(x.homeId) || isUser(x.awayId))!;
    const home = isUser(f.homeId);
    return {
      round: "league", matchday: state.matchday, leg: null, home: home ? "user" : "opp",
      user, opponent: byId.get(home ? f.awayId : f.homeId)!, knockout: false, decider: false, prior: null,
    };
  }
  const tie = state.ties.find((t) => t.round === state.stage && t.involvesUser && t.winnerId === null);
  if (!tie) return null;
  const opponent = byId.get(isUser(tie.teamA) ? tie.teamB : tie.teamA)!;
  if (!twoLegged(tie.round)) {
    return { round: tie.round, matchday: null, leg: null, home: "neutral", user, opponent, knockout: true, decider: true, prior: null };
  }
  const leg = (tie.legs.length + 1) as 1 | 2;
  const userHostsFirst = isUser(tie.teamA);
  return {
    round: tie.round,
    matchday: null,
    leg,
    home: (leg === 1) === userHostsFirst ? "user" : "opp",
    user,
    opponent,
    knockout: true,
    decider: leg === 2,
    prior: leg === 2 ? { user: tieGoals(tie, UCL_USER_ID), opp: tieGoals(tie, opponent.id) } : null,
  };
}

function playNpcMatchday(state: UclPlayState): void {
  const byId = teamsById(state);
  state.matchdays[state.matchday - 1].forEach((f, index) => {
    if (isUser(f.homeId) || isUser(f.awayId)) return;
    const rng = createRng(`${state.seed}#md${state.matchday}#${index}`);
    const [homeGoals, awayGoals] = playLegGoals(rng, byId.get(f.homeId)!, byId.get(f.awayId)!);
    state.results.push({ homeId: f.homeId, awayId: f.awayId, homeGoals, awayGoals });
  });
}

const newTie = (round: UclRound, meta: number, a: UclTeam, b: UclTeam): UclPlayTie => ({
  round, meta, teamA: a.id, teamB: b.id, legs: [], extraTime: false, penalties: false, shootout: null,
  winnerId: null, involvesUser: a.isUser || b.isUser,
});

/** The league phase is complete: positions 9-24 start the play-off round (a two-legged tie, seeded club second at home). */
function openPlayoffs(state: UclPlayState): void {
  const byId = teamsById(state);
  const table = leagueTable(state);
  const at = (position: number) => byId.get(table[position - 1].teamId)!;
  const rng = createRng(`${state.seed}#playoffdraw`);
  for (let g = 0; g < PLAYOFF_GROUPS.length; g++) {
    const group = PLAYOFF_GROUPS[g];
    const unseeded = shuffleInPlace(rng, [...group.unseeded]);
    group.seeded.forEach((seed, i) => state.ties.push(newTie("playoff", g, at(unseeded[i]), at(seed))));
  }
  state.stage = "playoff";
}

/** Plays every unfinished tie of the current round that the user is not part of. */
function resolveNpcTies(state: UclPlayState): void {
  const byId = teamsById(state);
  state.ties.forEach((tie, i) => {
    if (tie.round !== state.stage || tie.winnerId !== null) return;
    const a = byId.get(tie.teamA)!;
    const b = byId.get(tie.teamB)!;
    const rng = createRng(`${state.seed}#${tie.round}#${i}`);
    const played = tie.round === "final" ? playFinal(rng, a, b) : playTwoLegs(rng, tie.round, a, b);
    const shootout = played.penalties ? generateShootoutScore(createRng(`${state.seed}#so${i}`), played.winnerId === a.id) : null;
    state.ties[i] = { ...tie, legs: played.legs, extraTime: played.extraTime, penalties: played.penalties, shootout, winnerId: played.winnerId };
  });
}

const winnerOf = (state: UclPlayState, round: UclRound, meta: number): string =>
  state.ties.find((t) => t.round === round && t.meta === meta)!.winnerId!;

/** The better league-phase finisher hosts the second leg. */
function knockoutPairs(state: UclPlayState, round: UclRound, pairs: [string, string][]): void {
  const byId = teamsById(state);
  const rankOf = new Map(leagueTable(state).map((row, i) => [row.teamId, i]));
  pairs.forEach(([x, y], i) => {
    const [first, second] = rankOf.get(x)! < rankOf.get(y)! ? [y, x] : [x, y];
    state.ties.push(newTie(round, i, byId.get(first)!, byId.get(second)!));
  });
}

/** All ties of the round are decided: opens the next round (or ends the season). */
function closeRound(state: UclPlayState): void {
  const round = state.stage as UclRound;
  const byId = teamsById(state);
  const table = leagueTable(state);
  if (round === "playoff") {
    const rng = createRng(`${state.seed}#r16draw`);
    const opponent = new Map<number, string>();
    PLAYOFF_GROUPS.forEach((group, g) => {
      const winners = state.ties.filter((t) => t.round === "playoff" && t.meta === g).map((t) => t.winnerId!);
      shuffleInPlace(rng, winners);
      group.r16Seeds.forEach((seed, i) => opponent.set(seed, winners[i]));
    });
    for (let seed = 1; seed <= UCL_DIRECT_R16; seed++) {
      state.ties.push(newTie("r16", seed, byId.get(opponent.get(seed)!)!, byId.get(table[seed - 1].teamId)!));
    }
  } else if (round === "r16") {
    knockoutPairs(state, "qf", QF_PAIRS.map(([s, t]) => [winnerOf(state, "r16", s), winnerOf(state, "r16", t)]));
  } else if (round === "qf") {
    knockoutPairs(state, "sf", SF_PAIRS.map(([i, j]) => [winnerOf(state, "qf", i), winnerOf(state, "qf", j)]));
  } else if (round === "sf") {
    state.ties.push(newTie("final", 0, byId.get(winnerOf(state, "sf", 0))!, byId.get(winnerOf(state, "sf", 1))!));
  } else {
    state.championId = winnerOf(state, "final", 0);
  }
  state.stage = NEXT_ROUND[round];
  if (state.stage === "done") state.finish = userFinish(state);
}

/** Plays every round the user is not part of, until the user has a match or the season is over. */
function advance(state: UclPlayState): void {
  while (state.stage !== "done" && state.stage !== "league" && !currentFixture(state)) {
    resolveNpcTies(state);
    closeRound(state);
  }
}

/** Books the user's finished match, simulates everything that goes with it and moves the season on. */
export function playUserMatch(previous: UclPlayState, outcome: UclUserOutcome): UclPlayState {
  const fixture = currentFixture(previous);
  if (!fixture) return previous;
  const state = cloneState(previous);
  const [homeId, awayId] = fixture.home === "opp" ? [fixture.opponent.id, UCL_USER_ID] : [UCL_USER_ID, fixture.opponent.id];
  const userHome = homeId === UCL_USER_ID;
  const homeGoals = userHome ? outcome.goalsUser : outcome.goalsOpp;
  const awayGoals = userHome ? outcome.goalsOpp : outcome.goalsUser;

  if (fixture.round === "league") {
    state.results.push({ homeId, awayId, homeGoals, awayGoals });
    playNpcMatchday(state);
    state.matchday += 1;
    if (leagueOver(state)) {
      openPlayoffs(state);
      advance(state);
    }
    return state;
  }

  const index = state.ties.findIndex((t) => t.round === fixture.round && t.involvesUser && t.winnerId === null);
  const tie = state.ties[index];
  tie.legs.push({ homeId, awayId, homeGoals, awayGoals });
  if (!fixture.decider) return state;
  tie.extraTime = outcome.extraTime;
  const goalsA = tieGoals(tie, tie.teamA);
  const goalsB = tieGoals(tie, tie.teamB);
  if (goalsA !== goalsB) tie.winnerId = goalsA > goalsB ? tie.teamA : tie.teamB;
  else if (outcome.shootout) {
    const userIsA = isUser(tie.teamA);
    tie.penalties = true;
    tie.shootout = userIsA ? { a: outcome.shootout.user, b: outcome.shootout.opp } : { a: outcome.shootout.opp, b: outcome.shootout.user };
    tie.winnerId = tie.shootout.a > tie.shootout.b ? tie.teamA : tie.teamB;
  } else {
    // A level tie with no shootout supplied cannot happen from the UI; settle it like the Monte Carlo engine would.
    tie.penalties = true;
    tie.winnerId = createRng(`${state.seed}#tiebreak${index}`)() < 0.5 ? tie.teamA : tie.teamB;
  }
  resolveNpcTies(state);
  closeRound(state);
  advance(state);
  return state;
}

/** Where the user's season ended (valid once the user is out or the season is over). */
export function userFinish(state: UclPlayState): UclFinish {
  if (userPosition(state) > UCL_PLAYOFF_LAST) return "league";
  const mine = state.ties.filter((t) => t.involvesUser && t.winnerId !== null);
  const last = mine[mine.length - 1];
  if (!last) return "league";
  if (last.round === "final" && last.winnerId === UCL_USER_ID) return "champion";
  return last.round;
}

/** The user's finished matches (league phase then knockouts), oldest first. */
export function userMatches(state: UclPlayState): { round: "league" | UclRound; leg: UclLeg; opponentId: string }[] {
  const out: { round: "league" | UclRound; leg: UclLeg; opponentId: string }[] = [];
  for (const m of state.results) {
    if (isUser(m.homeId) || isUser(m.awayId)) out.push({ round: "league", leg: m, opponentId: isUser(m.homeId) ? m.awayId : m.homeId });
  }
  for (const tie of state.ties) {
    if (!tie.involvesUser) continue;
    for (const leg of tie.legs) out.push({ round: tie.round, leg, opponentId: isUser(leg.homeId) ? leg.awayId : leg.homeId });
  }
  return out;
}
