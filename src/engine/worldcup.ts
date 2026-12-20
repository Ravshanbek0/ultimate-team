import type { Player, Squad } from "./types";
import { type RNG } from "./rng";
import { simulateMatch, simulateKnockout } from "./match";
import {
  type XIEntry,
  type TeamStrength,
  computeTeamStrength,
  effectiveRating,
  pickScorer,
} from "./strength";
import { FORMATIONS, DEFAULT_FORMATION } from "./formations";
import { WORLDCUP_ADVANCING_THIRDS } from "./config";

export const USER_TEAM_ID = "USER";

export interface CompetitionTeam {
  id: string;
  name: string;
  attack: number;
  defense: number;
  gk: number;
  groupId: string;
  isUser: boolean;
}

export interface Group {
  id: string;
  teams: CompetitionTeam[];
}

export interface GroupStanding {
  team: CompetitionTeam;
  played: number;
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
): CompetitionTeam[] {
  const replaced = squads.find((s) => s.id === replacedSquadId);
  if (!replaced) throw new Error(`Unknown replacedSquadId: ${replacedSquadId}`);

  const teams: CompetitionTeam[] = squads
    .filter((s) => s.id !== replacedSquadId)
    .map((s) => {
      const strength = computeNpcStrength(playersBySquad.get(s.id) ?? []);
      return {
        id: s.id,
        name: s.name,
        attack: strength.attack,
        defense: strength.defense,
        gk: strength.gk,
        groupId: groupOf.get(s.id) ?? "?",
        isUser: false,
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

function compareStandings(a: GroupStanding, b: GroupStanding): number {
  if (b.points !== a.points) return b.points - a.points;
  const gdA = a.goalsFor - a.goalsAgainst;
  const gdB = b.goalsFor - b.goalsAgainst;
  if (gdB !== gdA) return gdB - gdA;
  return b.goalsFor - a.goalsFor;
}

function pairBracket<T>(ranked: T[]): [T, T][] {
  const pairs: [T, T][] = [];
  for (let i = 0; i < ranked.length / 2; i++) {
    pairs.push([ranked[i], ranked[ranked.length - 1 - i]]);
  }
  return pairs;
}

export interface WorldCupRunResult {
  reachedR32: boolean;
  reachedR16: boolean;
  reachedQF: boolean;
  reachedSF: boolean;
  reachedFinal: boolean;
  champion: boolean;
  thirdPlace: boolean;
  goalsFor: number;
  goalsAgainst: number;
  scorerGoals: Record<string, number>;
}

export type MatchRound = "group" | "r32" | "r16" | "qf" | "sf" | "final" | "thirdPlace";

export interface UserMatchLog {
  round: MatchRound;
  opponentName: string;
  goalsFor: number;
  goalsAgainst: number;
  wentToExtraTime: boolean;
  wentToPenalties: boolean;
  /** Only meaningful when `wentToPenalties`: did the user's team win the shootout? */
  wonShootout: boolean;
}

function emptyResult(): WorldCupRunResult {
  return {
    reachedR32: false,
    reachedR16: false,
    reachedQF: false,
    reachedSF: false,
    reachedFinal: false,
    champion: false,
    thirdPlace: false,
    goalsFor: 0,
    goalsAgainst: 0,
    scorerGoals: {},
  };
}

/** Simulates one full World Cup from a fixed group draw. Random per call via `rng`. */
export function simulateWorldCupOnce(
  rng: RNG,
  groups: Group[],
  userXi: XIEntry[],
  onUserMatch?: (log: UserMatchLog) => void,
): WorldCupRunResult {
  const result = emptyResult();

  const recordUserGoals = (
    team: CompetitionTeam,
    opponent: CompetitionTeam,
    goalsFor: number,
    goalsAgainst: number,
    round: MatchRound,
    wentToExtraTime = false,
    wentToPenalties = false,
    wonShootout = false,
  ) => {
    if (!team.isUser) return;
    result.goalsFor += goalsFor;
    result.goalsAgainst += goalsAgainst;
    for (let i = 0; i < goalsFor; i++) {
      const scorerId = pickScorer(rng, userXi);
      result.scorerGoals[scorerId] = (result.scorerGoals[scorerId] ?? 0) + 1;
    }
    onUserMatch?.({ round, opponentName: opponent.name, goalsFor, goalsAgainst, wentToExtraTime, wentToPenalties, wonShootout });
  };

  const standings: GroupStanding[][] = groups.map((group) => {
    const table = new Map<string, GroupStanding>();
    for (const team of group.teams) table.set(team.id, { team, played: 0, points: 0, goalsFor: 0, goalsAgainst: 0 });

    for (let i = 0; i < group.teams.length; i++) {
      for (let j = i + 1; j < group.teams.length; j++) {
        const a = group.teams[i];
        const b = group.teams[j];
        const { goalsA, goalsB } = simulateMatch(rng, a, b, false, false);
        recordUserGoals(a, b, goalsA, goalsB, "group");
        recordUserGoals(b, a, goalsB, goalsA, "group");

        const rowA = table.get(a.id)!;
        rowA.played += 1;
        rowA.goalsFor += goalsA;
        rowA.goalsAgainst += goalsB;
        rowA.points += goalsA > goalsB ? 3 : goalsA === goalsB ? 1 : 0;

        const rowB = table.get(b.id)!;
        rowB.played += 1;
        rowB.goalsFor += goalsB;
        rowB.goalsAgainst += goalsA;
        rowB.points += goalsB > goalsA ? 3 : goalsB === goalsA ? 1 : 0;
      }
    }

    return Array.from(table.values()).sort(compareStandings);
  });

  const winners = standings.map((s) => s[0]);
  const runnersUp = standings.map((s) => s[1]);
  const thirdsSorted = [...standings.map((s) => s[2])].sort(compareStandings);
  const qualifyingThirds = thirdsSorted.slice(0, WORLDCUP_ADVANCING_THIRDS);

  const userQualified =
    winners.some((s) => s.team.isUser) ||
    runnersUp.some((s) => s.team.isUser) ||
    qualifyingThirds.some((s) => s.team.isUser);

  result.reachedR32 = userQualified;
  if (!userQualified) return result;

  const seeded = [...[...winners].sort(compareStandings), ...[...runnersUp].sort(compareStandings), ...qualifyingThirds].map(
    (s) => s.team,
  );

  const playKnockoutRound = (
    teams: CompetitionTeam[],
    round: MatchRound,
  ): { winners: CompetitionTeam[]; losers: CompetitionTeam[] } => {
    const roundWinners: CompetitionTeam[] = [];
    const roundLosers: CompetitionTeam[] = [];
    for (const [a, b] of pairBracket(teams)) {
      const outcome = simulateKnockout(rng, a, b);
      recordUserGoals(
        a,
        b,
        outcome.goalsA,
        outcome.goalsB,
        round,
        outcome.wentToExtraTime,
        outcome.wentToPenalties,
        outcome.winner === "A",
      );
      recordUserGoals(
        b,
        a,
        outcome.goalsB,
        outcome.goalsA,
        round,
        outcome.wentToExtraTime,
        outcome.wentToPenalties,
        outcome.winner === "B",
      );
      const winner = outcome.winner === "A" ? a : b;
      const loser = outcome.winner === "A" ? b : a;
      roundWinners.push(winner);
      roundLosers.push(loser);
    }
    return { winners: roundWinners, losers: roundLosers };
  };

  const r32 = playKnockoutRound(seeded, "r32");
  if (!r32.winners.some((t) => t.isUser)) return result;
  result.reachedR16 = true;

  const r16 = playKnockoutRound(r32.winners, "r16");
  if (!r16.winners.some((t) => t.isUser)) return result;
  result.reachedQF = true;

  const qf = playKnockoutRound(r16.winners, "qf");
  if (!qf.winners.some((t) => t.isUser)) return result;
  result.reachedSF = true;

  const sf = playKnockoutRound(qf.winners, "sf");
  if (sf.winners.some((t) => t.isUser)) {
    result.reachedFinal = true;
    const final = playKnockoutRound(sf.winners, "final");
    if (final.winners.some((t) => t.isUser)) result.champion = true;
    return result;
  }

  if (sf.losers.some((t) => t.isUser)) {
    const thirdPlaceMatch = playKnockoutRound(sf.losers, "thirdPlace");
    if (thirdPlaceMatch.winners.some((t) => t.isUser)) result.thirdPlace = true;
  }

  return result;
}
