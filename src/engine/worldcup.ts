import type { Player, Squad } from "./types";
import { type RNG, mulberry32 } from "./rng";
import { simulateMatch, simulateKnockout, computeLambda } from "./match";
import {
  type GoalEvent,
  type MatchStats,
  generateGoalEvents,
  generateMatchStats,
  generateShootoutScore,
} from "./matchEvents";
import {
  type XIEntry,
  type TeamStrength,
  computeTeamStrength,
  effectiveRating,
  pickScorer,
} from "./strength";
import { FORMATIONS, DEFAULT_FORMATION } from "./formations";
import { WORLDCUP_ADVANCING_THIRDS } from "./config";
import { BRACKET, assignThirdPlaceSlots, type SlotRef } from "./bracket";

export const USER_TEAM_ID = "USER";

export interface CompetitionTeam {
  id: string;
  name: string;
  attack: number;
  defense: number;
  gk: number;
  groupId: string;
  isUser: boolean;
  /** The lineup this team plays with: an NPC's best XI from its real roster, or the user's XI. */
  xi: XIEntry[];
}

export interface Group {
  id: string;
  teams: CompetitionTeam[];
}

export interface GroupStanding {
  team: CompetitionTeam;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
}

export interface WorldCupGroupsConfig {
  year: number;
  groups: { id: string; teamIds: string[] }[];
}

/**
 * Greedy best-XI pick for an NPC squad: for each slot of the default formation,
 * in order, takes whichever remaining player has the highest effective rating there.
 * Not optimal, but a reasonable, deterministic stand-in for "how this team actually lines up".
 */
export function pickBestXI(players: Player[]): XIEntry[] {
  const formation = FORMATIONS[DEFAULT_FORMATION];
  const remaining = [...players];
  const xi: XIEntry[] = [];

  for (const slot of formation) {
    if (remaining.length === 0) break;
    let bestIndex = 0;
    let bestScore = -Infinity;
    remaining.forEach((player, index) => {
      const score = effectiveRating(player, slot.position);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    });
    xi.push({ slot, player: remaining[bestIndex] });
    remaining.splice(bestIndex, 1);
  }

  return xi;
}

/** Derives a flat attack/defense/gk rating for an NPC team straight from its real squad. */
export function computeNpcStrength(players: Player[]): TeamStrength {
  return computeTeamStrength(pickBestXI(players));
}

/**
 * Builds the 48-team field: every real squad except `replacedSquadId` (strength derived from
 * its own roster), plus the user's XI standing in that squad's group slot.
 */
export function buildCompetitionTeams(
  squads: Squad[],
  playersBySquad: Map<string, Player[]>,
  groupOf: Map<string, string>,
  userStrength: TeamStrength,
  userTeamName: string,
  replacedSquadId: string,
  userXi: XIEntry[] = [],
): CompetitionTeam[] {
  const replaced = squads.find((s) => s.id === replacedSquadId);
  if (!replaced) throw new Error(`Unknown replacedSquadId: ${replacedSquadId}`);

  const teams: CompetitionTeam[] = squads
    .filter((s) => s.id !== replacedSquadId)
    .map((s) => {
      const xi = pickBestXI(playersBySquad.get(s.id) ?? []);
      const strength = computeTeamStrength(xi);
      return {
        id: s.id,
        name: s.name,
        attack: strength.attack,
        defense: strength.defense,
        gk: strength.gk,
        groupId: groupOf.get(s.id) ?? "?",
        isUser: false,
        xi,
      };
    });

  teams.push({
    id: USER_TEAM_ID,
    name: userTeamName,
    attack: userStrength.attack,
    defense: userStrength.defense,
    gk: userStrength.gk,
    groupId: groupOf.get(replacedSquadId) ?? "?",
    isUser: true,
    xi: userXi,
  });

  return teams;
}

/** Picks a fully random squad for the user's XI to replace (365scores-style: any of the 48). */
export function pickRandomReplacedSquadId(rng: RNG, squads: Squad[]): string {
  const index = Math.floor(rng() * squads.length);
  return squads[index].id;
}

/** Groups teams by their real, fixed 2026 World Cup group assignment. */
export function buildFixedGroups(teams: CompetitionTeam[]): Group[] {
  const byGroup = new Map<string, CompetitionTeam[]>();
  for (const team of teams) {
    const list = byGroup.get(team.groupId) ?? [];
    list.push(team);
    byGroup.set(team.groupId, list);
  }
  return Array.from(byGroup.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, groupTeams]) => ({ id, teams: groupTeams }));
}

