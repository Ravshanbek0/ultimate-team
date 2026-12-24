import { WORLDCUP_ADVANCING_THIRDS } from "./config";
import { BRACKET, assignThirdPlaceSlots, type SlotRef } from "./bracket";
import { simulateKnockout, simulateMatch } from "./match";
import { generateShootoutScore } from "./matchEvents";
import { createRng } from "./rng";
import { computeTeamStrength, type XIEntry } from "./strength";
import type { Player, Squad } from "./types";
import {
  USER_TEAM_ID,
  buildCompetitionTeams,
  buildFixedGroups,
  compareStandings,
  pickRandomReplacedSquadId,
  type CompetitionTeam,
  type Finish,
  type Group,
  type GroupStanding,
  type MatchRound,
} from "./worldcup";

/**
 * The World Cup played one match at a time (the "play it yourself" mode). Pure and deterministic from
 * the seed. The user's own matches are played elsewhere (engine/duel.ts, a live broadcast, a penalty
 * shootout against the computer) and booked here with `playUserMatch`; every other match of the same
 * round is then simulated with the same match model the Monte Carlo report uses
 * (`simulateMatch` / `simulateKnockout`), on the real group draw and the real FIFA 2026 bracket.
 * The tournament moves on by itself until the user has a match again, or it is over.
 */

export type PlayStage = "group" | "r32" | "r16" | "qf" | "sf" | "thirdPlace" | "final" | "done";

const NEXT_STAGE: Record<Exclude<PlayStage, "done">, PlayStage> = {
  group: "r32",
  r32: "r16",
  r16: "qf",
  qf: "sf",
  sf: "thirdPlace",
  thirdPlace: "final",
  final: "done",
};

/** Index pairs (positions in the group's team list) for matchdays 1, 2 and 3 of a four-team group. */
const GROUP_FIXTURES: [number, number][][] = [
  [
    [0, 1],
    [2, 3],
  ],
  [
    [0, 2],
    [3, 1],
  ],
  [
    [3, 0],
    [1, 2],
  ],
];

export interface PlayResult {
  round: MatchRound;
  /** Official match number (73-104) for knockout games, `null` for group games. */
  matchNumber: number | null;
  groupId: string | null;
  teamA: string;
  teamB: string;
  /** Final totals, extra time included (a shootout is not counted in these). */
  goalsA: number;
  goalsB: number;
  wentToExtraTime: boolean;
  wentToPenalties: boolean;
  shootout: { a: number; b: number } | null;
  /** `null` for a drawn group match. */
  winnerId: string | null;
  involvesUser: boolean;
}

export interface PlayState {
  seed: string;
  groups: Group[];
  results: PlayResult[];
  stage: PlayStage;
  /** Current group matchday, 1-3 (only meaningful while `stage` is "group"). */
  matchday: number;
  winners: Record<number, string>;
  losers: Record<number, string>;
  /** Knockout match number -> [team A id, team B id], filled in as each round becomes known. */
  pairings: Record<number, [string, string]>;
  /** Where the user's tournament ended; `null` while it is still going. */
  finish: Finish | null;
  championId: string | null;
}

export interface UserFixture {
  round: MatchRound;
  matchNumber: number | null;
  /** 1-3 for a group game, otherwise `null`. */
  matchday: number | null;
  knockout: boolean;
  /** Whether the user is team A of the pairing (only matters for how the result is booked). */
  userIsA: boolean;
  user: CompetitionTeam;
  opponent: CompetitionTeam;
}

export interface UserOutcome {
  /** Goals of the user and the opponent, extra time included. */
  goalsUser: number;
  goalsOpp: number;
  extraTime: boolean;
  /** Set when a knockout match was level after extra time and went to penalties. */
  shootout: { user: number; opp: number } | null;
}

function allTeams(state: PlayState): Map<string, CompetitionTeam> {
  return new Map(state.groups.flatMap((g) => g.teams).map((t) => [t.id, t]));
}

function cloneState(state: PlayState): PlayState {
  return {
    ...state,
    results: [...state.results],
    winners: { ...state.winners },
    losers: { ...state.losers },
    pairings: { ...state.pairings },
  };
}

