import type { Player, Position, PositionLine } from "./types";
import { createRng, mulberry32, weightedPick, type RNG } from "./rng";
import { computeLambda, type Side } from "./match";
import { computeTeamStrength, effectiveRating, pickScorer, type XIEntry } from "./strength";
import { allocateShots, generateGoalEvents, generateMatchStats, pickCornerTaker, type GoalHow, type MatchStats } from "./matchEvents";
import { generateDiscipline, redCardFactor } from "./discipline";
import { aerialAttack, aerialDefense, traitsOf } from "./traits";
import { lineAverage } from "./report";
import { applyChemistry, computeChemistry, type Chemistry } from "./chemistry";
import { outcomeProbabilities, poissonPmf, poissonRandom, type OutcomeProbabilities } from "./poisson";
import { ATTACK_WEIGHTS, DEFENSE_WEIGHTS, DISCIPLINE_MODEL, DUEL_MODEL, LAMBDA_MAX, LAMBDA_MIN, PLAYER_RATING_MODEL, POSITION_LINES, TACTIC_MODEL, type Tactic } from "./config";

/**
 * 1v1 duel match report. Pure and deterministic from the room seed and the two XIs, so both clients
 * compute the identical report. The score is one Poisson draw per team (rng `seed + 1`, side A then
 * side B) from each team's expected goals, which come from its attack against the other's defense,
 * after the small team-chemistry adjustment (chemistry.ts). Everything else (who scored, assists,
 * saves, cards, ratings, the explanation) is descriptive: it is derived from a separate detail rng
 * and can never change who wins.
 */

const SIDES: Side[] = ["A", "B"];
const LINES: PositionLine[] = ["GK", "DEF", "MID", "FWD"];
const round1 = (n: number) => Math.round(n * 10) / 10;
const other = (side: Side): Side => (side === "A" ? "B" : "A");

export type DuelMoment =
  | {
      kind: "goal";
      minute: number;
      side: Side;
      scorerId: string;
      assistId: string | null;
      scoreA: number;
      scoreB: number;
      /** Scored from a penalty kick (no assist). */
      penalty?: boolean;
      /** How it was scored: a corner header, a cross header, a penalty or open play. */
      how?: GoalHow;
    }
  | { kind: "save"; minute: number; side: Side; shooterId: string; keeperId: string }
  | { kind: "yellow"; minute: number; side: Side; playerId: string }
  /** The player is sent off (a second yellow or a straight red) and his team plays short from here. */
  | { kind: "red"; minute: number; side: Side; playerId: string; reason: "second_yellow" | "straight" }
  /** `side` is the team that committed the foul; `victimId` is the opponent who was fouled. */
  | { kind: "foul"; minute: number; side: Side; playerId: string; victimId: string }
  /** `side` is the team taking the corner. */
  | { kind: "corner"; minute: number; side: Side; takerId: string }
  /** A penalty that was not scored (a scored one is a goal with `penalty: true`). `side` is the taker's team. */
  | { kind: "penalty"; minute: number; side: Side; takerId: string; keeperId: string; result: "saved" | "missed" };

/** Counts shown in the stats table; the timeline only shows a few of the corners and fouls. */
export interface DuelExtras {
  cornersA: number;
  cornersB: number;
  foulsA: number;
  foulsB: number;
}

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
  /** Shots and shots on target by this player (goals are shots on target). */
  shots: number;
  onTarget: number;
  /** Goals scored with the head. */
  headers: number;
  /** Goalkeeper only: shots on target faced and saved. */
  faced: number;
  saves: number;
  /** The player was sent off. */
  sentOff: boolean;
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

/** What the score model used for one team, so the report can show its working. */
export interface DuelModelSide {
  attack: number;
  defense: number;
  chemAttack: number;
  chemDefense: number;
  finalAttack: number;
  finalDefense: number;
  /** Shift from the pre-match tactic (0 when none was chosen). */
  tacticAttack: number;
  tacticDefense: number;
  /** The player's edge (see `USER_EDGE`), 0 for everyone else. */
  edge: number;
  /** Expected goals: the Poisson mean this team's score was drawn from. */
  xg: number;
}

/** One attacking route: a team's attackers against the other team's matching defenders. */
export interface DuelArea {
  area: "flanks" | "center";
  attacker: Side;
  attack: number;
  defense: number;
}

