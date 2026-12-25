import { summarizeDuels, type DuelSummary } from "./duelSummary";
import type { Player, Squad } from "./types";
import { createRng } from "./rng";
import type { XIEntry, TeamStrength } from "./strength";
import { computeTeamStrength } from "./strength";
import {
  FINISH_ORDER,
  USER_TEAM_ID,
  type Finish,
  type Group,
  type TournamentRecord,
  buildCompetitionTeams,
  buildFixedGroups,
  emptyRecord,
  pickRandomReplacedSquadId,
  simulateWorldCupOnce,
} from "./worldcup";
import {
  type GoldenBootEntry,
  type LineStrength,
  type PlayerReport,
  type TeamSummary,
  buildGoldenBoot,
  buildPlayerReport,
  lineStrengths,
  summarizeTeams,
} from "./report";
import { MONTE_CARLO_RUNS, USER_EDGE } from "./config";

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

export interface GroupForecastRow {
  teamId: string;
  avgPoints: number;
  advanceProbability: number;
  /** Probability of finishing 1st, 2nd, 3rd, 4th in the group. */
  positionProbabilities: [number, number, number, number];
}

export type ScenarioKind = "likely" | "best" | "worst";

/** One fully played-out tournament, chosen to illustrate a kind of outcome. */
export interface Scenario {
  kind: ScenarioKind;
  finish: Finish;
  record: TournamentRecord;
  playerReport: PlayerReport;
  goldenBoot: GoldenBootEntry[];
}

export interface WorldCupMonteCarloResult {
  runs: number;
  groups: Group[];
  replacedTeamId: string;
  stageProbabilities: StageProbabilities;
  avgGoalsFor: number;
  avgGoalsAgainst: number;
  topScorers: TopScorer[];
  /** Probability the user's tournament ends at each stage; sums to 1. */
  finishProbabilities: Record<Finish, number>;
  /** The typical (median) place where the user's tournament ends. */
  expectedFinish: Finish;
  /** Average per tournament. */
  avgWins: number;
  avgDraws: number;
  avgLosses: number;
  avgCleanSheets: number;
  avgGroupPoints: number;
  groupForecast: GroupForecastRow[];
  /** Everyone's chance to win the cup, strongest first (teams that never won are omitted). */
  titleOdds: { teamId: string; probability: number }[];
  teams: TeamSummary[];
  lines: LineStrength[];
  /** What the individual duels and style fit mean for the user's XI across the whole field (engine/duelSummary.ts). */
  duels: DuelSummary;
  /** Distinct, fully-played tournaments: most likely, best and worst case seen. */
  scenarios: Scenario[];
}

const runSeed = (seed: string, i: number) => `${seed}#run${i}`;
const detailSeed = (seed: string, i: number) => `${seed}#detail${i}`;