export interface PlayableTournamentInput {
  seed: string;
  xi: XIEntry[];
  userTeamName: string;
  squads: Squad[];
  players: Player[];
  groups: { id: string; teamIds: string[] }[];
  /** Which real squad the user's XI stands in for; random from the seed when omitted. */
  replacedTeamId?: string;
}

/** Sets up the 48-team field exactly like the Monte Carlo report does, then starts the tournament. */
export function createPlayableTournament(input: PlayableTournamentInput): PlayState {
  const playersById = new Map(input.players.map((p) => [p.id, p]));
  const playersBySquad = new Map(
    input.squads.map((squad) => [
      squad.id,
      squad.playerIds.map((id) => playersById.get(id)).filter((p): p is Player => p !== undefined),
    ]),
  );
  const groupOf = new Map<string, string>();
  for (const group of input.groups) for (const teamId of group.teamIds) groupOf.set(teamId, group.id);

  const replacedTeamId = input.replacedTeamId ?? pickRandomReplacedSquadId(createRng(`${input.seed}#replace`), input.squads);
  const teams = buildCompetitionTeams(
    input.squads,
    playersBySquad,
    groupOf,
    computeTeamStrength(input.xi),
    input.userTeamName,
    replacedTeamId,
    input.xi,
  );
  const state = startTournament(buildFixedGroups(teams), input.seed);
  advance(state);
  return state;
}

export function startTournament(groups: Group[], seed: string): PlayState {
  return {
    seed,
    groups,
    results: [],
    stage: "group",
    matchday: 1,
    winners: {},
    losers: {},
    pairings: {},
    finish: null,
    championId: null,
  };
}

/** Standings of one group from the matches played so far, best first. */
export function groupStandings(state: PlayState, groupId: string): GroupStanding[] {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return [];
  const table = new Map<string, GroupStanding>();
  for (const team of group.teams) {
    table.set(team.id, { team, played: 0, won: 0, drawn: 0, lost: 0, points: 0, goalsFor: 0, goalsAgainst: 0 });
  }
  for (const r of state.results) {
    if (r.round !== "group" || r.groupId !== groupId) continue;
    const a = table.get(r.teamA)!;
    const b = table.get(r.teamB)!;
    a.played += 1;
    b.played += 1;
    a.goalsFor += r.goalsA;
    a.goalsAgainst += r.goalsB;
    b.goalsFor += r.goalsB;
    b.goalsAgainst += r.goalsA;
    if (r.goalsA > r.goalsB) {
      a.won += 1;
      a.points += 3;
      b.lost += 1;
    } else if (r.goalsA < r.goalsB) {
      b.won += 1;
      b.points += 3;
      a.lost += 1;
    } else {
      a.drawn += 1;
      b.drawn += 1;
      a.points += 1;
      b.points += 1;
    }
  }
  return Array.from(table.values()).sort(compareStandings);
}

/** Group ids whose third-placed team advances (valid once the group stage is complete). */
export function qualifyingThirdGroups(state: PlayState): string[] {
  const thirds = state.groups.map((g) => groupStandings(state, g.id)[2]).sort(compareStandings);
  return thirds.slice(0, WORLDCUP_ADVANCING_THIRDS).map((row) => row.team.groupId);
}

/** Ids of every team that advanced from the groups (valid once the group stage is complete). */
export function qualifiedTeamIds(state: PlayState): Set<string> {
  const ids = new Set<string>();
  const thirdGroups = new Set(qualifyingThirdGroups(state));
  for (const g of state.groups) {
    const rows = groupStandings(state, g.id);
    ids.add(rows[0].team.id);
    ids.add(rows[1].team.id);
    if (thirdGroups.has(g.id)) ids.add(rows[2].team.id);
  }
  return ids;
}

