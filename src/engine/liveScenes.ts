import type { DuelMoment } from "./duel";
import type { Side } from "./match";
import { GOAL_Y_MAX, GOAL_Y_MIN, PITCH_H, PITCH_W, attackGoalX, type Pt } from "./pitchLayout";

/**
 * Choreography for the live 2D view. A moment of the match report (goal, save, card, foul, corner,
 * penalty) becomes a short list of steps: where the ball goes, which players step out of formation,
 * and which caption to show. Pure and deterministic (no randomness, no clock): the view only plays
 * these steps back, and none of it can change the match result.
 *
 * Coordinates: pitch 100 x 64, the user's team attacks to the right (x = 100).
 */

export type SceneLabelKind =
  | "goal"
  | "penaltyGoal"
  | "save"
  | "card"
  | "red"
  | "foul"
  | "corner"
  | "penalty"
  | "miss"
  | "halfTime"
  | "offside"
  | "wide"
  | "duel"
  | "fullTime";

export interface SceneStep {
  /** How long this step lasts (milliseconds at normal speed). */
  ms: number;
  ball: Pt;
  /** Players that leave their normal place for this step (all of them, not a delta). */
  moves: Record<string, Pt>;
  label: SceneLabelKind | null;
  /** A player showing a card. */
  card: string | null;
  /** The card is red (otherwise yellow). */
  red: boolean;
  /** Players to highlight. */
  focus: string[];
  /** The moment joins the feed (and the score changes) at this step. */
  reveal: boolean;
}

export interface SceneContext {
  /** Normal position of every player of both teams, already in pitch coordinates. */
  home: Record<string, Pt>;
  teamOf: Record<string, Side>;
  keeperOf: Record<Side, string | null>;
  mySide: Side;
}

const other = (side: Side): Side => (side === "A" ? "B" : "A");
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const CENTER_Y = PITCH_H / 2;

export const CENTER_SPOT: Pt = { x: PITCH_W / 2, y: CENTER_Y };

function dirOf(side: Side, ctx: SceneContext): number {
  return side === ctx.mySide ? 1 : -1;
}

function playersOf(side: Side, ctx: SceneContext): string[] {
  return Object.keys(ctx.home)
    .filter((id) => ctx.teamOf[id] === side)
    .sort();
}

function outfield(side: Side, ctx: SceneContext): string[] {
  return playersOf(side, ctx).filter((id) => id !== ctx.keeperOf[side]);
}

/** Small helper that builds steps whose `moves` accumulate from one step to the next. */
function stepper() {
  const moves: Record<string, Pt> = {};
  const steps: SceneStep[] = [];
  return {
    steps,
    add(
      ms: number,
      ball: Pt,
      options: {
        move?: Record<string, Pt>;
        label?: SceneLabelKind;
        card?: string;
        red?: boolean;
        focus?: string[];
        reveal?: boolean;
      } = {},
    ) {
      Object.assign(moves, options.move ?? {});
      steps.push({
        ms,
        ball,
        moves: { ...moves },
        label: options.label ?? null,
        card: options.card ?? null,
        red: options.red ?? false,
        focus: options.focus ?? [],
        reveal: options.reveal ?? false,
      });
    },
  };
}

type PenaltyResult = "goal" | "saved" | "missed";

