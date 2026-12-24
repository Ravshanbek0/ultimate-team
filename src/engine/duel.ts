import type { Player, Position, PositionLine } from "./types";
import { createRng, mulberry32, weightedPick, type RNG } from "./rng";
import { computeLambda, simulateMatch, type Side } from "./match";
import { computeTeamStrength, effectiveRating, pickScorer, type XIEntry } from "./strength";
import { generateGoalEvents, generateMatchStats, type MatchStats } from "./matchEvents";
import { lineAverage } from "./report";
import { DEFENSE_WEIGHTS, DUEL_MODEL, PLAYER_RATING_MODEL, POSITION_LINES } from "./config";

/**
 * 1v1 duel match report. Pure and deterministic from the room seed and the two XIs, so both clients
 * compute the identical report. The score comes from the very same draw the plain `simulateMatch`
 * call always used (rng `seed + 1`, side A then side B), so the result hash both clients write is
 * unchanged. Everything else (who scored, assists, saves, cards, ratings, the explanation) is
 * descriptive: it is derived from a separate detail rng and can never change who wins.
 */

const SIDES: Side[] = ["A", "B"];
const LINES: PositionLine[] = ["GK", "DEF", "MID", "FWD"];
const round1 = (n: number) => Math.round(n * 10) / 10;
const other = (side: Side): Side => (side === "A" ? "B" : "A");

export type DuelMoment =
  | { kind: "goal"; minute: number; side: Side; scorerId: string; assistId: string | null; scoreA: number; scoreB: number }
  | { kind: "save"; minute: number; side: Side; shooterId: string; keeperId: string }
  | { kind: "yellow"; minute: number; side: Side; playerId: string };

export interface DuelPlayerRow {
  playerId: string;
  side: Side;
  /** The slot the player lined up in. */
  position: Position;
  /** Match rating on a 0-10 scale. */
  rating: number;
  goals: number;
  assists: number;
  isMotm: boolean;
}

/** A finding about a team or a reason for the result: a code the UI turns into text, plus values. */
export interface DuelFinding {
  code: string;
  params: Record<string, string | number>;
}

export interface DuelReason extends DuelFinding {
  /** The team the reason is about; `null` for a reason about the match as a whole. */
  side: Side | null;
}

export interface DuelSideProfile {
  attack: number;
  defense: number;
  gk: number;
  /** Average effective rating of the team's players on each line. */
  lineAvg: Record<PositionLine, number>;
  strengths: DuelFinding[];
  weaknesses: DuelFinding[];
}

export interface DuelReport {
  goalsA: number;
  goalsB: number;
  winner: Side | null;
  moments: DuelMoment[];
  stats: MatchStats;
  players: DuelPlayerRow[];
  motmId: string | null;
  profiles: Record<Side, DuelSideProfile>;
  reasons: DuelReason[];
}

function goalkeeperOf(xi: XIEntry[]): Player | null {
  return xi.find(({ slot }) => slot.position === "GK")?.player ?? null;
}

function pickYellowCardPlayer(rng: RNG, xi: XIEntry[]): string | null {
  const field = xi.filter(({ slot }) => slot.position !== "GK");
  if (field.length === 0) return null;
  const weights = field.map(({ slot }) => DEFENSE_WEIGHTS[slot.position] + 0.2);
  return field[weightedPick(rng, weights)].player.id;
}