function knockoutPairingsFor(state: PlayState, stage: PlayStage): Record<number, [string, string]> {
  const out: Record<number, [string, string]> = {};
  let rowsByGroup: Map<string, GroupStanding[]> | null = null;
  let thirdTeams: Map<string, CompetitionTeam> | null = null;
  let thirdAssignment: ReturnType<typeof assignThirdPlaceSlots> | null = null;

  const resolve = (ref: SlotRef, matchNumber: number): string => {
    if (ref.type === "winner") return state.winners[ref.match];
    if (ref.type === "loser") return state.losers[ref.match];
    if (!rowsByGroup || !thirdTeams || !thirdAssignment) {
      const rows = new Map(state.groups.map((g) => [g.id, groupStandings(state, g.id)]));
      const thirdGroups = qualifyingThirdGroups(state);
      rowsByGroup = rows;
      thirdAssignment = assignThirdPlaceSlots(thirdGroups);
      thirdTeams = new Map(thirdGroups.map((id) => [id, rows.get(id)![2].team]));
    }
    if (ref.type === "group") return rowsByGroup.get(ref.group)![ref.position - 1].team.id;
    return thirdTeams.get(thirdAssignment.byMatch.get(matchNumber) ?? "")!.id;
  };

  for (const m of BRACKET) {
    if (m.round === stage) out[m.number] = [resolve(m.a, m.number), resolve(m.b, m.number)];
  }
  return out;
}

/** The match the user plays next, or `null` if they have none in the current stage (or it is over). */
export function currentFixture(state: PlayState): UserFixture | null {
  if (state.stage === "done") return null;
  const teams = allTeams(state);
  const user = teams.get(USER_TEAM_ID);
  if (!user) return null;

  if (state.stage === "group") {
    const group = state.groups.find((g) => g.teams.some((t) => t.isUser));
    if (!group) return null;
    const pair = GROUP_FIXTURES[state.matchday - 1].find(([i, j]) => group.teams[i].isUser || group.teams[j].isUser);
    if (!pair) return null;
    const userIsA = group.teams[pair[0]].isUser;
    const opponent = userIsA ? group.teams[pair[1]] : group.teams[pair[0]];
    return { round: "group", matchNumber: null, matchday: state.matchday, knockout: false, userIsA, user, opponent };
  }

  for (const m of BRACKET) {
    if (m.round !== state.stage) continue;
    const pairing = state.pairings[m.number];
    if (!pairing || !pairing.includes(USER_TEAM_ID)) continue;
    const userIsA = pairing[0] === USER_TEAM_ID;
    const opponent = teams.get(userIsA ? pairing[1] : pairing[0])!;
    return { round: m.round, matchNumber: m.number, matchday: null, knockout: true, userIsA, user, opponent };
  }
  return null;
}

function playNpcGroupMatchday(state: PlayState): void {
  for (const group of state.groups) {
    GROUP_FIXTURES[state.matchday - 1].forEach(([i, j], index) => {
      const a = group.teams[i];
      const b = group.teams[j];
      if (a.isUser || b.isUser) return;
      const rng = createRng(`${state.seed}#grp${group.id}#md${state.matchday}#${index}`);
      const { goalsA, goalsB } = simulateMatch(rng, a, b, false, false);
      state.results.push({
        round: "group",
        matchNumber: null,
        groupId: group.id,
        teamA: a.id,
        teamB: b.id,
        goalsA,
        goalsB,
        wentToExtraTime: false,
        wentToPenalties: false,
        shootout: null,
        winnerId: goalsA === goalsB ? null : goalsA > goalsB ? a.id : b.id,
        involvesUser: false,
      });
    });
  }
}

function playNpcKnockoutStage(state: PlayState): void {
  const teams = allTeams(state);
  for (const m of BRACKET) {
    if (m.round !== state.stage) continue;
    if (state.results.some((r) => r.matchNumber === m.number)) continue;
    const [aId, bId] = state.pairings[m.number];
    const outcome = simulateKnockout(createRng(`${state.seed}#ko${m.number}`), teams.get(aId)!, teams.get(bId)!);
    const winnerIsA = outcome.winner === "A";
    state.results.push({
      round: m.round,
      matchNumber: m.number,
      groupId: null,
      teamA: aId,
      teamB: bId,
      goalsA: outcome.goalsA,
      goalsB: outcome.goalsB,
      wentToExtraTime: outcome.wentToExtraTime,
      wentToPenalties: outcome.wentToPenalties,
      shootout: outcome.wentToPenalties
        ? generateShootoutScore(createRng(`${state.seed}#so${m.number}`), winnerIsA)
        : null,
      winnerId: winnerIsA ? aId : bId,
      involvesUser: false,
    });
  }
}

