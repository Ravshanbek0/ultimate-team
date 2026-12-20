import type { Player, Squad } from "./types";
import { createRng } from "./rng";
import type { XIEntry, TeamStrength } from "./strength";
import { computeTeamStrength } from "./strength";
import {
  type Group,
  type UserMatchLog,
  buildCompetitionTeams,
  buildFixedGroups,
  pickRandomReplacedSquadId,
  simulateWorldCupOnce,
} from "./worldcup";
import { MONTE_CARLO_RUNS } from "./config";

export interface WorldCupMonteCarloInput {
  seed: string;
  xi: XIEntry[];
  squads: Squad[];
  players: Player[];
  groups: { id: string; teamIds: string[] }[];
  userTeamName: string;
  replacedTeamId?: string;
  runs?: number;
  onProgress?: (completed: number, total: number) => void;
}

export interface StageProbabilities {
  roundOf32: number;
  roundOf16: number;
  quarterfinal: number;
  semifinal: number;
  final: number;
  champion: number;
  thirdPlace: number;
}

export interface TopScorer {
  playerId: string;
  avgGoals: number;
}

export interface WorldCupMonteCarloResult {
  runs: number;
  groups: Group[];
  replacedTeamId: string;
  stageProbabilities: StageProbabilities;
  avgGoalsFor: number;
  avgGoalsAgainst: number;
  topScorers: TopScorer[];
  /** One concrete, played-out tournament (same fixed group draw), shown as a sample story. */
  sampleMatches: UserMatchLog[];
}

export function runWorldCupMonteCarlo(input: WorldCupMonteCarloInput): WorldCupMonteCarloResult {
  const runs = input.runs ?? MONTE_CARLO_RUNS;
  const rng = createRng(input.seed);

  const playersById = new Map(input.players.map((p) => [p.id, p]));
  const playersBySquad = new Map(
    input.squads.map((squad) => [
      squad.id,
      squad.playerIds.map((id) => playersById.get(id)).filter((p): p is Player => p !== undefined),
    ]),
  );
  const groupOf = new Map<string, string>();
  for (const group of input.groups) {
    for (const teamId of group.teamIds) groupOf.set(teamId, group.id);
  }

  const userStrength: TeamStrength = computeTeamStrength(input.xi);
  const replacedTeamId = input.replacedTeamId ?? pickRandomReplacedSquadId(rng, input.squads);
  const teams = buildCompetitionTeams(input.squads, playersBySquad, groupOf, userStrength, input.userTeamName, replacedTeamId);
  const groups = buildFixedGroups(teams);

  let r32 = 0;
  let r16 = 0;
  let qf = 0;
  let sf = 0;
  let final = 0;
  let champion = 0;
  let thirdPlace = 0;
  let goalsFor = 0;
  let goalsAgainst = 0;
  const scorerTotals = new Map<string, number>();
  const sampleMatches: UserMatchLog[] = [];

  const progressStep = Math.max(1, Math.floor(runs / 10));

  for (let i = 0; i < runs; i++) {
    const run = simulateWorldCupOnce(rng, groups, input.xi, i === 0 ? (log) => sampleMatches.push(log) : undefined);
    if (run.reachedR32) r32++;
    if (run.reachedR16) r16++;
    if (run.reachedQF) qf++;
    if (run.reachedSF) sf++;
    if (run.reachedFinal) final++;
    if (run.champion) champion++;
    if (run.thirdPlace) thirdPlace++;
    goalsFor += run.goalsFor;
    goalsAgainst += run.goalsAgainst;
    for (const [playerId, goals] of Object.entries(run.scorerGoals)) {
      scorerTotals.set(playerId, (scorerTotals.get(playerId) ?? 0) + goals);
    }

    if (input.onProgress && ((i + 1) % progressStep === 0 || i === runs - 1)) {
      input.onProgress(i + 1, runs);
    }
  }

  const topScorers: TopScorer[] = Array.from(scorerTotals.entries())
    .map(([playerId, total]) => ({ playerId, avgGoals: total / runs }))
    .sort((a, b) => b.avgGoals - a.avgGoals);

  return {
    runs,
    groups,
    replacedTeamId,
    stageProbabilities: {
      roundOf32: r32 / runs,
      roundOf16: r16 / runs,
      quarterfinal: qf / runs,
      semifinal: sf / runs,
      final: final / runs,
      champion: champion / runs,
      thirdPlace: thirdPlace / runs,
    },
    avgGoalsFor: goalsFor / runs,
    avgGoalsAgainst: goalsAgainst / runs,
    topScorers,
    sampleMatches,
  };
}
