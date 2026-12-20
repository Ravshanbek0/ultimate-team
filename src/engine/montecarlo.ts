import type { OpponentTeam } from "./types";
import { createRng } from "./rng";
import type { XIEntry, TeamStrength } from "./strength";
import { computeTeamStrength } from "./strength";
import {
  type Group,
  buildCompetitionTeams,
  drawGroups,
  pickDefaultReplacedTeamId,
  simulateWorldCupOnce,
} from "./worldcup";
import { MONTE_CARLO_RUNS } from "./config";

export interface WorldCupMonteCarloInput {
  seed: string;
  xi: XIEntry[];
  opponents: OpponentTeam[];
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
}

export function runWorldCupMonteCarlo(input: WorldCupMonteCarloInput): WorldCupMonteCarloResult {
  const runs = input.runs ?? MONTE_CARLO_RUNS;
  const rng = createRng(input.seed);

  const userStrength: TeamStrength = computeTeamStrength(input.xi);
  const replacedTeamId = input.replacedTeamId ?? pickDefaultReplacedTeamId(rng, input.opponents);
  const teams = buildCompetitionTeams(input.opponents, userStrength, input.userTeamName, replacedTeamId);
  const groups = drawGroups(rng, teams);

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

  const progressStep = Math.max(1, Math.floor(runs / 10));

  for (let i = 0; i < runs; i++) {
    const run = simulateWorldCupOnce(rng, groups, input.xi);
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
  };
}