function penaltyScene(
  side: Side,
  takerId: string,
  result: PenaltyResult,
  minute: number,
  ctx: SceneContext,
): SceneStep[] {
  const dir = dirOf(side, ctx);
  const gx = attackGoalX(side, ctx.mySide);
  const keeperId = ctx.keeperOf[other(side)];
  const attackerKeeper = ctx.keeperOf[side];
  const spot: Pt = { x: gx - dir * 11, y: CENTER_Y };
  const vs = minute % 2 === 0 ? 1 : -1;

  // everybody else waits outside the box (the arc)
  const waiting = Object.keys(ctx.home)
    .filter((id) => id !== takerId && id !== keeperId && id !== attackerKeeper)
    .sort();
  const retreat: Record<string, Pt> = {};
  waiting.forEach((id, i) => {
    const y = 8 + (i / Math.max(1, waiting.length - 1)) * (PITCH_H - 16);
    // a shallow arc just outside the box: closest to the goal in the middle, further out at the sides
    retreat[id] = { x: gx - dir * (19 + 8 * ((y - CENTER_Y) / 24) ** 2 + (i % 2) * 2.5), y };
  });

  const s = stepper();
  s.add(900, spot, {
    move: {
      ...retreat,
      [takerId]: { x: gx - dir * 17, y: CENTER_Y },
      ...(keeperId ? { [keeperId]: { x: gx - dir * 0.8, y: CENTER_Y } } : {}),
    },
    label: "penalty",
    focus: [takerId],
  });
  s.add(450, spot, { move: { [takerId]: { x: gx - dir * 12.4, y: CENTER_Y } }, focus: [takerId] });

  const keeperMove = (y: number): Record<string, Pt> => (keeperId ? { [keeperId]: { x: gx - dir * 1.3, y } } : {});
  if (result === "goal") {
    s.add(450, { x: gx, y: CENTER_Y + vs * 3.2 }, { move: keeperMove(CENTER_Y - vs * 3), focus: [takerId] });
    s.add(1300, { x: gx, y: CENTER_Y + vs * 3.2 }, { label: "penaltyGoal", focus: [takerId], reveal: true });
  } else if (result === "saved") {
    const y = CENTER_Y + vs * 3;
    s.add(450, { x: gx - dir * 1.3, y }, { move: keeperMove(y), focus: keeperId ? [keeperId] : [] });
    s.add(1300, { x: gx - dir * 1.3, y }, { label: "save", focus: keeperId ? [keeperId] : [], reveal: true });
  } else {
    const wide = vs > 0 ? GOAL_Y_MAX + 4.5 : GOAL_Y_MIN - 4.5;
    s.add(450, { x: gx + dir * 2, y: wide }, { move: keeperMove(CENTER_Y - vs * 3), focus: [takerId] });
    s.add(1300, { x: gx + dir * 2, y: wide }, { label: "miss", focus: [takerId], reveal: true });
  }
  return s.steps;
}

function goalScene(m: Extract<DuelMoment, { kind: "goal" }>, ctx: SceneContext): SceneStep[] {
  if (m.penalty) return penaltyScene(m.side, m.scorerId, "goal", m.minute, ctx);
  if (m.how === "corner" && m.assistId) return cornerGoalScene(m, m.assistId, ctx);
  if (m.how === "solo") return soloGoalScene(m, ctx);
  const dir = dirOf(m.side, ctx);
  const gx = attackGoalX(m.side, ctx.mySide);
  const keeperId = ctx.keeperOf[other(m.side)];
  const scorerHome = ctx.home[m.scorerId] ?? { x: gx - dir * 30, y: CENTER_Y };
  const assistHome = m.assistId ? ctx.home[m.assistId] : undefined;
  const start = assistHome ?? { x: gx - dir * 42, y: CENTER_Y };
  // a header is met closer to the goal than a shot from distance
  const shotSpot: Pt = { x: gx - dir * (m.how === "header" ? 8 : 13), y: clamp(scorerHome.y, m.how === "header" ? 24 : 20, m.how === "header" ? 40 : 44) };
  const vs = m.minute % 2 === 0 ? 1 : -1;
  const target: Pt = { x: gx, y: CENTER_Y + vs * 3.4 };

  const s = stepper();
  s.add(450, start, { focus: m.assistId ? [m.assistId] : [] });
  s.add(600, shotSpot, { move: { [m.scorerId]: shotSpot }, focus: [m.scorerId] });
  s.add(450, target, {
    move: keeperId ? { [keeperId]: { x: gx - dir * 1.5, y: CENTER_Y - vs * 3.4 } } : {},
    focus: [m.scorerId],
  });
  s.add(1300, target, { label: "goal", focus: [m.scorerId], reveal: true });
  return s.steps;
}