export function compareStandings(a: GroupStanding, b: GroupStanding): number {
  if (b.points !== a.points) return b.points - a.points;
  const gdA = a.goalsFor - a.goalsAgainst;
  const gdB = b.goalsFor - b.goalsAgainst;
  if (gdB !== gdA) return gdB - gdA;
  return b.goalsFor - a.goalsFor;
}

export type MatchRound = "group" | "r32" | "r16" | "qf" | "sf" | "final" | "thirdPlace";

/** Where the user's team's tournament ended. `sf` = lost the semi-final (then played for 3rd). */
export type Finish = "group" | "r32" | "r16" | "qf" | "sf" | "final" | "champion";

export const FINISH_ORDER: Finish[] = ["group", "r32", "r16", "qf", "sf", "final", "champion"];

export interface GroupTableRow extends Omit<GroupStanding, "team"> {
  teamId: string;
  /** Advanced to the Round of 32 (top two, or one of the best third-placed teams). */
  qualified: boolean;
}

export interface PlayedMatch {
  round: MatchRound;
  /** Official FIFA match number (73-104) for knockout games, `null` for group games. */
  matchNumber: number | null;
  groupId: string | null;
  teamA: string;
  teamB: string;
  /** Final goal totals, extra time included (a shootout is not counted in these). */
  goalsA: number;
  goalsB: number;
  goals: GoalEvent[];
  wentToExtraTime: boolean;
  wentToPenalties: boolean;
  shootout: { a: number; b: number } | null;
  /** `null` for a drawn group match. */
  winnerId: string | null;
  stats: MatchStats;
}

export interface TournamentRecord {
  matches: PlayedMatch[];
  groupTables: { groupId: string; rows: GroupTableRow[] }[];
  championId: string;
  runnerUpId: string;
  thirdPlaceId: string | null;
}

export interface UserGroupRow {
  teamId: string;
  position: number;
  points: number;
  qualified: boolean;
}

export interface WorldCupRunResult {
  reachedR32: boolean;
  reachedR16: boolean;
  reachedQF: boolean;
  reachedSF: boolean;
  reachedFinal: boolean;
  champion: boolean;
  thirdPlace: boolean;
  finish: Finish;
  championId: string;
  goalsFor: number;
  goalsAgainst: number;
  wins: number;
  draws: number;
  losses: number;
  cleanSheets: number;
  scorerGoals: Record<string, number>;
  /** Final table of the user's own group (1-based `position`). */
  userGroup: UserGroupRow[];
}

export interface RunOptions {
  /**
   * RNG for everything that is only *presentation* (scorers, minutes, shots, shootout scores).
   * Kept separate from the outcome `rng` so a recorded replay of a run has exactly the same
   * results as the unrecorded run it replays.
   */
  detailRng?: RNG;
  /** When given, the whole tournament is written into it. */
  record?: TournamentRecord;
}

export function emptyRecord(): TournamentRecord {
  return { matches: [], groupTables: [], championId: "", runnerUpId: "", thirdPlaceId: null };
}

function power(team: CompetitionTeam): number {
  return (team.attack + team.defense) / 2;
}

/**
 * Simulates one full World Cup from a fixed group draw. Random per call via `rng`. The whole
 * bracket is always played out, even after the user is knocked out, so the champion of every run is
 * known (that is what powers the "title favourites" table).
 */