export function runWorldCupMonteCarlo(input: WorldCupMonteCarloInput): WorldCupMonteCarloResult {
  const runs = input.runs ?? MONTE_CARLO_RUNS;
  const setupRng = createRng(input.seed);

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

  const rawStrength = computeTeamStrength(input.xi);
  const userStrength: TeamStrength = { ...rawStrength, attack: rawStrength.attack + USER_EDGE, defense: rawStrength.defense + USER_EDGE };
  const replacedTeamId = input.replacedTeamId ?? pickRandomReplacedSquadId(setupRng, input.squads);
  const teams = buildCompetitionTeams(
    input.squads,
    playersBySquad,
    groupOf,
    userStrength,
    input.userTeamName,
    replacedTeamId,
    input.xi,
  );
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
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let cleanSheets = 0;
  const finishCounts = Object.fromEntries(FINISH_ORDER.map((f) => [f, 0])) as Record<Finish, number>;
  const firstRunByFinish: Partial<Record<Finish, number>> = {};
  const championCounts = new Map<string, number>();
  const scorerTotals = new Map<string, number>();
  const groupTally = new Map<string, { points: number; advanced: number; positions: [number, number, number, number] }>();

  const progressStep = Math.max(1, Math.floor(runs / 10));

  for (let i = 0; i < runs; i++) {
    const run = simulateWorldCupOnce(createRng(runSeed(input.seed, i)), groups, input.xi, {
      detailRng: createRng(detailSeed(input.seed, i)),
    });
    if (run.reachedR32) r32++;
    if (run.reachedR16) r16++;
    if (run.reachedQF) qf++;
    if (run.reachedSF) sf++;
    if (run.reachedFinal) final++;
    if (run.champion) champion++;
    if (run.thirdPlace) thirdPlace++;
    goalsFor += run.goalsFor;
    goalsAgainst += run.goalsAgainst;
    wins += run.wins;
    draws += run.draws;
    losses += run.losses;
    cleanSheets += run.cleanSheets;
    finishCounts[run.finish]++;
    if (firstRunByFinish[run.finish] === undefined) firstRunByFinish[run.finish] = i;
    championCounts.set(run.championId, (championCounts.get(run.championId) ?? 0) + 1);
    for (const [playerId, goals] of Object.entries(run.scorerGoals)) {
      scorerTotals.set(playerId, (scorerTotals.get(playerId) ?? 0) + goals);
    }
    for (const row of run.userGroup) {
      let tally = groupTally.get(row.teamId);
      if (!tally) {
        tally = { points: 0, advanced: 0, positions: [0, 0, 0, 0] };
        groupTally.set(row.teamId, tally);
      }
      tally.points += row.points;
      if (row.qualified) tally.advanced++;
      tally.positions[row.position - 1]++;
    }

    if (input.onProgress && ((i + 1) % progressStep === 0 || i === runs - 1)) {
      input.onProgress(i + 1, runs);
    }
  }

  const topScorers: TopScorer[] = Array.from(scorerTotals.entries())
    .map(([playerId, total]) => ({ playerId, avgGoals: total / runs }))
    .sort((a, b) => b.avgGoals - a.avgGoals);

  const finishProbabilities = Object.fromEntries(FINISH_ORDER.map((f) => [f, finishCounts[f] / runs])) as Record<Finish, number>;
  // The median finish: the first stage at which half of all runs have already ended. This is the
  // "typical" result. (The mode is misleading here: a team with a 17% title chance still has
  // "champion" as its single most common finish when its other outcomes are spread over five stages.)
  let cumulative = 0;
  let expectedFinish: Finish = FINISH_ORDER[FINISH_ORDER.length - 1];
  for (const f of FINISH_ORDER) {
    cumulative += finishCounts[f];
    if (cumulative >= runs / 2) {
      expectedFinish = f;
      break;
    }
  }

  const groupForecast: GroupForecastRow[] = Array.from(groupTally.entries())
    .map(([teamId, t]) => ({
      teamId,
      avgPoints: t.points / runs,
      advanceProbability: t.advanced / runs,
      positionProbabilities: t.positions.map((n) => n / runs) as [number, number, number, number],
    }))
    .sort((a, b) => b.avgPoints - a.avgPoints);

  const titleOdds = Array.from(championCounts.entries())
    .map(([teamId, n]) => ({ teamId, probability: n / runs }))
    .sort((a, b) => b.probability - a.probability);

  const played = FINISH_ORDER.filter((f) => finishCounts[f] > 0);
  const picks: { kind: ScenarioKind; finish: Finish }[] = [
    { kind: "likely", finish: expectedFinish },
    { kind: "best", finish: played[played.length - 1] },
    { kind: "worst", finish: played[0] },
  ];
  const seen = new Set<number>();
  const scenarios: Scenario[] = [];
  for (const { kind, finish } of picks) {
    const runIndex = firstRunByFinish[finish]!;
    if (seen.has(runIndex)) continue;
    seen.add(runIndex);
    // Replay that exact run (same outcome rng), this time writing the whole tournament down.
    const record = emptyRecord();
    simulateWorldCupOnce(createRng(runSeed(input.seed, runIndex)), groups, input.xi, {
      detailRng: createRng(detailSeed(input.seed, runIndex)),
      record,
    });
    scenarios.push({
      kind,
      finish,
      record,
      playerReport: buildPlayerReport(`${input.seed}#${kind}`, input.xi, record),
      goldenBoot: buildGoldenBoot(record),
    });
  }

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
    finishProbabilities,
    expectedFinish,
    avgWins: wins / runs,
    avgDraws: draws / runs,
    avgLosses: losses / runs,
    avgCleanSheets: cleanSheets / runs,
    avgGroupPoints: (groupTally.get(USER_TEAM_ID)?.points ?? 0) / runs,
    groupForecast,
    titleOdds,
    teams: summarizeTeams(teams),
    lines: lineStrengths(input.xi, teams),
    duels: summarizeDuels(
      input.xi,
      teams.filter((x) => !x.isUser).map((x) => ({ id: x.id, name: x.name, xi: x.xi, power: (x.attack + x.defense) / 2 })),
    ),
    scenarios,
  };
}