/** A dribbler beats the markers one after another on his own and finishes: three defenders are left behind. */
function soloGoalScene(m: Extract<DuelMoment, { kind: "goal" }>, ctx: SceneContext): SceneStep[] {
  const dir = dirOf(m.side, ctx);
  const gx = attackGoalX(m.side, ctx.mySide);
  const keeperId = ctx.keeperOf[other(m.side)];
  const scorerHome = ctx.home[m.scorerId] ?? { x: gx - dir * 34, y: CENTER_Y };
  const vs = m.minute % 2 === 0 ? 1 : -1;
  const target: Pt = { x: gx, y: CENTER_Y + vs * 3.4 };
  const foes = outfield(other(m.side), ctx);
  const start: Pt = { x: gx - dir * 38, y: clamp(scorerHome.y, 14, 50) };
  const shotSpot: Pt = { x: gx - dir * 13, y: clamp(scorerHome.y + (CENTER_Y - scorerHome.y) * 0.5, 22, 42) };
  // the three markers nearest to the run: each steps up, is beaten, and is left behind on the other side
  const route: Pt[] = [0.34, 0.62, 0.86].map((f, i) => ({
    x: start.x + (shotSpot.x - start.x) * f,
    y: start.y + (shotSpot.y - start.y) * f + (i % 2 === 0 ? 2.4 : -2.4),
  }));
  const taken = new Set<string>();
  const marker = (at: Pt): string | null => {
    let best: string | null = null;
    let bestD = Infinity;
    for (const id of foes) {
      if (taken.has(id)) continue;
      const p = ctx.home[id];
      const d = (p.x - at.x) ** 2 + (p.y - at.y) ** 2;
      if (d < bestD) {
        best = id;
        bestD = d;
      }
    }
    if (best) taken.add(best);
    return best;
  };

  const s = stepper();
  s.add(450, start, { move: { [m.scorerId]: start }, focus: [m.scorerId] });
  route.forEach((spot, i) => {
    const foe = marker(spot);
    // the marker closes in, then the dribbler goes past and the marker ends up behind him
    if (foe) s.add(380, spot, { move: { [m.scorerId]: spot, [foe]: { x: spot.x + dir * 1.4, y: spot.y + (i % 2 === 0 ? -1 : 1) } }, focus: [m.scorerId, foe] });
    else s.add(380, spot, { move: { [m.scorerId]: spot }, focus: [m.scorerId] });
    if (foe) s.add(320, { x: spot.x + dir * 3, y: spot.y }, { move: { [m.scorerId]: { x: spot.x + dir * 3, y: spot.y }, [foe]: { x: spot.x - dir * 1.5, y: spot.y + (i % 2 === 0 ? 3 : -3) } }, focus: [m.scorerId] });
  });
  s.add(400, shotSpot, { move: { [m.scorerId]: shotSpot }, focus: [m.scorerId] });
  s.add(450, target, {
    move: keeperId ? { [keeperId]: { x: gx - dir * 1.5, y: CENTER_Y - vs * 3.4 } } : {},
    focus: [m.scorerId],
  });
  s.add(1300, target, { label: "goal", focus: [m.scorerId], reveal: true });
  return s.steps;
}

function saveScene(m: Extract<DuelMoment, { kind: "save" }>, ctx: SceneContext): SceneStep[] {
  const dir = dirOf(m.side, ctx);
  const gx = attackGoalX(m.side, ctx.mySide);
  const shooterHome = ctx.home[m.shooterId] ?? { x: gx - dir * 30, y: CENTER_Y };
  const shotSpot: Pt = { x: gx - dir * 15, y: clamp(shooterHome.y, 18, 46) };
  const vs = m.minute % 2 === 0 ? 1 : -1;
  const stop: Pt = { x: gx - dir * 1.6, y: CENTER_Y + vs * 3 };

  const s = stepper();
  s.add(500, shotSpot, { move: { [m.shooterId]: shotSpot }, focus: [m.shooterId] });
  s.add(450, stop, { move: { [m.keeperId]: stop }, focus: [m.keeperId] });
  s.add(1100, stop, { label: "save", focus: [m.keeperId], reveal: true });
  return s.steps;
}