export function simulateWorldCupOnce(
  rng: RNG,
  groups: Group[],
  userXi: XIEntry[],
  options: RunOptions = {},
): WorldCupRunResult {
  const detailRng = options.detailRng ?? mulberry32(1);
  const record = options.record;

  const userTeam = groups.flatMap((g) => g.teams).find((t) => t.isUser);
  const userGroupId = userTeam?.groupId;

  const result: WorldCupRunResult = {
    reachedR32: false,
    reachedR16: false,
    reachedQF: false,
    reachedSF: false,
    reachedFinal: false,
    champion: false,
    thirdPlace: false,
    finish: "group",
    championId: "",
    goalsFor: 0,
    goalsAgainst: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    cleanSheets: 0,
    scorerGoals: {},
    userGroup: [],
  };

  const teamXi = (team: CompetitionTeam): XIEntry[] => (team.isUser ? userXi : team.xi);

  /** Books one finished match: user totals always, the full record only when recording. */
  const settle = (
    a: CompetitionTeam,
    b: CompetitionTeam,
    round: MatchRound,
    matchNumber: number | null,
    goalsA: number,
    goalsB: number,
    regulation: { a: number; b: number },
    knockout: { extraTime: boolean; penalties: boolean; winnerIsA: boolean } | null,
  ) => {
    for (const [team, gf, ga] of [
      [a, goalsA, goalsB],
      [b, goalsB, goalsA],
    ] as const) {
      if (!team.isUser) continue;
      result.goalsFor += gf;
      result.goalsAgainst += ga;
      if (ga === 0) result.cleanSheets += 1;
      if (gf > ga) result.wins += 1;
      else if (gf < ga) result.losses += 1;
      else if (knockout) {
        // Level after extra time: the shootout decides it.
        if (knockout.winnerIsA === (team === a)) result.wins += 1;
        else result.losses += 1;
      } else result.draws += 1;
      if (!record) {
        for (let i = 0; i < gf; i++) {
          const scorerId = pickScorer(detailRng, userXi);
          result.scorerGoals[scorerId] = (result.scorerGoals[scorerId] ?? 0) + 1;
        }
      }
    }
    if (!record) return;

    const goals = [
      ...generateGoalEvents(detailRng, a.id, teamXi(a), regulation.a, goalsA - regulation.a),
      ...generateGoalEvents(detailRng, b.id, teamXi(b), regulation.b, goalsB - regulation.b),
    ].sort((x, y) => x.minute - y.minute);
    for (const goal of goals) {
      if (goal.teamId === USER_TEAM_ID) result.scorerGoals[goal.scorerId] = (result.scorerGoals[goal.scorerId] ?? 0) + 1;
    }
    const level = goalsA === goalsB;
    record.matches.push({
      round,
      matchNumber,
      groupId: round === "group" ? a.groupId : null,
      teamA: a.id,
      teamB: b.id,
      goalsA,
      goalsB,
      goals,
      wentToExtraTime: knockout?.extraTime ?? false,
      wentToPenalties: knockout?.penalties ?? false,
      shootout: knockout?.penalties ? generateShootoutScore(detailRng, knockout.winnerIsA) : null,
      winnerId: knockout ? (knockout.winnerIsA ? a.id : b.id) : level ? null : goalsA > goalsB ? a.id : b.id,
      stats: generateMatchStats(detailRng, {
        xgA: computeLambda(a.attack, b.defense, false),
        xgB: computeLambda(b.attack, a.defense, false),
        goalsA,
        goalsB,
        powerA: power(a),
        powerB: power(b),
      }),
    });
  };

  const standings: GroupStanding[][] = groups.map((group) => {
    const table = new Map<string, GroupStanding>();
    for (const team of group.teams) {
      table.set(team.id, { team, played: 0, won: 0, drawn: 0, lost: 0, points: 0, goalsFor: 0, goalsAgainst: 0 });
    }

    for (let i = 0; i < group.teams.length; i++) {
      for (let j = i + 1; j < group.teams.length; j++) {
        const a = group.teams[i];
        const b = group.teams[j];
        const { goalsA, goalsB } = simulateMatch(rng, a, b, false, false);
        settle(a, b, "group", null, goalsA, goalsB, { a: goalsA, b: goalsB }, null);

        const rowA = table.get(a.id)!;
        const rowB = table.get(b.id)!;
        rowA.played += 1;
        rowB.played += 1;
        rowA.goalsFor += goalsA;
        rowA.goalsAgainst += goalsB;
        rowB.goalsFor += goalsB;
        rowB.goalsAgainst += goalsA;
        if (goalsA > goalsB) {
          rowA.won += 1;
          rowA.points += 3;
          rowB.lost += 1;
        } else if (goalsA < goalsB) {
          rowB.won += 1;
          rowB.points += 3;
          rowA.lost += 1;
        } else {
          rowA.drawn += 1;
          rowB.drawn += 1;
          rowA.points += 1;
          rowB.points += 1;
        }
      }
    }

    return Array.from(table.values()).sort(compareStandings);
  });

  const winners = standings.map((s) => s[0]);
  const runnersUp = standings.map((s) => s[1]);
  const thirdsSorted = [...standings.map((s) => s[2])].sort(compareStandings);
  const qualifyingThirds = thirdsSorted.slice(0, WORLDCUP_ADVANCING_THIRDS);
  const qualifiedIds = new Set(
    [...winners, ...runnersUp, ...qualifyingThirds].map((row) => row.team.id),
  );

  standings.forEach((rows, index) => {
    const groupId = groups[index].id;
    if (record) {
      record.groupTables.push({
        groupId,
        rows: rows.map(({ team, ...rest }) => ({ ...rest, teamId: team.id, qualified: qualifiedIds.has(team.id) })),
      });
    }
    if (groupId === userGroupId) {
      result.userGroup = rows.map((row, position) => ({
        teamId: row.team.id,
        position: position + 1,
        points: row.points,
        qualified: qualifiedIds.has(row.team.id),
      }));
    }
  });

  result.reachedR32 = qualifiedIds.has(USER_TEAM_ID);

  // The real FIFA 2026 bracket: group-position slots, the eight best thirds placed by the
  // assignment rules, then every later round wired by official match number.
  const rowsByGroup = new Map(groups.map((group, index) => [group.id, standings[index]]));
  const thirdAssignment = assignThirdPlaceSlots(qualifyingThirds.map((row) => row.team.groupId));
  const thirdTeams = new Map(qualifyingThirds.map((row) => [row.team.groupId, row.team]));

  const winnersByMatch = new Map<number, CompetitionTeam>();
  const losersByMatch = new Map<number, CompetitionTeam>();

  const resolve = (ref: SlotRef, matchNumber: number): CompetitionTeam => {
    let team: CompetitionTeam | undefined;
    if (ref.type === "group") team = rowsByGroup.get(ref.group)?.[ref.position - 1]?.team;
    else if (ref.type === "third") team = thirdTeams.get(thirdAssignment.byMatch.get(matchNumber) ?? "");
    else if (ref.type === "winner") team = winnersByMatch.get(ref.match);
    else team = losersByMatch.get(ref.match);
    if (!team) throw new Error(`Cannot resolve bracket slot for match ${matchNumber}: ${JSON.stringify(ref)}`);
    return team;
  };

  for (const match of BRACKET) {
    const a = resolve(match.a, match.number);
    const b = resolve(match.b, match.number);
    const outcome = simulateKnockout(rng, a, b);
    settle(
      a,
      b,
      match.round,
      match.number,
      outcome.goalsA,
      outcome.goalsB,
      { a: outcome.regulationA, b: outcome.regulationB },
      { extraTime: outcome.wentToExtraTime, penalties: outcome.wentToPenalties, winnerIsA: outcome.winner === "A" },
    );
    winnersByMatch.set(match.number, outcome.winner === "A" ? a : b);
    losersByMatch.set(match.number, outcome.winner === "A" ? b : a);
  }

  const finalTeam = winnersByMatch.get(104)!;
  const thirdPlaceTeam = winnersByMatch.get(103)!;
  const playedIn = (matchNumbers: number[]) => matchNumbers.some((n) => winnersByMatch.get(n)?.isUser);
  // A team "reached" a round if it won the match feeding into it.
  result.reachedR16 = playedIn(BRACKET.filter((m) => m.round === "r32").map((m) => m.number));
  result.reachedQF = playedIn(BRACKET.filter((m) => m.round === "r16").map((m) => m.number));
  result.reachedSF = playedIn(BRACKET.filter((m) => m.round === "qf").map((m) => m.number));
  result.reachedFinal = playedIn([101, 102]);
  result.champion = finalTeam.isUser;
  result.thirdPlace = thirdPlaceTeam.isUser;
  result.championId = finalTeam.id;

  if (record) {
    record.championId = finalTeam.id;
    record.runnerUpId = losersByMatch.get(104)!.id;
    record.thirdPlaceId = thirdPlaceTeam.id;
  }

  result.finish = result.champion
    ? "champion"
    : result.reachedFinal
      ? "final"
      : result.reachedSF
        ? "sf"
        : result.reachedQF
          ? "qf"
          : result.reachedR16
            ? "r16"
            : result.reachedR32
              ? "r32"
              : "group";

  return result;
}