export interface DuelReport {
  goalsA: number;
  goalsB: number;
  winner: Side | null;
  moments: DuelMoment[];
  stats: MatchStats;
  extras: DuelExtras;
  players: DuelPlayerRow[];
  motmId: string | null;
  profiles: Record<Side, DuelSideProfile>;
  reasons: DuelReason[];
  model: Record<Side, DuelModelSide>;
  /** Win/draw/loss odds before kick-off, and how likely the exact final score was. */
  forecast: OutcomeProbabilities & { scoreProb: number };
  chemistry: Record<Side, Chemistry>;
  areas: DuelArea[];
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

/** A player's best claim to take set pieces: wide and attacking midfielders, set-piece specialists first. */
function pickSetPieceTaker(rng: RNG, xi: XIEntry[]): string | null {
  return pickCornerTaker(rng, xi);
}

/** The best finisher takes the penalty. */
function pickPenaltyTaker(xi: XIEntry[]): string | null {
  const field = xi.filter(({ slot }) => slot.position !== "GK");
  const best = [...field].sort((a, b) => b.player.attack - a.player.attack || a.player.id.localeCompare(b.player.id))[0];
  return best?.player.id ?? null;
}

/**
 * Corners, fouls and penalties for the live 2D view. All of it is descriptive and uses its own rng
 * (so the goals, saves and cards above are exactly what they were before): some goals are turned into
 * penalties (taker = best finisher, no assist), a missed or saved penalty may be added, and a few
 * standalone fouls and corners are placed on the timeline. Counts for the stats table are returned.
 */
function addLiveEvents(
  rng: RNG,
  moments: DuelMoment[],
  xi: Record<Side, XIEntry[]>,
  stats: MatchStats,
  /** Some drawn goals become penalties; a goal that was played by hand keeps its real scorer. */
  convertGoals = true,
): DuelExtras {
  const m = DUEL_MODEL;
  const minute = () => 1 + Math.floor(rng() * 90);
  const counts = { cornersA: 0, cornersB: 0, foulsA: 0, foulsB: 0 };
  for (const side of SIDES) {
    const opponent = other(side);
    const shots = side === "A" ? stats.shotsA : stats.shotsB;
    const corners = Math.max(0, Math.round(shots * m.CORNERS_PER_SHOT + rng() * 2));
    const fouls = m.FOULS_BASE + Math.floor(rng() * m.FOULS_NOISE);
    if (side === "A") {
      counts.cornersA = corners;
      counts.foulsA = fouls;
    } else {
      counts.cornersB = corners;
      counts.foulsB = fouls;
    }
    for (let i = 0; i < Math.min(corners, m.MAX_CORNER_MOMENTS); i++) {
      const takerId = pickSetPieceTaker(rng, xi[side]);
      if (takerId) moments.push({ kind: "corner", minute: minute(), side, takerId });
    }
    for (let i = 0; i < Math.min(fouls, m.MAX_FOUL_MOMENTS); i++) {
      const playerId = pickYellowCardPlayer(rng, xi[side]);
      const victimId = pickSetPieceTaker(rng, xi[opponent]);
      if (playerId && victimId) moments.push({ kind: "foul", minute: minute(), side, playerId, victimId });
    }
  }

  for (const side of SIDES) {
    const takerId = pickPenaltyTaker(xi[side]);
    if (!takerId) continue;
    for (const moment of moments) {
      if (convertGoals && moment.kind === "goal" && moment.side === side && rng() < m.PENALTY_GOAL_CHANCE) {
        moment.penalty = true;
        moment.how = "penalty";
        moment.scorerId = takerId;
        moment.assistId = null;
        break; // at most one penalty goal per side
      }
    }
    const keeper = goalkeeperOf(xi[other(side)]);
    if (keeper && rng() < m.PENALTY_FAIL_CHANCE) {
      moments.push({
        kind: "penalty",
        minute: minute(),
        side,
        takerId,
        keeperId: keeper.id,
        result: rng() < m.PENALTY_SAVED_SHARE ? "saved" : "missed",
      });
    }
  }
  return counts;
}

/**
 * A player who has been sent off takes no part in anything that happens from his red card on. Goals, shots, fouls and
 * corners were drawn before the cards were known to matter, so any later one that names him is given to a team-mate
 * who is still on the pitch (picked by the usual attacking weights, from the detail rng).
 */
function reassignSentOff(rng: RNG, moments: DuelMoment[], xi: Record<Side, XIEntry[]>, redMinute: Map<string, number>): void {
  if (redMinute.size === 0) return;
  const gone = (id: string, minute: number) => {
    const at = redMinute.get(id);
    return at !== undefined && minute >= at;
  };
  const replace = (side: Side, minute: number, id: string | null, avoid: string[]): string | null => {
    if (id === null || !gone(id, minute)) return id;
    const pool = xi[side].filter((e) => e.slot.position !== "GK" && !gone(e.player.id, minute) && !avoid.includes(e.player.id));
    if (pool.length === 0) return id;
    return pool[weightedPick(rng, pool.map((e) => e.player.attack * ATTACK_WEIGHTS[e.slot.position] + 1))].player.id;
  };
  for (const m of moments) {
    switch (m.kind) {
      case "goal":
        m.scorerId = replace(m.side, m.minute, m.scorerId, [m.assistId ?? ""]) ?? m.scorerId;
        m.assistId = replace(m.side, m.minute, m.assistId, [m.scorerId]);
        break;
      case "save":
        m.shooterId = replace(m.side, m.minute, m.shooterId, []) ?? m.shooterId;
        break;
      case "foul":
        m.playerId = replace(m.side, m.minute, m.playerId, [m.victimId]) ?? m.playerId;
        m.victimId = replace(other(m.side), m.minute, m.victimId, [m.playerId]) ?? m.victimId;
        break;
      case "corner":
      case "penalty":
        if (m.kind === "corner") m.takerId = replace(m.side, m.minute, m.takerId, []) ?? m.takerId;
        else m.takerId = replace(m.side, m.minute, m.takerId, []) ?? m.takerId;
        break;
      default:
        break;
    }
  }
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

  const aerialEdge = aerialAttack(xi) - aerialDefense(opponent);
  if (aerialEdge >= m.AERIAL_EDGE_MIN) strengths.push({ code: "aerial_strong", params: { diff: round1(aerialEdge) } });
  else if (aerialEdge <= -m.AERIAL_EDGE_MIN) weaknesses.push({ code: "aerial_weak", params: { diff: round1(-aerialEdge) } });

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

function averageOf(xi: XIEntry[], positions: Position[], pick: (e: XIEntry) => number): number | null {
  const values = xi.filter(({ slot }) => positions.includes(slot.position)).map(pick);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** Each team's attackers against the other team's matching defenders: wide areas and the centre. */
function buildAreas(xi: Record<Side, XIEntry[]>): DuelArea[] {
  const areas: DuelArea[] = [];
  const attackOf = ({ slot, player }: XIEntry) => player.attack * (effectiveRating(player, slot.position) / player.rating);
  const defenseOf = ({ slot, player }: XIEntry) => player.defense * (effectiveRating(player, slot.position) / player.rating);
  for (const attacker of SIDES) {
    const defender = other(attacker);
    const routes: { area: DuelArea["area"]; att: Position[]; def: Position[] }[] = [
      { area: "flanks", att: ["RW", "LW"], def: ["RB", "LB"] },
      { area: "center", att: ["ST", "CAM"], def: ["CB", "CDM"] },
    ];
    for (const { area, att, def } of routes) {
      const attack = averageOf(xi[attacker], att, attackOf);
      const defense = averageOf(xi[defender], def, defenseOf);
      if (attack !== null && defense !== null) areas.push({ area, attacker, attack: round1(attack), defense: round1(defense) });
    }
  }
  return areas;
}

interface ReasonContext {
  goalsA: number;
  goalsB: number;
  xg: Record<Side, number>;
  power: Record<Side, number>;
  forecast: OutcomeProbabilities;
  chemistry: Record<Side, Chemistry>;
  areas: DuelArea[];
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
  const winProb: Record<Side, number> = { A: ctx.forecast.winA, B: ctx.forecast.winB };
  const pct = (p: number) => Math.round(p * 100);
  const chemTotal = (side: Side) => ctx.chemistry[side].attackBonus + ctx.chemistry[side].defenseBonus;

  const reds = ctx.moments.filter((x): x is Extract<DuelMoment, { kind: "red" }> => x.kind === "red");
  const redOf = (side: Side) => reds.find((r) => r.side === side);

  if (ctx.goalsA === ctx.goalsB) {
    const redSide = redOf("A") ?? redOf("B");
    if (redSide) add(redSide.side, "red_card_draw", { name: ctx.playerName(redSide.playerId), minute: redSide.minute });
    if (ctx.goalsA === 0) add(null, "goalless");
    else add(null, "draw_even");
    add(null, "draw_forecast", { pct: pct(ctx.forecast.draw) });
    if (stronger) add(stronger, "draw_stronger_held");
    if (xgLeader) add(xgLeader, "xg_edge", { xgWin: xgText(xgLeader), xgLose: xgText(other(xgLeader)) });
    return reasons.slice(0, m.MAX_REASONS);
  }

  const winner: Side = ctx.goalsA > ctx.goalsB ? "A" : "B";
  const loser = other(winner);
  const margin = goals[winner] - goals[loser];

  if (margin >= m.BIG_MARGIN) add(winner, "big_margin", { diff: margin });

  const foeRed = redOf(loser);
  const ownRed = redOf(winner);
  if (foeRed) add(winner, "red_card_foe", { name: ctx.playerName(foeRed.playerId), minute: foeRed.minute });
  else if (ownRed) add(winner, "red_card_own", { name: ctx.playerName(ownRed.playerId), minute: ownRed.minute });

  if (winProb[winner] >= 0.5) add(winner, "forecast_fav", { pct: pct(winProb[winner]) });
  else if (winProb[winner] < m.UPSET_PROB) add(winner, "upset", { pct: pct(winProb[winner]) });

  if (xgLeader === winner) add(winner, "xg_edge", { xgWin: xgText(winner), xgLose: xgText(loser) });
  else if (xgLeader === loser) add(winner, "clinical", { xgWin: xgText(winner), xgLose: xgText(loser) });

  const lineEdge = LINES.map((line) => ({
    line,
    edge: ctx.profiles[winner].lineAvg[line] - ctx.profiles[loser].lineAvg[line],
  })).sort((a, b) => b.edge - a.edge)[0];
  if (lineEdge && lineEdge.edge >= m.LINE_EDGE_MIN) add(winner, "line_edge", { line: lineEdge.line, diff: round1(lineEdge.edge) });

  if (chemTotal(winner) - chemTotal(loser) >= m.CHEMISTRY_EDGE_MIN) {
    add(winner, "chemistry_edge", { diff: round1(chemTotal(winner) - chemTotal(loser)) });
  }
  const areaEdge = ctx.areas
    .filter((a) => a.attacker === winner)
    .map((a) => ({ area: a.area, edge: a.attack - a.defense }))
    .sort((x, y) => y.edge - x.edge)[0];
  if (areaEdge && areaEdge.edge >= m.AREA_EDGE_MIN) add(winner, "area_edge", { area: areaEdge.area, diff: round1(areaEdge.edge) });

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

export interface DuelOptions {
  /** Pre-match tactic per side; a missing side plays "balanced" (the 1v1 mode passes none). */
  tactics?: Partial<Record<Side, Tactic>>;
  /** The side playing at home (gets the usual home advantage); omitted = neutral ground, as in 1v1 and the World Cup. */
  home?: Side;
  /** Rating points added to a side's attack and defence (the player's edge in the tournaments; omitted = none, as in 1v1). */
  edge?: Partial<Record<Side, number>>;
  /**
   * A match that was played by hand (arcade.ts): its goals (with scorer, assist and minute) and, where known, its
   * possession and shot counts replace the drawn score and the generated detail. Everything else (saves, cards,
   * ratings, the explanation) is built around this result exactly as for a drawn one.
   */
  played?: PlayedMatch;
}

export interface PlayedMatch {
  goals: { side: Side; minute: number; scorerId: string; assistId: string | null }[];
  stats?: { possessionA: number; shotsA: number; shotsB: number; onTargetA: number; onTargetB: number };
}

/** The strengths a duel is drawn from: raw team strength, chemistry, then the tactic shift. */
function duelSetup(xiA: XIEntry[], xiB: XIEntry[], options: DuelOptions) {
  const baseA = computeTeamStrength(xiA);
  const baseB = computeTeamStrength(xiB);
  const chemistry: Record<Side, Chemistry> = { A: computeChemistry(xiA), B: computeChemistry(xiB) };
  const shift = (side: Side) => TACTIC_MODEL[options.tactics?.[side] ?? "balanced"];
  const edge = (side: Side) => options.edge?.[side] ?? 0;
  const withTactic = (strength: ReturnType<typeof applyChemistry>, side: Side) => ({
    ...strength,
    attack: strength.attack + shift(side).attack + edge(side),
    defense: strength.defense + shift(side).defense + edge(side),
  });
  const strengthA = withTactic(applyChemistry(baseA, chemistry.A), "A");
  const strengthB = withTactic(applyChemistry(baseB, chemistry.B), "B");
  const xg: Record<Side, number> = {
    A: computeLambda(strengthA.attack, strengthB.defense, options.home === "A"),
    B: computeLambda(strengthB.attack, strengthA.defense, options.home === "B"),
  };
  return { baseA, baseB, chemistry, strengthA, strengthB, xg, shift, edge };
}

/** Win/draw/loss odds and expected goals for a match-up, without playing it (for the pre-match screen). */
export function previewDuel(xiA: XIEntry[], xiB: XIEntry[], options: DuelOptions = {}) {
  const { xg } = duelSetup(xiA, xiB, options);
  return { xg, forecast: outcomeProbabilities(xg.A, xg.B) };
}

/** Simulates the duel and builds the full report. Deterministic from `seed`, the two XIs and the tactics. */
export function simulateDuel(seed: number, xiA: XIEntry[], xiB: XIEntry[], options: DuelOptions = {}): DuelReport {
  const m = DUEL_MODEL;
  const rm = PLAYER_RATING_MODEL;
  const { baseA, baseB, chemistry, strengthA, strengthB, shift, edge } = duelSetup(xiA, xiB, options);
  const xi: Record<Side, XIEntry[]> = { A: xiA, B: xiB };

  // Cards come first because a red card changes the match: the team that is a man down from that minute loses part of its
  // expected goals and the other gains some (a match played by hand books no red, nothing could change its result).
  const discipline = generateDiscipline(createRng(`${seed}#duel#cards`), xi, !options.played);

  // Expected goals before kick-off (the forecast) and the ones the score is really drawn from (after any red card).
  const preXg: Record<Side, number> = {
    A: computeLambda(strengthA.attack, strengthB.defense, options.home === "A"),
    B: computeLambda(strengthB.attack, strengthA.defense, options.home === "B"),
  };
  const withCards = (side: Side) => Math.min(LAMBDA_MAX, Math.max(LAMBDA_MIN, preXg[side] * redCardFactor(discipline.cards, side)));
  const xg: Record<Side, number> = { A: withCards("A"), B: withCards("B") };

  // The score: one Poisson draw per team from its expected goals (side A first, then side B), or the played result.
  const scoreRng = mulberry32(seed + 1);
  const { goalsA, goalsB } = options.played
    ? {
        goalsA: options.played.goals.filter((g) => g.side === "A").length,
        goalsB: options.played.goals.filter((g) => g.side === "B").length,
      }
    : { goalsA: poissonRandom(scoreRng, xg.A), goalsB: poissonRandom(scoreRng, xg.B) };
  const goals: Record<Side, number> = { A: goalsA, B: goalsB };
  const winner: Side | null = goalsA === goalsB ? null : goalsA > goalsB ? "A" : "B";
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
  const playedStats = options.played?.stats;
  if (playedStats) {
    // real figures from the match that was played, kept consistent with the goals
    stats.possessionA = Math.min(100, Math.max(0, Math.round(playedStats.possessionA)));
    stats.possessionB = 100 - stats.possessionA;
    stats.onTargetA = Math.max(goalsA, playedStats.onTargetA);
    stats.onTargetB = Math.max(goalsB, playedStats.onTargetB);
    stats.shotsA = Math.max(stats.onTargetA, playedStats.shotsA);
    stats.shotsB = Math.max(stats.onTargetB, playedStats.shotsB);
  }

  stats.yellowA = discipline.yellows.A;
  stats.yellowB = discipline.yellows.B;
  stats.redA = discipline.reds.A;
  stats.redB = discipline.reds.B;
  if (!options.played) {
    // A goalkeeper's quality decides how many shots on target it takes to beat him: with a save rate s, a team
    // expecting `xg` goals faces about xg * s / (1 - s) saved shots on top of its goals.
    for (const side of SIDES) {
      const keeper = goalkeeperOf(xi[other(side)]);
      const save = keeper ? traitsOf(keeper).saveRate : 0.7;
      const onTarget = goals[side] + poissonRandom(detail, (xg[side] * save) / (1 - save));
      const offTarget = Math.max(0, (side === "A" ? stats.shotsA - stats.onTargetA : stats.shotsB - stats.onTargetB));
      if (side === "A") {
        stats.onTargetA = onTarget;
        stats.shotsA = onTarget + offTarget;
      } else {
        stats.onTargetB = onTarget;
        stats.shotsB = onTarget + offTarget;
      }
    }
  }

  const moments: DuelMoment[] = [];
  if (options.played) {
    for (const g of options.played.goals) {
      moments.push({ kind: "goal", minute: g.minute, side: g.side, scorerId: g.scorerId, assistId: g.assistId, scoreA: 0, scoreB: 0 });
    }
  } else {
    for (const side of SIDES) {
      for (const g of generateGoalEvents(detail, side, xi[side], goals[side], 0, xi[other(side)])) {
        moments.push({ kind: "goal", minute: g.minute, side, scorerId: g.scorerId, assistId: g.assistId, scoreA: 0, scoreB: 0, how: g.how });
      }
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
  }
  for (const card of discipline.cards) {
    if (card.kind === "yellow") moments.push({ kind: "yellow", minute: card.minute, side: card.side, playerId: card.playerId });
    else moments.push({ kind: "red", minute: card.minute, side: card.side, playerId: card.playerId, reason: card.reason ?? "straight" });
  }
  const extras = addLiveEvents(createRng(`${seed}#duel#live`), moments, xi, stats, !options.played);
  reassignSentOff(
    detail,
    moments,
    xi,
    new Map(discipline.cards.filter((c) => c.kind === "red").map((c) => [c.playerId, c.minute])),
  );
  const kindOrder = { foul: 0, yellow: 1, red: 2, corner: 3, save: 4, penalty: 5, goal: 6 } as const;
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
  const sentOff = new Set(discipline.cards.filter((c) => c.kind === "red").map((c) => c.playerId));
  for (const side of SIDES) {
    const goalIds = moments.filter((x) => x.kind === "goal" && x.side === side).map((x) => (x.kind === "goal" ? x.scorerId : ""));
    const shotLines = allocateShots(
      detail,
      xi[side],
      side === "A" ? stats.shotsA : stats.shotsB,
      side === "A" ? stats.onTargetA : stats.onTargetB,
      goalIds,
    );
    const faceKeeper = side === "A" ? stats.onTargetB : stats.onTargetA;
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
      const off = sentOff.has(player.id);
      if (off) value -= DISCIPLINE_MODEL.RED_RATING_PENALTY;
      value = round1(Math.min(rm.MAX, Math.max(rm.MIN, value)));
      const headers = moments.filter((x) => x.kind === "goal" && x.side === side && x.scorerId === player.id && (x.how === "corner" || x.how === "header")).length;
      const shotLine = shotLines.get(player.id);
      players.push({
        playerId: player.id,
        side,
        position: slot.position,
        rating: value,
        goals: scored,
        assists: assisted,
        isMotm: false,
        shots: shotLine?.shots ?? 0,
        onTarget: shotLine?.onTarget ?? 0,
        headers,
        faced: line === "GK" ? faceKeeper : 0,
        saves: line === "GK" ? Math.max(0, faceKeeper - conceded) : 0,
        sentOff: off,
      });
    }
  }
  const best = players.reduce<DuelPlayerRow | null>((a, b) => (!a || b.rating > a.rating ? b : a), null);
  if (best) best.isMotm = true;

  const profiles: Record<Side, DuelSideProfile> = { A: buildProfile(xiA, xiB), B: buildProfile(xiB, xiA) };
  const nameById = new Map<string, string>([...xiA, ...xiB].map(({ player }) => [player.id, player.name]));
  const forecast = outcomeProbabilities(preXg.A, preXg.B);
  const areas = buildAreas(xi);
  const reasons = buildReasons({
    goalsA,
    goalsB,
    xg,
    power,
    forecast,
    chemistry,
    areas,
    profiles,
    xi,
    moments,
    playerName: (id) => nameById.get(id) ?? id,
    motmId: best?.playerId ?? null,
    motmSide: best?.side ?? null,
  });

  const modelSide = (base: typeof baseA, chem: Chemistry, final: typeof strengthA, side: Side): DuelModelSide => ({
    attack: round1(base.attack),
    defense: round1(base.defense),
    chemAttack: chem.attackBonus,
    chemDefense: chem.defenseBonus,
    finalAttack: round1(final.attack),
    finalDefense: round1(final.defense),
    tacticAttack: shift(side).attack,
    tacticDefense: shift(side).defense,
    edge: edge(side),
    xg: Math.round(xg[side] * 100) / 100,
  });
  const scoreProb = poissonPmf(goalsA, xg.A) * poissonPmf(goalsB, xg.B);

  return {
    goalsA,
    goalsB,
    winner,
    moments,
    stats,
    extras,
    players,
    motmId: best?.playerId ?? null,
    profiles,
    reasons,
    model: { A: modelSide(baseA, chemistry.A, strengthA, "A"), B: modelSide(baseB, chemistry.B, strengthB, "B") },
    forecast: { ...forecast, scoreProb },
    chemistry,
    areas,
  };
}