/** Closes the current stage (all its matches are played): records winners and opens the next stage. */
function closeStage(state: PlayState): void {
  if (state.stage === "group") {
    if (state.matchday < 3) {
      state.matchday += 1;
      return;
    }
    state.stage = "r32";
    state.pairings = { ...state.pairings, ...knockoutPairingsFor(state, "r32") };
    return;
  }
  if (state.stage === "done") return;
  for (const m of BRACKET) {
    if (m.round !== state.stage) continue;
    const r = state.results.find((x) => x.matchNumber === m.number)!;
    state.winners[m.number] = r.winnerId!;
    state.losers[m.number] = r.winnerId === r.teamA ? r.teamB : r.teamA;
  }
  const next = NEXT_STAGE[state.stage];
  state.stage = next;
  if (next === "done") {
    state.championId = state.winners[104];
    state.finish = userFinish(state);
    return;
  }
  state.pairings = { ...state.pairings, ...knockoutPairingsFor(state, next) };
}

/** Plays every stage the user is not part of, until the user has a match or the tournament is over. */
function advance(state: PlayState): void {
  while (state.stage !== "done" && !currentFixture(state)) {
    if (state.stage === "group") playNpcGroupMatchday(state);
    else playNpcKnockoutStage(state);
    closeStage(state);
  }
}

/** Books the user's finished match, simulates the rest of the round and moves the tournament on. */
export function playUserMatch(previous: PlayState, outcome: UserOutcome): PlayState {
  const fixture = currentFixture(previous);
  if (!fixture) return previous;
  const state = cloneState(previous);

  const [teamA, teamB] = fixture.userIsA ? [fixture.user, fixture.opponent] : [fixture.opponent, fixture.user];
  const goalsA = fixture.userIsA ? outcome.goalsUser : outcome.goalsOpp;
  const goalsB = fixture.userIsA ? outcome.goalsOpp : outcome.goalsUser;
  const shootout = outcome.shootout
    ? fixture.userIsA
      ? { a: outcome.shootout.user, b: outcome.shootout.opp }
      : { a: outcome.shootout.opp, b: outcome.shootout.user }
    : null;
  let winnerId: string | null = null;
  if (goalsA !== goalsB) winnerId = goalsA > goalsB ? teamA.id : teamB.id;
  else if (shootout) winnerId = shootout.a > shootout.b ? teamA.id : teamB.id;

  state.results.push({
    round: fixture.round,
    matchNumber: fixture.matchNumber,
    groupId: fixture.knockout ? null : teamA.groupId,
    teamA: teamA.id,
    teamB: teamB.id,
    goalsA,
    goalsB,
    wentToExtraTime: outcome.extraTime,
    wentToPenalties: shootout !== null,
    shootout,
    winnerId,
    involvesUser: true,
  });

  if (state.stage === "group") playNpcGroupMatchday(state);
  else playNpcKnockoutStage(state);
  closeStage(state);
  advance(state);
  return state;
}

/** The user's result in a finished tournament (the round they were knocked out in, or champion). */
export function userFinish(state: PlayState): Finish {
  const userKnockouts = state.results.filter((r) => r.involvesUser && r.round !== "group");
  if (userKnockouts.length === 0) return "group";
  const last = userKnockouts[userKnockouts.length - 1];
  if (last.round === "final") return last.winnerId === USER_TEAM_ID ? "champion" : "final";
  if (last.round === "thirdPlace" || last.round === "sf") return "sf";
  return last.round === "r32" ? "r32" : last.round === "r16" ? "r16" : "qf";
}

/** The user's matches so far, oldest first. */
export function userResults(state: PlayState): PlayResult[] {
  return state.results.filter((r) => r.involvesUser);
}