function buildProfile(xi: XIEntry[], opponent: XIEntry[]): DuelSideProfile {
  const m = DUEL_MODEL;
  const strength = computeTeamStrength(xi);
  const lineAvg = {} as Record<PositionLine, number>;
  const edges: { line: PositionLine; edge: number }[] = [];
  for (const line of LINES) {
    const mine = lineAverage(xi, line);
    const theirs = lineAverage(opponent, line);
    lineAvg[line] = round1(mine ?? 0);
    if (mine !== null && theirs !== null) edges.push({ line, edge: mine - theirs });
  }

  const strengths: DuelFinding[] = [];
  const weaknesses: DuelFinding[] = [];

  edges
    .filter((e) => e.edge >= m.LINE_EDGE_MIN)
    .sort((a, b) => b.edge - a.edge)
    .slice(0, 2)
    .forEach((e) => strengths.push({ code: "line_strong", params: { line: e.line, diff: round1(e.edge) } }));
  edges
    .filter((e) => e.edge <= -m.LINE_EDGE_MIN)
    .sort((a, b) => a.edge - b.edge)
    .slice(0, 2)
    .forEach((e) => weaknesses.push({ code: "line_weak", params: { line: e.line, diff: round1(-e.edge) } }));

  const rated = xi.map((entry) => ({ entry, value: effectiveRating(entry.player, entry.slot.position) }));
  if (rated.length > 0) {
    const best = rated.reduce((a, b) => (b.value > a.value ? b : a));
    if (best.value >= m.STAR_RATING_MIN) {
      strengths.push({ code: "star", params: { name: best.entry.player.name, rating: Math.round(best.value) } });
    }
    const average = rated.reduce((sum, r) => sum + r.value, 0) / rated.length;
    const worst = rated.reduce((a, b) => (b.value < a.value ? b : a));
    if (average - worst.value >= m.WEAK_LINK_GAP) {
      weaknesses.push({
        code: "weak_link",
        params: { name: worst.entry.player.name, rating: Math.round(worst.value), position: worst.entry.slot.position },
      });
    }
    const misplaced = rated
      .filter((r) => r.entry.player.rating - r.value >= m.OUT_OF_POSITION_LOSS)
      .sort((a, b) => b.entry.player.rating - b.value - (a.entry.player.rating - a.value))[0];
    if (misplaced) {
      weaknesses.push({
        code: "out_of_position",
        params: {
          name: misplaced.entry.player.name,
          position: misplaced.entry.slot.position,
          natural: misplaced.entry.player.positions[0],
          lost: Math.round(misplaced.entry.player.rating - misplaced.value),
        },
      });
    }
  }

  if (strengths.length === 0) strengths.push({ code: "balanced", params: {} });
  if (weaknesses.length === 0) weaknesses.push({ code: "no_weakness", params: {} });

  return {
    attack: round1(strength.attack),
    defense: round1(strength.defense),
    gk: round1(strength.gk),
    lineAvg,
    strengths,
    weaknesses,
  };
}

interface ReasonContext {
  goalsA: number;
  goalsB: number;
  xg: Record<Side, number>;
  power: Record<Side, number>;
  profiles: Record<Side, DuelSideProfile>;
  xi: Record<Side, XIEntry[]>;
  moments: DuelMoment[];
  playerName: (id: string) => string;
  motmId: string | null;
  motmSide: Side | null;
}