/** The opponent standing closest to a player's usual spot: the one who gets fouled. */
export function nearestOpponent(playerId: string, ctx: SceneContext): string | null {
  const side = ctx.teamOf[playerId];
  const from = ctx.home[playerId];
  if (!side || !from) return null;
  let best: string | null = null;
  let bestD = Infinity;
  for (const id of outfield(other(side), ctx)) {
    const p = ctx.home[id];
    const d = (p.x - from.x) ** 2 + (p.y - from.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

function foulScene(
  m: Extract<DuelMoment, { kind: "foul" | "yellow" | "red" }>,
  victimId: string | null,
  ctx: SceneContext,
): SceneStep[] {
  const offender = ctx.home[m.playerId] ?? CENTER_SPOT;
  const victim = victimId ? ctx.home[victimId] : undefined;
  const spot: Pt = victim ? { x: (offender.x + victim.x) / 2, y: (offender.y + victim.y) / 2 } : offender;
  const dir = dirOf(m.side, ctx);
  const move: Record<string, Pt> = { [m.playerId]: { x: spot.x - dir * 1.4, y: spot.y + 0.8 } };
  if (victimId) move[victimId] = { x: spot.x + dir * 1.4, y: spot.y - 0.8 };

  const s = stepper();
  s.add(500, spot, { move, label: "foul", focus: victimId ? [m.playerId, victimId] : [m.playerId] });
  if (m.kind === "yellow") s.add(1200, spot, { label: "card", card: m.playerId, focus: [m.playerId], reveal: true });
  else if (m.kind === "red") s.add(1700, spot, { label: "red", card: m.playerId, red: true, focus: [m.playerId], reveal: true });
  else s.add(700, spot, { label: "foul", focus: [m.playerId], reveal: true });
  return s.steps;
}

/** Everyone's places for a corner: the taker at the flag, the best-placed attackers and the nearest defenders in the box. */
function cornerSetup(side: Side, takerId: string, minute: number, ctx: SceneContext, header: string | null = null) {
  const dir = dirOf(side, ctx);
  const gx = attackGoalX(side, ctx.mySide);
  const defending = other(side);
  const flagY = minute % 2 === 0 ? 1.5 : PITCH_H - 1.5;
  const flag: Pt = { x: gx - dir * 0.8, y: flagY };

  const attackers = outfield(side, ctx)
    .filter((id) => id !== takerId && id !== header)
    .sort((a, b) => dir * (ctx.home[b].x - ctx.home[a].x) || a.localeCompare(b))
    .slice(0, header ? 4 : 5);
  // the header is taken by the scorer, who stands in the best spot (the first one)
  if (header) attackers.unshift(header);
  const attackSpots: Pt[] = [
    { x: gx - dir * 7, y: 26 },
    { x: gx - dir * 9, y: 32 },
    { x: gx - dir * 7, y: 38 },
    { x: gx - dir * 12, y: 29 },
    { x: gx - dir * 12, y: 35 },
  ];
  const defenders = outfield(defending, ctx)
    .sort((a, b) => Math.abs(ctx.home[a].x - gx) - Math.abs(ctx.home[b].x - gx) || a.localeCompare(b))
    .slice(0, 4);
  const defendSpots: Pt[] = [
    { x: gx - dir * 5, y: 27 },
    { x: gx - dir * 5, y: 37 },
    { x: gx - dir * 8, y: 30 },
    { x: gx - dir * 8, y: 34 },
  ];
  const move: Record<string, Pt> = { [takerId]: flag };
  attackers.forEach((id, i) => (move[id] = attackSpots[i]));
  defenders.forEach((id, i) => (move[id] = defendSpots[i]));
  return { dir, gx, flag, move, headSpot: attackSpots[0] };
}

function cornerScene(m: Extract<DuelMoment, { kind: "corner" }>, ctx: SceneContext): SceneStep[] {
  const { dir, gx, flag, move } = cornerSetup(m.side, m.takerId, m.minute, ctx);
  const s = stepper();
  s.add(700, flag, { move, label: "corner", focus: [m.takerId] });
  s.add(650, { x: gx - dir * 8, y: CENTER_Y }, { focus: [m.takerId] });
  s.add(550, { x: gx - dir * 26, y: m.minute % 2 === 0 ? 22 : 42 }, { label: "corner", reveal: true });
  return s.steps;
}

/** A corner that ends in a goal: the taker delivers, the scorer rises in the box and heads it past the keeper. */
function cornerGoalScene(m: Extract<DuelMoment, { kind: "goal" }>, takerId: string, ctx: SceneContext): SceneStep[] {
  const { dir, gx, flag, move, headSpot } = cornerSetup(m.side, takerId, m.minute, ctx, m.scorerId);
  const keeperId = ctx.keeperOf[other(m.side)];
  const vs = m.minute % 2 === 0 ? 1 : -1;
  const target: Pt = { x: gx, y: CENTER_Y + vs * 3.4 };
  const s = stepper();
  s.add(700, flag, { move, label: "corner", focus: [takerId] });
  s.add(650, { x: headSpot.x, y: headSpot.y - 1 }, { focus: [takerId, m.scorerId] });
  s.add(450, target, {
    move: keeperId ? { [keeperId]: { x: gx - dir * 1.5, y: CENTER_Y - vs * 3.4 } } : {},
    focus: [m.scorerId],
  });
  s.add(1300, target, { label: "goal", focus: [m.scorerId], reveal: true });
  return s.steps;
}

function penaltyMissScene(m: Extract<DuelMoment, { kind: "penalty" }>, ctx: SceneContext): SceneStep[] {
  return penaltyScene(m.side, m.takerId, m.result === "saved" ? "saved" : "missed", m.minute, ctx);
}

/** The steps that play one moment of the match. The last step always has `reveal: true`. */
export function buildScene(m: DuelMoment, ctx: SceneContext): SceneStep[] {
  switch (m.kind) {
    case "goal":
      return goalScene(m, ctx);
    case "save":
      return saveScene(m, ctx);
    case "yellow":
    case "red":
      return foulScene(m, nearestOpponent(m.playerId, ctx), ctx);
    case "foul":
      return foulScene(m, m.victimId, ctx);
    case "corner":
      return cornerScene(m, ctx);
    case "penalty":
      return penaltyMissScene(m, ctx);
  }
}

export function sceneDuration(steps: SceneStep[]): number {
  return steps.reduce((sum, step) => sum + step.ms, 0);
}

/** How far a player with the ball has advanced from his usual spot (dribbling forward). */
const CARRIER_ADVANCE = 5;

/** Where the player who has the ball stands: his usual spot, a few steps towards the opponent's goal. */
export function carrierSpot(playerId: string, ctx: SceneContext): Pt {
  const home = ctx.home[playerId];
  const side = ctx.teamOf[playerId];
  if (!home || !side) return CENTER_SPOT;
  return { x: clamp(home.x + dirOf(side, ctx) * CARRIER_ADVANCE, 3, PITCH_W - 3), y: home.y };
}

/** The ball sits at the carrier's feet, a little in front of him. */
export function ballAtCarrier(playerId: string, ctx: SceneContext): Pt {
  const spot = carrierSpot(playerId, ctx);
  const side = ctx.teamOf[playerId];
  return { x: clamp(spot.x + (side ? dirOf(side, ctx) : 1) * 1.9, 1, PITCH_W - 1), y: spot.y };
}

/**
 * Where a player is drawn between scenes: near the usual spot, leaning towards the ball, and the
 * team with the ball pushes up while the other drops back. Goalkeepers stay near their line.
 * The player who has the ball (`carrier`) stands where `carrierSpot` says.
 */
export function displayPosition(
  playerId: string,
  ball: Pt,
  possession: Side,
  ctx: SceneContext,
  carrier: string | null = null,
): Pt {
  const home = ctx.home[playerId];
  const side = ctx.teamOf[playerId];
  if (!home || !side) return { x: PITCH_W / 2, y: CENTER_Y };
  if (carrier === playerId) return carrierSpot(playerId, ctx);
  const dir = dirOf(side, ctx);
  if (ctx.keeperOf[side] === playerId) {
    return { x: home.x, y: clamp(home.y + (ball.y - CENTER_Y) * 0.12, 24, 40) };
  }
  const push = side === possession ? 5 : -4;
  return {
    x: clamp(home.x + (ball.x - home.x) * 0.16 + dir * push, 3, PITCH_W - 3),
    y: clamp(home.y + (ball.y - home.y) * 0.12, 3, PITCH_H - 3),
  };
}

/** Open play: which team has the ball and which of its players is on it. */
export interface OpenPlay {
  carrier: string;
  possession: Side;
}

/** The outfield player of a side whose usual spot is closest to a point. */
function nearestOutfield(side: Side, to: Pt, ctx: SceneContext, exclude: string | null = null): string {
  const ids = outfield(side, ctx).filter((id) => id !== exclude);
  let best = ids[0] ?? playersOf(side, ctx)[0];
  let bestD = Infinity;
  for (const id of ids) {
    const p = ctx.home[id];
    const d = (p.x - to.x) ** 2 + (p.y - to.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

/** The ball is in the middle: the side kicking off starts with the player nearest the centre spot. */
export function kickoffPlay(side: Side, ctx: SceneContext): OpenPlay {
  return { carrier: nearestOutfield(side, CENTER_SPOT, ctx), possession: side };
}

/** Who has the ball once a moment of the match is over: a restart that follows from what happened. */
export function playAfter(m: DuelMoment, ctx: SceneContext): OpenPlay {
  const keeperPlay = (side: Side): OpenPlay => ({ carrier: ctx.keeperOf[side] ?? kickoffPlay(side, ctx).carrier, possession: side });
  switch (m.kind) {
    case "goal":
      return kickoffPlay(other(m.side), ctx);
    case "save":
      return keeperPlay(other(m.side));
    case "penalty":
      return keeperPlay(other(m.side));
    case "corner":
      return keeperPlay(other(m.side));
    case "foul":
      // free kick for the fouled team, taken by the player who was fouled
      return { carrier: m.victimId ?? nearestOutfield(other(m.side), ctx.home[m.playerId] ?? CENTER_SPOT, ctx), possession: other(m.side) };
    case "yellow":
    case "red":
      return { carrier: nearestOpponent(m.playerId, ctx) ?? kickoffPlay(other(m.side), ctx).carrier, possession: other(m.side) };
  }
}

/** Chance that the team with the ball loses it on a given pass, from its share of possession (0-1). */
export function turnoverChance(share: number): number {
  return clamp(0.44 * (1 - share), 0.08, 0.36);
}

/**
 * One step of open play. The player on the ball either passes to a team-mate (preferring a pass of
 * medium length, and one that goes forward) or loses it to the nearest opponent. The chance of losing
 * it follows the team's possession share, so over a match the possession figures roughly match the
 * report. `rand` is injected; this only draws the picture and never touches the result.
 */
export function nextOpenPlay(cur: OpenPlay, ctx: SceneContext, share: number, rand: () => number): OpenPlay {
  const from = carrierSpot(cur.carrier, ctx);
  const dir = dirOf(cur.possession, ctx);
  if (rand() < turnoverChance(share)) {
    const winner = nearestOutfield(other(cur.possession), from, ctx);
    return { carrier: winner, possession: other(cur.possession) };
  }
  const mates = outfield(cur.possession, ctx).filter((id) => id !== cur.carrier);
  const weights = mates.map((id) => {
    const to = carrierSpot(id, ctx);
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const forward = (dir * (to.x - from.x)) / Math.max(dist, 1);
    return Math.exp(-(((dist - 16) / 9) ** 2)) * (1 + 0.8 * forward) + 0.001;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rand() * total;
  for (let i = 0; i < mates.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return { carrier: mates[i], possession: cur.possession };
  }
  return { carrier: mates[mates.length - 1] ?? cur.carrier, possession: cur.possession };
}
