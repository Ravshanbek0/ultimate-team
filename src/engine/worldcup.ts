import type { OpponentTeam } from "./types";
import { type RNG, shuffleInPlace } from "./rng";
import { simulateMatch, simulateKnockout } from "./match";
import { type XIEntry, type TeamStrength, pickScorer } from "./strength";
import { WORLDCUP_GROUPS, WORLDCUP_ADVANCING_THIRDS } from "./config";

export const USER_TEAM_ID = "USER";

export interface CompetitionTeam {
  id: string;
  name: string;
  attack: number;
  defense: number;
  gk: number;
  pot: 1 | 2 | 3 | 4;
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

/**
 * Builds the 48-team field: every opponent except `replacedTeamId`, plus the user's XI
 * standing in that team's pot slot. Defaults to a random pot-4 team when none is given.
 */
export function buildCompetitionTeams(
  opponents: OpponentTeam[],
  userStrength: TeamStrength,
  userTeamName: string,
  replacedTeamId: string,
): CompetitionTeam[] {
  const replaced = opponents.find((o) => o.id === replacedTeamId);
  if (!replaced) throw new Error(`Unknown replacedTeamId: ${replacedTeamId}`);

  const teams: CompetitionTeam[] = opponents
    .filter((o) => o.id !== replacedTeamId)
    .map((o) => ({
      id: o.id,
      name: o.name,
      attack: o.attack,
      defense: o.defense,
      gk: o.defense,
      pot: o.pot ?? 4,
      isUser: false,
    }));

  teams.push({
    id: USER_TEAM_ID,
    name: userTeamName,
    attack: userStrength.attack,
    defense: userStrength.defense,
    gk: userStrength.gk,
    pot: replaced.pot ?? 4,
    isUser: true,
  });

  return teams;
}

export function pickDefaultReplacedTeamId(rng: RNG, opponents: OpponentTeam[]): string {
  const pot4 = opponents.filter((o) => (o.pot ?? 4) === 4);
  const pool = pot4.length > 0 ? pot4 : opponents;
  const index = Math.floor(rng() * pool.length);
  return pool[index].id;
}

/** One fixed pot-based draw into 12 groups of 4. Re-used across every Monte Carlo run. */
export function drawGroups(rng: RNG, teams: CompetitionTeam[]): Group[] {
  const pots: Record<1 | 2 | 3 | 4, CompetitionTeam[]> = { 1: [], 2: [], 3: [], 4: [] };
  for (const team of teams) pots[team.pot].push(team);
  for (const pot of [1, 2, 3, 4] as const) shuffleInPlace(rng, pots[pot]);

  const groups: Group[] = Array.from({ length: WORLDCUP_GROUPS }, (_, i) => ({
    id: String.fromCharCode(65 + i),
    teams: [],
  }));

  for (const pot of [1, 2, 3, 4] as const) {
    pots[pot].forEach((team, idx) => {
      groups[idx % WORLDCUP_GROUPS].teams.push(team);
    });
  }

  return groups;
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
export function simulateWorldCupOnce(rng: RNG, groups: Group[], userXi: XIEntry[]): WorldCupRunResult {
  const result = emptyResult();

  const recordUserGoals = (team: CompetitionTeam, opponent: CompetitionTeam, goalsFor: number, goalsAgainst: number) => {
    if (!team.isUser) return;
    result.goalsFor += goalsFor;
    result.goalsAgainst += goalsAgainst;
    for (let i = 0; i < goalsFor; i++) {
      const scorerId = pickScorer(rng, userXi);
      result.scorerGoals[scorerId] = (result.scorerGoals[scorerId] ?? 0) + 1;
    }
    void opponent;
  };

  const standings: GroupStanding[][] = groups.map((group) => {
    const table = new Map<string, GroupStanding>();
    for (const team of group.teams) table.set(team.id, { team, played: 0, points: 0, goalsFor: 0, goalsAgainst: 0 });

    for (let i = 0; i < group.teams.length; i++) {
      for (let j = i + 1; j < group.teams.length; j++) {
        const a = group.teams[i];
        const b = group.teams[j];
        const { goalsA, goalsB } = simulateMatch(rng, a, b, false, false);
        recordUserGoals(a, b, goalsA, goalsB);
        recordUserGoals(b, a, goalsB, goalsA);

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

  const playKnockoutRound = (teams: CompetitionTeam[]): { winners: CompetitionTeam[]; losers: CompetitionTeam[] } => {
    const roundWinners: CompetitionTeam[] = [];
    const roundLosers: CompetitionTeam[] = [];
    for (const [a, b] of pairBracket(teams)) {
      const outcome = simulateKnockout(rng, a, b);
      recordUserGoals(a, b, outcome.goalsA, outcome.goalsB);
      recordUserGoals(b, a, outcome.goalsB, outcome.goalsA);
      const winner = outcome.winner === "A" ? a : b;
      const loser = outcome.winner === "A" ? b : a;
      roundWinners.push(winner);
      roundLosers.push(loser);
    }
    return { winners: roundWinners, losers: roundLosers };
  };

  const r32 = playKnockoutRound(seeded);
  if (!r32.winners.some((t) => t.isUser)) return result;
  result.reachedR16 = true;

  const r16 = playKnockoutRound(r32.winners);
  if (!r16.winners.some((t) => t.isUser)) return result;
  result.reachedQF = true;

  const qf = playKnockoutRound(r16.winners);
  if (!qf.winners.some((t) => t.isUser)) return result;
  result.reachedSF = true;

  const sf = playKnockoutRound(qf.winners);
  if (sf.winners.some((t) => t.isUser)) {
    result.reachedFinal = true;
    const final = playKnockoutRound(sf.winners);
    if (final.winners.some((t) => t.isUser)) result.champion = true;
    return result;
  }

  if (sf.losers.some((t) => t.isUser)) {
    const thirdPlaceMatch = playKnockoutRound(sf.losers);
    if (thirdPlaceMatch.winners.some((t) => t.isUser)) result.thirdPlace = true;
  }

  return result;
}
