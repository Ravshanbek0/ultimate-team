import type { Player, Squad } from "./types";
import { createRng } from "./rng";
import { summarizeDuels, type DuelSummary } from "./duelSummary";
import { MONTE_CARLO_RUNS, USER_EDGE } from "./config";
import { type XIEntry, computeTeamStrength, pickScorer } from "./strength";
import { pickBestXI } from "./worldcup";
import { lineAverage } from "./report";
import {
  UCL_FINISH_ORDER,
  UCL_TEAMS,
  type UclFinish,
  type UclRunResult,
  type UclTeam,
  simulateUclOnce,
} from "./ucl";
import type { PositionLine } from "./types";

export const UCL_USER_ID = "USER";

export interface UclMonteCarloInput {
  seed: string;
  xi: XIEntry[];
  squads: Squad[];
  players: Player[];
  /** Pot number ("1".."4") -> the clubs (squad ids) in it. */
  pots: Record<string, string[]>;
  userTeamName: string;
  /** The club whose place in the draw the user's XI takes. Random when omitted. */
  replacedTeamId?: string;
  runs?: number;
  onProgress?: (completed: number, total: number) => void;
}

export interface UclTeamSummary {
  id: string;
  name: string;
  pot: 1 | 2 | 3 | 4;
  isUser: boolean;
  attack: number;
  defense: number;
  power: number;
  /** 1 = strongest of the 36. */
  rank: number;
}

export type UclScenarioKind = "likely" | "best" | "worst";

/** One whole season that really happened in the simulation, picked to illustrate a kind of outcome. */
export interface UclScenario {
  kind: UclScenarioKind;
  finish: UclFinish;
  run: UclRunResult;
  /** Goals by the user's players over the season, most first. */
  scorers: { playerId: string; goals: number }[];
}

export interface UclLine {
  line: PositionLine;
  mine: number;
  field: number;
}

export interface UclMonteCarloResult {
  runs: number;
  replacedTeamId: string;
  teams: UclTeamSummary[];
  /** Where the user's season ends; sums to 1. */
  finishProbabilities: Record<UclFinish, number>;
  /** The median finish: the first stage at which half of the runs have ended. */
  expectedFinish: UclFinish;
  /** Chance to finish each league-phase position, index 0 = 1st ... 35 = 36th. */
  positionProbabilities: number[];
  avgPosition: number;
  avgPoints: number;
  avgWins: number;
  avgDraws: number;
  avgLosses: number;
  avgGoalsFor: number;
  avgGoalsAgainst: number;
  /** Chance to reach each round (league phase survivors count for "playoff or better"). */
  directR16: number;
  playoff: number;
  reachedR16: number;
  reachedQF: number;
  reachedSF: number;
  reachedFinal: number;
  champion: number;
  /** Average goals per season, whole competition. */
  topScorers: { playerId: string; avgGoals: number }[];
  titleOdds: { teamId: string; probability: number }[];
  lines: UclLine[];
  /** What the individual duels and style fit mean for the user's XI across the other 35 clubs (engine/duelSummary.ts). */
  duels: DuelSummary;
  scenarios: UclScenario[];
}

const runSeed = (seed: string, i: number) => `${seed}#run${i}`;
const detailSeed = (seed: string, i: number) => `${seed}#detail${i}`;
const LINES: PositionLine[] = ["GK", "DEF", "MID", "FWD"];

/** The 36 clubs: every real club except the replaced one, whose pot the user's XI takes over. */
export function buildUclTeams(
  squads: Squad[],
  playersBySquad: Map<string, Player[]>,
  potOf: Map<string, 1 | 2 | 3 | 4>,
  userXi: XIEntry[],
  userTeamName: string,
  replacedTeamId: string,
): UclTeam[] {
  const replaced = squads.find((s) => s.id === replacedTeamId);
  if (!replaced) throw new Error(`Unknown replacedTeamId: ${replacedTeamId}`);
  const teams: UclTeam[] = squads
    .filter((s) => s.id !== replacedTeamId)
    .map((s) => {
      const xi = pickBestXI(playersBySquad.get(s.id) ?? []);
      const strength = computeTeamStrength(xi);
      return { id: s.id, name: s.name, pot: potOf.get(s.id) ?? 4, attack: strength.attack, defense: strength.defense, gk: strength.gk, isUser: false, xi };
    });
  const strength = computeTeamStrength(userXi);
  strength.attack += USER_EDGE;
  strength.defense += USER_EDGE;
  teams.push({
    id: UCL_USER_ID,
    name: userTeamName,
    pot: potOf.get(replacedTeamId) ?? 4,
    attack: strength.attack,
    defense: strength.defense,
    gk: strength.gk,
    isUser: true,
    xi: userXi,
  });
  return teams;
}