function buildReasons(ctx: ReasonContext): DuelReason[] {
  const m = DUEL_MODEL;
  const reasons: DuelReason[] = [];
  const add = (side: Side | null, code: string, params: Record<string, string | number> = {}) =>
    reasons.push({ side, code, params });
  const goals: Record<Side, number> = { A: ctx.goalsA, B: ctx.goalsB };
  const xgText = (side: Side) => round1(ctx.xg[side]).toFixed(1);

  const xgGap = ctx.xg.A - ctx.xg.B;
  const xgLeader: Side | null = Math.abs(xgGap) >= m.XG_EDGE_MIN ? (xgGap > 0 ? "A" : "B") : null;
  const powerGap = ctx.power.A - ctx.power.B;
  const stronger: Side | null = Math.abs(powerGap) > m.EVEN_POWER_GAP ? (powerGap > 0 ? "A" : "B") : null;

  if (ctx.goalsA === ctx.goalsB) {
    if (ctx.goalsA === 0) add(null, "goalless");
    else add(null, "draw_even");
    if (stronger) add(stronger, "draw_stronger_held");
    if (xgLeader) add(xgLeader, "xg_edge", { xgWin: xgText(xgLeader), xgLose: xgText(other(xgLeader)) });
    return reasons.slice(0, m.MAX_REASONS);
  }

  const winner: Side = ctx.goalsA > ctx.goalsB ? "A" : "B";
  const loser = other(winner);
  const margin = goals[winner] - goals[loser];

  if (margin >= m.BIG_MARGIN) add(winner, "big_margin", { diff: margin });

  if (stronger === winner) add(winner, "stronger_team", { powerWin: round1(ctx.power[winner]), powerLose: round1(ctx.power[loser]) });
  else if (stronger === loser) add(winner, "upset", { powerWin: round1(ctx.power[winner]), powerLose: round1(ctx.power[loser]) });

  if (xgLeader === winner) add(winner, "xg_edge", { xgWin: xgText(winner), xgLose: xgText(loser) });
  else if (xgLeader === loser) add(winner, "clinical", { xgWin: xgText(winner), xgLose: xgText(loser) });

  const lineEdge = LINES.map((line) => ({
    line,
    edge: ctx.profiles[winner].lineAvg[line] - ctx.profiles[loser].lineAvg[line],
  })).sort((a, b) => b.edge - a.edge)[0];
  if (lineEdge && lineEdge.edge >= m.LINE_EDGE_MIN) add(winner, "line_edge", { line: lineEdge.line, diff: round1(lineEdge.edge) });

  const winnerGoals = ctx.moments.filter((x): x is Extract<DuelMoment, { kind: "goal" }> => x.kind === "goal" && x.side === winner);
  const byScorer = new Map<string, number>();
  for (const g of winnerGoals) byScorer.set(g.scorerId, (byScorer.get(g.scorerId) ?? 0) + 1);
  const topScorer = [...byScorer.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topScorer && topScorer[1] >= 2) add(winner, "star_goals", { name: ctx.playerName(topScorer[0]), goals: topScorer[1] });
  else if (ctx.motmId && ctx.motmSide === winner) add(winner, "motm", { name: ctx.playerName(ctx.motmId) });

  if (goals[loser] === 0) {
    const keeper = goalkeeperOf(ctx.xi[winner]);
    if (keeper) add(winner, "clean_sheet", { name: keeper.name });
  }

  if (margin === 1) {
    // The goal that put the winner ahead for good: their (loser goals + 1)-th goal.
    const decisive = winnerGoals[goals[loser]];
    if (decisive) add(winner, "winning_goal", { name: ctx.playerName(decisive.scorerId), minute: decisive.minute });
  }

  return reasons.slice(0, m.MAX_REASONS);
}