/** Goals the user's side scored over the season, with a scorer for each (purely descriptive, own rng). */
function userScorerGoals(run: UclRunResult, userXi: XIEntry[], detail: () => number): Record<string, number> {
  const goals: Record<string, number> = {};
  const credit = (n: number) => {
    for (let g = 0; g < n; g++) {
      const id = pickScorer(detail, userXi);
      goals[id] = (goals[id] ?? 0) + 1;
    }
  };
  for (const m of run.matches) {
    if (m.homeId === UCL_USER_ID) credit(m.homeGoals);
    else if (m.awayId === UCL_USER_ID) credit(m.awayGoals);
  }
  for (const tie of run.ties) {
    for (const leg of tie.legs) {
      if (leg.homeId === UCL_USER_ID) credit(leg.homeGoals);
      else if (leg.awayId === UCL_USER_ID) credit(leg.awayGoals);
    }
  }
  return goals;
}

export function runUclMonteCarlo(input: UclMonteCarloInput): UclMonteCarloResult {
  const runs = input.runs ?? MONTE_CARLO_RUNS;
  const setupRng = createRng(input.seed);
  const playersById = new Map(input.players.map((p) => [p.id, p]));
  const playersBySquad = new Map(
    input.squads.map((s) => [s.id, s.playerIds.map((id) => playersById.get(id)).filter((p): p is Player => p !== undefined)]),
  );
  const potOf = new Map<string, 1 | 2 | 3 | 4>();
  for (const [pot, ids] of Object.entries(input.pots)) for (const id of ids) potOf.set(id, Number(pot) as 1 | 2 | 3 | 4);

  const replacedTeamId = input.replacedTeamId ?? input.squads[Math.floor(setupRng() * input.squads.length)].id;
  const teams = buildUclTeams(input.squads, playersBySquad, potOf, input.xi, input.userTeamName, replacedTeamId);

  const finishCounts = Object.fromEntries(UCL_FINISH_ORDER.map((f) => [f, 0])) as Record<UclFinish, number>;
  const firstRunByFinish: Partial<Record<UclFinish, number>> = {};
  const positionCounts = new Array<number>(UCL_TEAMS).fill(0);
  const championCounts = new Map<string, number>();
  const scorerTotals = new Map<string, number>();
  let points = 0, wins = 0, draws = 0, losses = 0, goalsFor = 0, goalsAgainst = 0, positionSum = 0;
  const progressStep = Math.max(1, Math.floor(runs / 10));

  for (let i = 0; i < runs; i++) {
    const run = simulateUclOnce(createRng(runSeed(input.seed, i)), teams);
    const finish = run.finishOf[UCL_USER_ID];
    finishCounts[finish]++;
    if (firstRunByFinish[finish] === undefined) firstRunByFinish[finish] = i;
    const position = run.table.findIndex((r) => r.teamId === UCL_USER_ID);
    const row = run.table[position];
    positionCounts[position]++;
    positionSum += position + 1;
    points += row.points; wins += row.won; draws += row.drawn; losses += row.lost;
    goalsFor += row.goalsFor; goalsAgainst += row.goalsAgainst;
    championCounts.set(run.championId, (championCounts.get(run.championId) ?? 0) + 1);
    const goals = userScorerGoals(run, input.xi, createRng(detailSeed(input.seed, i)));
    for (const [id, g] of Object.entries(goals)) scorerTotals.set(id, (scorerTotals.get(id) ?? 0) + g);
    if (input.onProgress && ((i + 1) % progressStep === 0 || i === runs - 1)) input.onProgress(i + 1, runs);
  }

  const share = (...stages: UclFinish[]) => stages.reduce((sum, f) => sum + finishCounts[f], 0) / runs;
  const finishProbabilities = Object.fromEntries(UCL_FINISH_ORDER.map((f) => [f, finishCounts[f] / runs])) as Record<UclFinish, number>;
  let cumulative = 0;
  let expectedFinish: UclFinish = "champion";
  for (const f of UCL_FINISH_ORDER) {
    cumulative += finishCounts[f];
    if (cumulative >= runs / 2) { expectedFinish = f; break; }
  }

  const played = UCL_FINISH_ORDER.filter((f) => finishCounts[f] > 0);
  const picks: { kind: UclScenarioKind; finish: UclFinish }[] = [
    { kind: "likely", finish: expectedFinish },
    { kind: "best", finish: played[played.length - 1] },
    { kind: "worst", finish: played[0] },
  ];
  const seen = new Set<number>();
  const scenarios: UclScenario[] = [];
  for (const { kind, finish } of picks) {
    const index = firstRunByFinish[finish]!;
    if (seen.has(index)) continue;
    seen.add(index);
    const run = simulateUclOnce(createRng(runSeed(input.seed, index)), teams);
    const goals = userScorerGoals(run, input.xi, createRng(detailSeed(input.seed, index)));
    const scorers = Object.entries(goals).map(([playerId, g]) => ({ playerId, goals: g })).sort((a, b) => b.goals - a.goals);
    scenarios.push({ kind, finish, run, scorers });
  }

  const rows = teams.map((t) => ({ id: t.id, name: t.name, pot: t.pot, isUser: t.isUser, attack: t.attack, defense: t.defense, power: (t.attack + t.defense) / 2 }));
  const ranked = [...rows].sort((a, b) => b.power - a.power || a.name.localeCompare(b.name));
  const summary: UclTeamSummary[] = rows.map((r) => ({ ...r, rank: ranked.findIndex((x) => x.id === r.id) + 1 }));

  const npcs = teams.filter((t) => !t.isUser);
  const lines: UclLine[] = LINES.flatMap((line) => {
    const mine = lineAverage(input.xi, line);
    if (mine === null) return [];
    const others = npcs.map((t) => lineAverage(t.xi, line)).filter((v): v is number => v !== null);
    return [{ line, mine, field: others.reduce((a, b) => a + b, 0) / (others.length || 1) }];
  });

  return {
    runs,
    replacedTeamId,
    teams: summary,
    finishProbabilities,
    expectedFinish,
    positionProbabilities: positionCounts.map((n) => n / runs),
    avgPosition: positionSum / runs,
    avgPoints: points / runs,
    avgWins: wins / runs,
    avgDraws: draws / runs,
    avgLosses: losses / runs,
    avgGoalsFor: goalsFor / runs,
    avgGoalsAgainst: goalsAgainst / runs,
    directR16: positionCounts.slice(0, 8).reduce((a, b) => a + b, 0) / runs,
    playoff: positionCounts.slice(8, 24).reduce((a, b) => a + b, 0) / runs,
    reachedR16: share("r16", "qf", "sf", "final", "champion"),
    reachedQF: share("qf", "sf", "final", "champion"),
    reachedSF: share("sf", "final", "champion"),
    reachedFinal: share("final", "champion"),
    champion: share("champion"),
    topScorers: Array.from(scorerTotals.entries()).map(([playerId, t]) => ({ playerId, avgGoals: t / runs })).sort((a, b) => b.avgGoals - a.avgGoals),
    titleOdds: Array.from(championCounts.entries()).map(([teamId, n]) => ({ teamId, probability: n / runs })).sort((a, b) => b.probability - a.probability),
    lines,
    duels: summarizeDuels(
      input.xi,
      teams.filter((x) => !x.isUser).map((x) => ({ id: x.id, name: x.name, xi: x.xi, power: (x.attack + x.defense) / 2 })),
    ),
    scenarios,
  };
}