/** Simulates the duel and builds the full report. Deterministic from `seed` and the two XIs. */
export function simulateDuel(seed: number, xiA: XIEntry[], xiB: XIEntry[]): DuelReport {
  const m = DUEL_MODEL;
  const rm = PLAYER_RATING_MODEL;
  const strengthA = computeTeamStrength(xiA);
  const strengthB = computeTeamStrength(xiB);
  const xi: Record<Side, XIEntry[]> = { A: xiA, B: xiB };

  // The score: identical to the original plain simulateMatch call, so result hashes stay compatible.
  const { goalsA, goalsB } = simulateMatch(mulberry32(seed + 1), strengthA, strengthB, false, false);
  const goals: Record<Side, number> = { A: goalsA, B: goalsB };
  const winner: Side | null = goalsA === goalsB ? null : goalsA > goalsB ? "A" : "B";

  const xg: Record<Side, number> = {
    A: computeLambda(strengthA.attack, strengthB.defense, false),
    B: computeLambda(strengthB.attack, strengthA.defense, false),
  };
  const power: Record<Side, number> = {
    A: (strengthA.attack + strengthA.defense) / 2,
    B: (strengthB.attack + strengthB.defense) / 2,
  };

  // Everything below uses a separate rng and never feeds back into the score.
  const detail = createRng(`${seed}#duel`);
  const stats = generateMatchStats(detail, {
    xgA: xg.A,
    xgB: xg.B,
    goalsA,
    goalsB,
    powerA: power.A,
    powerB: power.B,
  });

  const moments: DuelMoment[] = [];
  for (const side of SIDES) {
    for (const g of generateGoalEvents(detail, side, xi[side], goals[side], 0)) {
      moments.push({ kind: "goal", minute: g.minute, side, scorerId: g.scorerId, assistId: g.assistId, scoreA: 0, scoreB: 0 });
    }
  }
  for (const side of SIDES) {
    const opponentKeeper = goalkeeperOf(xi[other(side)]);
    const onTarget = side === "A" ? stats.onTargetA : stats.onTargetB;
    const saves = Math.min(Math.max(0, onTarget - goals[side]), m.MAX_SAVE_MOMENTS);
    for (let i = 0; i < saves && opponentKeeper && xi[side].length > 0; i++) {
      moments.push({
        kind: "save",
        minute: 1 + Math.floor(detail() * 90),
        side,
        shooterId: pickScorer(detail, xi[side]),
        keeperId: opponentKeeper.id,
      });
    }
    const yellows = side === "A" ? stats.yellowA : stats.yellowB;
    for (let i = 0; i < yellows; i++) {
      const playerId = pickYellowCardPlayer(detail, xi[side]);
      if (playerId) moments.push({ kind: "yellow", minute: 1 + Math.floor(detail() * 90), side, playerId });
    }
  }
  const kindOrder = { yellow: 0, save: 1, goal: 2 } as const;
  moments.sort((a, b) => a.minute - b.minute || kindOrder[a.kind] - kindOrder[b.kind]);
  let runA = 0;
  let runB = 0;
  for (const moment of moments) {
    if (moment.kind !== "goal") continue;
    if (moment.side === "A") runA += 1;
    else runB += 1;
    moment.scoreA = runA;
    moment.scoreB = runB;
  }

  // Match ratings (0-10), the same model the World Cup report uses.
  const players: DuelPlayerRow[] = [];
  for (const side of SIDES) {
    const conceded = goals[other(side)];
    const won = winner === side;
    const lost = winner !== null && !won;
    const faced = Math.min(5, Math.max(0, (side === "A" ? stats.onTargetB : stats.onTargetA) - conceded));
    for (const { slot, player } of xi[side]) {
      const scored = moments.filter((x) => x.kind === "goal" && x.side === side && x.scorerId === player.id).length;
      const assisted = moments.filter((x) => x.kind === "goal" && x.side === side && x.assistId === player.id).length;
      const line = POSITION_LINES[slot.position];
      let value = rm.BASE + (player.rating - rm.QUALITY_ANCHOR) * rm.PER_QUALITY_POINT;
      value += scored * rm.GOAL + assisted * rm.ASSIST;
      value += won ? rm.WIN : lost ? rm.LOSS : 0;
      if (conceded === 0) {
        value += line === "GK" ? rm.CLEAN_SHEET_GK : line === "DEF" ? rm.CLEAN_SHEET_DEF : line === "MID" ? rm.CLEAN_SHEET_MID : 0;
      } else if (line === "GK") {
        value += rm.CONCEDED_GK * Math.max(0, conceded - 1);
      }
      if (line === "GK") value += faced * m.GK_SAVE_BONUS;
      value += (detail() - 0.5) * 2 * rm.NOISE;
      value = round1(Math.min(rm.MAX, Math.max(rm.MIN, value)));
      players.push({ playerId: player.id, side, position: slot.position, rating: value, goals: scored, assists: assisted, isMotm: false });
    }
  }
  const best = players.reduce<DuelPlayerRow | null>((a, b) => (!a || b.rating > a.rating ? b : a), null);
  if (best) best.isMotm = true;

  const profiles: Record<Side, DuelSideProfile> = { A: buildProfile(xiA, xiB), B: buildProfile(xiB, xiA) };
  const nameById = new Map<string, string>([...xiA, ...xiB].map(({ player }) => [player.id, player.name]));
  const reasons = buildReasons({
    goalsA,
    goalsB,
    xg,
    power,
    profiles,
    xi,
    moments,
    playerName: (id) => nameById.get(id) ?? id,
    motmId: best?.playerId ?? null,
    motmSide: best?.side ?? null,
  });

  return { goalsA, goalsB, winner, moments, stats, players, motmId: best?.playerId ?? null, profiles, reasons };
}
