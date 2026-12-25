import type { DuelLane, DuelMoment } from "./duel";
import type { Side } from "./match";
import type { MatchStats } from "./matchEvents";
import { LANE_MODEL, POSITION_LINES } from "./config";
import { traitsOf } from "./traits";
import { hashSeed, mulberry32, shuffleInPlace, weightedPick, type RNG } from "./rng";
import type { XIEntry } from "./strength";
import { PITCH_H, PITCH_W, layoutMatch, mirror, type Pt } from "./pitchLayout";
import { CARRY_GAP, formationPositions } from "./playPositions";
import {
  CENTER_SPOT,
  buildScene,
  kickoffPlay,
  nearestOpponent,
  playAfter,
  turnoverChance,
  type SceneContext,
  type SceneLabelKind,
} from "./liveScenes";

/**
 * A deterministic simulation of the *play* for the live 2D view (pure, seeded, no Math.random).
 *
 * The result of the match (score, scorers, assists, saves, cards, fouls, corners, penalties) is decided by
 * the match model and arrives here as `moments`. This module plays the 90 minutes around them as a
 * sequence of frames: possession spells made of passes, dribbles, tackles, interceptions and long balls,
 * with each player placed by team shape, pressure and support; the share of the ball follows the report's
 * possession figures; extra shots (wide, blocked, saved; at most `MAX_DRAWN_SHOTS` per team to keep a
 * match watchable, in the proportions of the stats table) and a few offsides are scheduled; and every real moment is led into by a build-up chain that ends
 * with the assister / shooter / victim on the ball, then plays its scene (liveScenes.ts). A goal is
 * followed by a celebration and a replay range. Same input => same frames on every device, so both
 * clients of a 1v1 see the same match. Nothing here can change the result.
 *
 * Frames are computed in a canonical frame (side A attacks to the right) and mirrored for side B's view.
 */

export type PlayCue = "kick" | "whistle" | "roar" | "groan" | "card";

export interface PlayCommentary {
  code: string;
  a?: string;
  b?: string;
}

export interface PlayFrame {
  /** How long this frame lasts (milliseconds at the normal pace). */
  ms: number;
  /** Match minute (fractional) at the end of the frame; never goes backwards. */
  minute: number;
  ball: Pt;
  possession: Side;
  /** The team a caption belongs to. */
  side: Side | null;
  carrier: string | null;
  /** Position of every player. */
  moves: Record<string, Pt>;
  label: SceneLabelKind | null;
  card: string | null;
  /** The card shown is red. */
  cardRed: boolean;
  /** Players who have been sent off so far: they are drawn off the pitch and take no part in play. */
  sentOff: string[];
  focus: string[];
  /** After this frame this many moments of the timeline have happened (feed and score follow it). */
  reveal: number | null;
  /** Camera zoom hint (1 = whole pitch). */
  zoom: number;
  cue: PlayCue | null;
  commentary: PlayCommentary | null;
  celebrate: string | null;
  assist: string | null;
  phase: "play" | "scene" | "break";
}

/** After frame `after`, show frames `from..to` again (a goal replay). */
export interface PlayReplay {
  after: number;
  from: number;
  to: number;
}

export interface PlayTimeline {
  frames: PlayFrame[];
  replays: PlayReplay[];
  /** Share of open-play time each side had the ball (percent, adds to 100). */
  possession: Record<Side, number>;
}

export interface PlayInput {
  seed: number;
  xi: Record<Side, XIEntry[]>;
  moments: DuelMoment[];
  stats: Pick<MatchStats, "possessionA" | "possessionB" | "shotsA" | "shotsB" | "onTargetA" | "onTargetB">;
  /** The report's individual duels (attacker against his cover); a few of them are played out on the pitch. */
  duels?: Record<Side, DuelLane[]>;
  /** The side whose attacking direction is "to the right" on the screen. */
  viewSide: Side;
  endMinute: number;
}

const other = (s: Side): Side => (s === "A" ? "B" : "A");
const dirOf = (s: Side) => (s === "A" ? 1 : -1);
const goalX = (s: Side) => (s === "A" ? PITCH_W : 0);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** How many minutes before a scheduled item its build-up starts. */
const BUILD_LEAD = 2.2;
const HALF_TIME_MINUTE = 45;
/** Open play and build-ups run faster than the dramatic scenes (a whole match should take about a minute at 2x). */
const PLAY_PACE = 0.55;
/** At most this many unscored shots per team are drawn (the stats table still counts all of them). */
const MAX_DRAWN_SHOTS = 5;
/** At most this many of each team's duels are staged (the report still counts all of them). */
const MAX_DRAWN_DUELS = 6;

type Line = "GK" | "DEF" | "MID" | "FWD";
interface Skill {
  rate: number;
  /** Extra skill in dribbling (a dribbler) and in tackling (a lockdown defender or ball winner). */
  drb: number;
  tkl: number;
  att: number;
  def: number;
  line: Line;
}

type Scheduled =
  | { minute: number; kind: "moment"; index: number; m: DuelMoment }
  | { minute: number; kind: "shot"; side: Side; result: "wide" | "blocked" | "saved" }
  | { minute: number; kind: "offside"; side: Side }
  | { minute: number; kind: "duel"; side: Side; lane: DuelLane; won: boolean; stopperId: string | null };

interface Sim {
  rng: RNG;
  ctx: SceneContext;
  skill: Record<string, Skill>;
  share: Record<Side, number>;
  frames: PlayFrame[];
  replays: PlayReplay[];
  /** Positions at the end of the last frame. */
  pos: Record<string, Pt>;
  t: number;
  lastMinute: number;
  poss: Side;
  carrier: string;
  ball: Pt;
  timeBy: Record<Side, number>;
  /** Players sent off, in order. */
  out: string[];
  /** Where each player normally stands (kept for sent-off players, who leave `ctx`). */
  homeOf: Record<string, Pt>;
}

/** A seed both clients derive from the same report, so the play is identical on every device. */
export function playSeed(xi: Record<Side, XIEntry[]>, moments: DuelMoment[]): number {
  const ids = (["A", "B"] as Side[]).map((side) => xi[side].map((e) => e.player.id).join(",")).join("|");
  const m = moments.map((x) => `${x.kind}${x.minute}${x.side}`).join(";");
  return hashSeed(`play:${ids}:${m}`);
}

interface Emit {
  ms: number;
  ball?: Pt;
  poss?: Side;
  carrier?: string | null;
  over?: Record<string, Pt>;
  label?: SceneLabelKind | null;
  card?: string | null;
  red?: boolean;
  focus?: string[];
  reveal?: number | null;
  zoom?: number;
  cue?: PlayCue | null;
  comm?: PlayCommentary | null;
  celebrate?: string | null;
  assist?: string | null;
  side?: Side | null;
  phase?: PlayFrame["phase"];
}

function zoomAt(ball: Pt, poss: Side): number {
  return Math.abs(ball.x - goalX(poss)) < 30 ? 1.55 : 1.3;
}

function emit(s: Sim, e: Emit): number {
  const ball = e.ball ?? s.ball;
  const poss = e.poss ?? s.poss;
  const carrier = e.carrier === undefined ? s.carrier : e.carrier;
  const minute = Math.max(s.lastMinute, s.t);
  s.lastMinute = minute;
  const moves = formationPositions(s.ctx, ball, poss, carrier, e.over);
  // a sent-off player waits beside the touchline, near where he left
  s.out.forEach((id, i) => {
    const home = s.homeOf[id];
    moves[id] = { x: clamp(home.x, 4, PITCH_W - 4), y: PITCH_H + 2.2 + (i % 2) * 0.1 };
  });
  s.pos = moves;
  s.frames.push({
    ms: (e.phase ?? "play") === "play" ? Math.round(e.ms * PLAY_PACE) : e.ms,
    minute,
    ball,
    possession: poss,
    side: e.side ?? null,
    carrier,
    moves,
    label: e.label ?? null,
    card: e.card ?? null,
    cardRed: e.red ?? false,
    sentOff: [...s.out],
    focus: e.focus ?? [],
    reveal: e.reveal ?? null,
    zoom: e.zoom ?? zoomAt(ball, poss),
    cue: e.cue ?? null,
    commentary: e.comm ?? null,
    celebrate: e.celebrate ?? null,
    assist: e.assist ?? null,
    phase: e.phase ?? "play",
  });
  return s.frames.length - 1;
}

const outfieldOf = (s: Sim, side: Side): string[] =>
  Object.keys(s.ctx.home)
    .filter((id) => s.ctx.teamOf[id] === side && s.ctx.keeperOf[side] !== id)
    .sort();

function nearestOf(s: Sim, ids: string[], to: Pt): string {
  let best = ids[0];
  let bestD = Infinity;
  for (const id of ids) {
    const d = dist(s.pos[id] ?? s.ctx.home[id], to);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

/** Time passes during open play: the side with the ball gets the credit. */
function tick(s: Sim, minutes: number, creditPossession: boolean): void {
  s.t += minutes;
  if (creditPossession) s.timeBy[s.poss] += minutes;
}

/** The ball sits in front of the player who has it. */
function ballFor(s: Sim, id: string, side: Side): Pt {
  const p = s.pos[id] ?? s.ctx.home[id];
  return { x: clamp(p.x + dirOf(side) * CARRY_GAP, 1, PITCH_W - 1), y: clamp(p.y, 0.8, PITCH_H - 0.8) };
}

function setBall(s: Sim, side: Side, carrier: string, ball: Pt): void {
  s.poss = side;
  s.carrier = carrier;
  s.ball = ball;
}

/** The other team takes the ball (tackle, interception, free kick ...). */
function turnover(s: Sim, winner: string, at: Pt, comm: PlayCommentary | null, ms: number): void {
  const side = other(s.poss);
  setBall(s, side, winner, at);
  emit(s, { ms, comm, cue: "kick" });
  tick(s, 0.35, false);
}

function pickMate(s: Sim, weights: (id: string, p: Pt) => number, exclude: string[]): string | null {
  const side = s.poss;
  const mates = outfieldOf(s, side).filter((id) => id !== s.carrier && !exclude.includes(id));
  if (mates.length === 0) return null;
  const w = mates.map((id) => weights(id, s.pos[id]) + 0.001);
  return mates[weightedPick(s.rng, w)];
}

function passWeights(s: Sim, long: boolean) {
  const side = s.poss;
  const dir = dirOf(side);
  const from = s.pos[s.carrier];
  const foes = outfieldOf(s, other(side));
  return (_id: string, p: Pt): number => {
    const d = dist(from, p);
    const fwd = (dir * (p.x - from.x)) / Math.max(d, 1);
    const fit = long ? Math.exp(-(((d - 34) / 10) ** 2)) : Math.exp(-(((d - 16) / 9) ** 2));
    const open = Math.min(...foes.map((f) => dist(s.pos[f], p)));
    return fit * (1 + (long ? 1.4 : 0.8) * fwd) * clamp(open / 6, 0.5, 1.4);
  };
}

/** One piece of open play for the player on the ball. */
function openAction(s: Sim): void {
  const side = s.poss;
  const dir = dirOf(side);
  const me = s.carrier;
  const sk = s.skill[me];
  const nearGoal = Math.abs(s.ball.x - goalX(side)) < 20;
  const base = turnoverChance(s.share[side]) * (nearGoal ? 1.9 : 1);
  const weights: Record<Line, number[]> = {
    GK: [0.55, 0, 0.45],
    DEF: [0.74, 0.06, 0.2],
    MID: [0.72, 0.18, 0.1],
    FWD: [0.58, 0.34, 0.08],
  };
  // a dribbler takes his man on more often
  const mix = sk.drb > 0 ? [weights[sk.line][0] * 0.7, weights[sk.line][1] * 2.2 + 0.04, weights[sk.line][2] * 0.7] : weights[sk.line];
  const kind = (["pass", "dribble", "long"] as const)[weightedPick(s.rng, mix)];
  const foes = outfieldOf(s, other(side));
  const dt = 0.8 + s.rng() * 0.6;

  if (kind === "dribble") {
    const marker = nearestOf(s, foes, s.ball);
    const fail = clamp(base * 1.3 * (1 + (s.skill[marker].rate + s.skill[marker].tkl - sk.rate - sk.drb) / 110), 0.04, 0.6);
    if (s.rng() < fail) {
      turnover(s, marker, { x: s.ball.x + dir * 1.2, y: s.ball.y }, { code: "tackle", a: me, b: marker }, 440);
      s.t += dt - 0.35;
      return;
    }
    const to: Pt = {
      x: clamp(s.ball.x + dir * (5 + s.rng() * 4), 2, PITCH_W - 2),
      y: clamp(s.ball.y + (s.rng() - 0.5) * 8, 3, PITCH_H - 3),
    };
    setBall(s, side, me, to);
    emit(s, { ms: 520, comm: s.rng() < 0.45 ? { code: "dribble", a: me } : null });
    tick(s, dt, true);
    return;
  }

  const long = kind === "long";
  const receiver = pickMate(s, passWeights(s, long), []);
  if (!receiver) {
    const to: Pt = { x: clamp(s.ball.x + dir * 5, 2, PITCH_W - 2), y: s.ball.y };
    setBall(s, side, me, to);
    emit(s, { ms: 480 });
    tick(s, dt, true);
    return;
  }
  const rp = s.pos[receiver];
  const dest: Pt = { x: clamp(rp.x + dir * 2.5, 2, PITCH_W - 2), y: clamp(rp.y, 1.5, PITCH_H - 1.5) };
  const d = dist(s.ball, dest);
  const near = nearestOf(s, foes, dest);
  const fail = clamp(base * 0.85 * (long ? 1.6 : 1) * (0.7 + d / 34) * (1 + (s.skill[near].rate - sk.rate) / 140), 0.03, 0.55);
  const ms = clamp(380 + d * 9, 400, 880);
  if (s.rng() >= fail) {
    setBall(s, side, receiver, dest);
    emit(s, { ms, cue: "kick", comm: long ? { code: "longBall", a: me } : null });
    tick(s, dt, true);
    return;
  }
  // the pass goes wrong
  const foe = other(side);
  const roll = s.rng();
  const attackedGoal = goalX(side);
  if (Math.abs(dest.x - attackedGoal) < 16 && roll < 0.5) {
    const keeper = s.ctx.keeperOf[foe] ?? nearestOf(s, foes, dest);
    const kp = s.pos[keeper];
    setBall(s, foe, keeper, { x: kp.x + dirOf(foe) * CARRY_GAP, y: kp.y });
    emit(s, { ms, comm: { code: "goalKick", a: keeper } });
  } else if (roll < 0.25) {
    const y = dest.y < PITCH_H / 2 ? 0.8 : PITCH_H - 0.8;
    const taker = nearestOf(s, foes, { x: dest.x, y });
    setBall(s, foe, taker, { x: dest.x, y });
    emit(s, { ms, comm: { code: "throwIn", a: taker } });
  } else {
    const mid: Pt = { x: (s.ball.x + dest.x) / 2, y: (s.ball.y + dest.y) / 2 };
    const winner = nearestOf(s, foes, mid);
    const wp = s.pos[winner];
    setBall(s, foe, winner, { x: clamp(wp.x + dirOf(foe) * CARRY_GAP, 1, PITCH_W - 1), y: wp.y });
    emit(s, { ms: Math.min(ms, 520), comm: { code: "intercept", a: me, b: winner }, cue: "kick" });
  }
  tick(s, dt, true);
}

/** Passes of a guaranteed chain: the ball reaches `to` (used for build-ups). */
function passTo(s: Sim, to: string, comm: PlayCommentary | null = null): void {
  if (to === s.carrier) return;
  const side = s.poss;
  const rp = s.pos[to];
  const dest: Pt = { x: clamp(rp.x + dirOf(side) * 2, 2, PITCH_W - 2), y: clamp(rp.y, 1.5, PITCH_H - 1.5) };
  const ms = clamp(380 + dist(s.ball, dest) * 9, 400, 800);
  setBall(s, side, to, dest);
  emit(s, { ms, cue: "kick", comm });
  tick(s, 0.7, true);
}

/** Gets the ball to `side` (a tackle or interception) if it does not have it. */
function winPossession(s: Sim, side: Side): void {
  if (s.poss === side) return;
  const lost = s.carrier;
  const winner = nearestOf(s, outfieldOf(s, side), s.ball);
  const wp = s.pos[winner];
  setBall(s, side, winner, { x: clamp(wp.x + dirOf(side) * CARRY_GAP, 1, PITCH_W - 1), y: wp.y });
  emit(s, { ms: 440, cue: "kick", comm: { code: s.rng() < 0.5 ? "tackle" : "intercept", a: lost, b: winner } });
  tick(s, 0.4, false);
}

/** A chain of 2-3 passes ending with `target` on the ball. */
function buildUp(s: Sim, side: Side, target: string, finalComm: PlayCommentary | null = null, short = false): void {
  winPossession(s, side);
  const dir = dirOf(side);
  const hops = short ? (s.rng() < 0.5 ? 1 : 0) : 1 + (s.rng() < 0.55 ? 1 : 0) + (s.rng() < 0.3 ? 1 : 0);
  for (let i = 0; i < hops; i++) {
    const from = s.pos[s.carrier];
    const next = pickMate(
      s,
      (_id, p) => {
        const d = dist(from, p);
        return Math.exp(-(((d - 15) / 10) ** 2)) * (1 + 1.2 * ((dir * (p.x - from.x)) / Math.max(d, 1)));
      },
      [target],
    );
    if (next) passTo(s, next);
  }
  passTo(s, target, finalComm);
  // `target` may have been the carrier already: make sure he is the one on the ball
  s.carrier = target;
}

function lineOfPosition(entry: XIEntry): Line {
  return POSITION_LINES[entry.slot.position] as Line;
}

function restart(s: Sim, side: Side, carrier: string, at: Pt, comm: PlayCommentary | null, ms = 650): void {
  setBall(s, side, carrier, at);
  emit(s, { ms, comm, cue: comm?.code === "kickoff" ? "whistle" : null });
  tick(s, 0.2, false);
}

function keeperRestart(s: Sim, side: Side): void {
  const keeper = s.ctx.keeperOf[side];
  if (!keeper) return;
  const home = s.ctx.home[keeper];
  restart(s, side, keeper, { x: home.x + dirOf(side) * CARRY_GAP, y: home.y }, { code: "goalKick", a: keeper }, 500);
}

function kickoffFor(s: Sim, side: Side): void {
  const k = kickoffPlay(side, s.ctx);
  restart(s, side, k.carrier, { x: CENTER_SPOT.x + dirOf(side) * 0.4, y: CENTER_SPOT.y }, { code: "kickoff", a: k.carrier }, 800);
}

const zoomForLabel = (label: SceneLabelKind | null, ball: Pt, poss: Side): number => {
  switch (label) {
    case "goal":
    case "penaltyGoal":
    case "save":
    case "miss":
    case "wide":
    case "penalty":
      return 1.75;
    case "corner":
      return 1.6;
    case "foul":
    case "card":
    case "red":
      return 1.9;
    case "offside":
      return 1.45;
    case "halfTime":
    case "fullTime":
      return 1;
    default:
      return zoomAt(ball, poss);
  }
};

function cueForLabel(label: SceneLabelKind | null): PlayCue | null {
  if (label === "goal" || label === "penaltyGoal") return "roar";
  if (label === "save" || label === "miss" || label === "wide") return "groan";
  if (label === "card" || label === "red") return "card";
  if (label === "foul" || label === "offside") return "whistle";
  if (label === "corner") return "kick";
  return null;
}

/** Plays the scene of a real moment of the report, then the celebration, a replay mark and the restart. */
function cornerBuildUp(s: Sim, side: Side, takerId: string): void {
  const winger = nearestOf(
    s,
    outfieldOf(s, side).filter((id) => id !== takerId),
    { x: goalX(side) - dirOf(side) * 12, y: PITCH_H / 2 },
  );
  buildUp(s, side, winger, null, true);
  const defender = nearestOf(s, outfieldOf(s, other(side)), s.ball);
  emit(s, { ms: 520, cue: "kick", comm: { code: "clearance", a: winger, b: defender }, ball: { x: goalX(side) - dirOf(side) * 1.5, y: s.ball.y < PITCH_H / 2 ? 2 : PITCH_H - 2 } });
}

/** A player is sent off: he leaves the scene's player list, so nobody passes to him or marks him any more. */
function dismiss(s: Sim, id: string): void {
  const home = { ...s.ctx.home };
  const teamOf = { ...s.ctx.teamOf };
  delete home[id];
  delete teamOf[id];
  s.ctx = { ...s.ctx, home, teamOf };
  s.out.push(id);
}

function playMoment(s: Sim, m: DuelMoment, index: number): void {
  const fouled = m.kind === "foul" || m.kind === "yellow" || m.kind === "red";
  const startFrame = s.frames.length;
  const penalty = (m.kind === "goal" && m.penalty) || m.kind === "penalty";

  // build-up
  switch (m.kind) {
    case "goal":
      if (m.penalty) buildUp(s, m.side, m.scorerId);
      else if (m.how === "corner" && m.assistId) cornerBuildUp(s, m.side, m.assistId);
      else if (m.how === "solo") buildUp(s, m.side, m.scorerId, { code: "solo", a: m.scorerId }, true);
      else buildUp(s, m.side, m.assistId ?? m.scorerId, m.assistId ? { code: m.how === "header" ? "cross" : "throughBall", a: m.assistId, b: m.scorerId } : null);
      break;
    case "save":
      buildUp(s, m.side, m.shooterId, null, true);
      break;
    case "penalty":
      buildUp(s, m.side, m.takerId);
      break;
    case "corner":
      cornerBuildUp(s, m.side, m.takerId);
      break;
    case "foul":
      buildUp(s, other(m.side), m.victimId, null, true);
      break;
    case "yellow":
    case "red":
      buildUp(s, other(m.side), nearestOpponent(m.playerId, s.ctx) ?? s.carrier, null, true);
      break;
  }
  if (penalty) {
    const taker = m.kind === "goal" ? m.scorerId : m.kind === "penalty" ? m.takerId : "";
    const offender = nearestOf(s, outfieldOf(s, other(m.side)), s.ball);
    emit(s, { ms: 720, label: "foul", focus: [offender, taker], side: other(m.side), cue: "whistle", zoom: 1.9, comm: { code: "penaltyAwarded", a: taker, b: offender }, carrier: null });
  }

  // the scene itself
  const scenePoss = fouled ? other(m.side) : m.side;
  let revealFrame = -1;
  const steps = buildScene(m, s.ctx);
  steps.forEach((st, i) => {
    const goalStep = st.label === "goal" || st.label === "penaltyGoal";
    const idx = emit(s, {
      ms: st.ms,
      ball: st.ball,
      poss: scenePoss,
      carrier: null,
      over: st.moves,
      label: st.label,
      card: st.card,
      red: st.red,
      focus: st.focus,
      reveal: st.reveal ? index + 1 : null,
      zoom: zoomForLabel(st.label, st.ball, scenePoss),
      cue: cueForLabel(st.label) ?? (i === 0 && m.kind !== "foul" && m.kind !== "yellow" && m.kind !== "red" ? "kick" : null),
      side: m.side,
      assist: goalStep && m.kind === "goal" ? m.assistId : null,
      phase: "scene",
    });
    if (goalStep) revealFrame = idx;
  });
  s.t = Math.max(s.t, m.minute);
  const last = steps[steps.length - 1];

  if (m.kind === "goal") {
    const dir = dirOf(m.side);
    const gx = goalX(m.side);
    const home = s.ctx.home[m.scorerId];
    const spot: Pt = { x: gx - dir * 5, y: home.y < PITCH_H / 2 ? 5 : PITCH_H - 5 };
    const crowd = outfieldOf(s, m.side)
      .filter((id) => id !== m.scorerId)
      .sort((a, b) => dist(s.pos[a], spot) - dist(s.pos[b], spot) || a.localeCompare(b))
      .slice(0, 4);
    const over: Record<string, Pt> = { [m.scorerId]: spot };
    crowd.forEach((id, i) => {
      over[id] = { x: spot.x - dir * (3 + (i % 2) * 2.4), y: clamp(spot.y + (i - 1.5) * 3.2, 3, PITCH_H - 3) };
    });
    const celebrate = emit(s, {
      ms: 1500,
      ball: last.ball,
      poss: m.side,
      carrier: null,
      over,
      label: m.penalty ? "penaltyGoal" : "goal",
      focus: [m.scorerId],
      celebrate: m.scorerId,
      assist: m.assistId,
      zoom: 1.6,
      side: m.side,
      cue: null,
      phase: "scene",
    });
    if (!m.penalty && revealFrame >= 0) s.replays.push({ after: celebrate, from: startFrame, to: revealFrame });
  }

  // the restart that follows from what happened
  const next = playAfter(m, s.ctx);
  if (m.kind === "red") dismiss(s, m.playerId);
  if (m.kind === "goal") kickoffFor(s, next.possession);
  else if (next.carrier === s.ctx.keeperOf[next.possession]) keeperRestart(s, next.possession);
  else restart(s, next.possession, next.carrier, ballFor(s, next.carrier, next.possession), null);
}

/** A shot that does not become a goal: wide, blocked or saved. */
function playShot(s: Sim, side: Side, result: "wide" | "blocked" | "saved"): void {
  const dir = dirOf(side);
  const gx = goalX(side);
  const foe = other(side);
  const att = outfieldOf(s, side);
  const shooter = att[weightedPick(s.rng, att.map((id) => Math.max(1, s.skill[id].att - 40) * (s.skill[id].line === "FWD" ? 2.2 : s.skill[id].line === "MID" ? 1.2 : 0.3)))];
  buildUp(s, side, shooter, null, true);
  const spot: Pt = { x: gx - dir * (14 + s.rng() * 10), y: clamp(s.pos[shooter].y, 16, 48) };
  emit(s, { ms: 420, ball: spot, over: { [shooter]: { x: spot.x - dir * CARRY_GAP, y: spot.y } }, carrier: shooter, focus: [shooter], cue: "kick", zoom: 1.7 });
  tick(s, 0.3, true);
  const keeper = s.ctx.keeperOf[foe];
  if (result === "wide") {
    const y = s.rng() < 0.5 ? 28 - 4 - s.rng() * 5 : 36 + 4 + s.rng() * 5;
    emit(s, { ms: 560, ball: { x: gx + dir * 1.8, y }, carrier: null, label: "wide", focus: [shooter], side, cue: "groan", zoom: 1.75, comm: { code: "shotWide", a: shooter }, phase: "scene" });
    tick(s, 0.2, false);
    keeperRestart(s, foe);
  } else if (result === "blocked") {
    const blocker = nearestOf(s, outfieldOf(s, foe), { x: spot.x + dir * 4, y: spot.y });
    const bp = s.pos[blocker];
    emit(s, { ms: 420, ball: { x: bp.x - dir * 0.5, y: bp.y }, carrier: null, focus: [shooter, blocker], side, cue: "kick", comm: { code: "shotBlocked", a: shooter, b: blocker }, zoom: 1.7 });
    setBall(s, foe, blocker, { x: bp.x + dirOf(foe) * CARRY_GAP, y: bp.y });
    emit(s, { ms: 560 });
    tick(s, 0.35, false);
  } else if (keeper) {
    const y = PITCH_H / 2 + (s.rng() - 0.5) * 6;
    emit(s, { ms: 460, ball: { x: gx - dir * 1.6, y }, carrier: null, over: { [keeper]: { x: gx - dir * 1.6, y } }, focus: [keeper], label: "save", side, cue: "groan", zoom: 1.75, comm: { code: "shotSaved", a: shooter, b: keeper }, phase: "scene" });
    tick(s, 0.25, false);
    keeperRestart(s, foe);
  }
}

/**
 * One of the report's duels staged on the pitch: the attacker gets the ball, his main marker and a second covering
 * player close in while a team-mate offers a pass; then he either beats the cover or loses the ball to the player the
 * report says stopped him.
 */
function playDuel(s: Sim, item: Extract<Scheduled, { kind: "duel" }>): void {
  const { side, lane, won } = item;
  const dir = dirOf(side);
  const live = (id: string) => !s.out.includes(id) && s.ctx.home[id] !== undefined;
  if (!live(lane.attackerId)) return;
  const covering = lane.markerIds.filter(live);
  const marker = won ? covering[0] : item.stopperId && live(item.stopperId) ? item.stopperId : covering[0];
  if (!marker) return;
  const helper = covering.find((id) => id !== marker);
  const mate = lane.supporterIds.find((id) => live(id) && id !== lane.attackerId);

  buildUp(s, side, lane.attackerId, null, true);
  const me = s.pos[lane.attackerId];
  const swing = s.rng() < 0.5 ? 1 : -1;
  const at: Pt = { x: clamp(me.x, 6, PITCH_W - 6), y: clamp(me.y, 5, PITCH_H - 5) };
  const over: Record<string, Pt> = {
    [lane.attackerId]: at,
    [marker]: { x: at.x + dir * 2.4, y: at.y },
  };
  if (helper) over[helper] = { x: at.x + dir * 4.5, y: clamp(at.y + swing * 3.5, 3, PITCH_H - 3) };
  if (mate) over[mate] = { x: at.x - dir * 3, y: clamp(at.y - swing * 5, 3, PITCH_H - 3) };
  emit(s, { ms: 520, ball: { x: at.x + dir * CARRY_GAP, y: at.y }, carrier: lane.attackerId, over, focus: [lane.attackerId, marker], label: "duel", side, zoom: 1.85, phase: "scene" });

  if (won) {
    const past: Pt = { x: clamp(at.x + dir * 8, 2, PITCH_W - 2), y: clamp(at.y - swing * 2.5, 3, PITCH_H - 3) };
    setBall(s, side, lane.attackerId, { x: clamp(past.x + dir * CARRY_GAP, 1, PITCH_W - 1), y: past.y });
    emit(s, {
      ms: 560,
      over: { [lane.attackerId]: past, [marker]: { x: at.x - dir * 1.5, y: at.y + swing * 2 }, ...(helper ? { [helper]: { x: at.x + dir * 3, y: at.y + swing * 4 } } : {}) },
      focus: [lane.attackerId],
      cue: "kick",
      comm: { code: "duelWon", a: lane.attackerId, b: marker },
      zoom: 1.7,
    });
    tick(s, 0.45, true);
  } else {
    turnover(s, marker, { x: at.x + dir * 1.8, y: at.y }, { code: "duelLost", a: lane.attackerId, b: marker }, 520);
  }
}

/** A through ball to a runner who was offside: the flag goes up and the defending side restarts. */
function playOffside(s: Sim, side: Side): void {
  const dir = dirOf(side);
  const fwd = outfieldOf(s, side).filter((id) => s.skill[id].line === "FWD");
  const runner = (fwd.length > 0 ? fwd : outfieldOf(s, side))[Math.floor(s.rng() * Math.max(1, fwd.length))];
  buildUp(s, side, nearestOf(s, outfieldOf(s, side).filter((id) => id !== runner), s.ball), null, true);
  const at: Pt = { x: clamp(goalX(side) - dir * (16 + s.rng() * 8), 2, PITCH_W - 2), y: clamp(s.pos[runner].y, 8, PITCH_H - 8) };
  emit(s, { ms: 560, ball: at, carrier: null, focus: [runner], cue: "kick", zoom: 1.5 });
  emit(s, { ms: 700, ball: at, carrier: null, label: "offside", focus: [runner], side, cue: "whistle", zoom: 1.45, comm: { code: "offside", a: runner }, phase: "scene" });
  tick(s, 0.3, false);
  const foe = other(side);
  const taker = nearestOf(s, outfieldOf(s, foe), at);
  restart(s, foe, taker, { x: at.x + dirOf(foe) * CARRY_GAP, y: at.y }, null);
}

function halfTime(s: Sim): void {
  emit(s, { ms: 1500, ball: CENTER_SPOT, carrier: null, label: "halfTime", zoom: 1, cue: "whistle", phase: "break" });
  kickoffFor(s, "B");
}

function scheduleItems(
  rng: RNG,
  input: PlayInput,
): Scheduled[] {
  const items: Scheduled[] = input.moments.map((m, index) => ({ minute: m.minute, kind: "moment", index, m }));
  const reg = input.moments.filter((m) => m.minute <= 90);
  const count = (side: Side, pick: (m: DuelMoment) => boolean) => reg.filter((m) => m.side === side && pick(m)).length;
  for (const side of ["A", "B"] as Side[]) {
    const shots = side === "A" ? input.stats.shotsA : input.stats.shotsB;
    const onTarget = side === "A" ? input.stats.onTargetA : input.stats.onTargetB;
    const goals = count(side, (m) => m.kind === "goal");
    const saves = count(side, (m) => m.kind === "save" || (m.kind === "penalty" && m.result === "saved"));
    const missedPens = count(side, (m) => m.kind === "penalty" && m.result === "missed");
    const saved = clamp(onTarget - goals - saves, 0, 8);
    const off = clamp(shots - onTarget - missedPens, 0, 14);
    const blocked = Math.round(off * 0.4);
    const results: ("wide" | "blocked" | "saved")[] = [
      ...Array<"saved">(saved).fill("saved"),
      ...Array<"blocked">(blocked).fill("blocked"),
      ...Array<"wide">(off - blocked).fill("wide"),
    ];
    shuffleInPlace(rng, results);
    for (const result of results.slice(0, MAX_DRAWN_SHOTS)) items.push({ minute: 3 + rng() * 85, kind: "shot", side, result });
    // a handful of the report's duels are staged, with the outcome the report recorded for them
    const events = (input.duels?.[side] ?? []).flatMap((lane) => lane.events.map((e) => ({ lane, e })));
    shuffleInPlace(rng, events);
    for (const { lane, e } of events.slice(0, MAX_DRAWN_DUELS)) {
      items.push({ minute: 4 + rng() * 84, kind: "duel", side, lane, won: e.won, stopperId: e.stopperId });
    }
    const offsides = Math.floor(rng() * 2);
    for (let i = 0; i < offsides; i++) items.push({ minute: 5 + rng() * 80, kind: "offside", side });
  }
  // real moments keep their order (the feed follows it); the extras are placed around them by minute
  const rank = (x: Scheduled) => (x.kind === "moment" ? 0 : 1);
  const order = (x: Scheduled) => (x.kind === "moment" ? x.index : 0);
  return items.sort((a, b) => a.minute - b.minute || rank(a) - rank(b) || order(a) - order(b));
}

export function simulatePlay(input: PlayInput): PlayTimeline {
  const rng = mulberry32(input.seed);
  const ctx: SceneContext = (() => {
    const teamOf: Record<string, Side> = {};
    for (const side of ["A", "B"] as Side[]) for (const e of input.xi[side]) teamOf[e.player.id] = side;
    const keeper = (list: XIEntry[]) => list.find((e) => e.slot.position === "GK")?.player.id ?? null;
    return { home: layoutMatch(input.xi, "A"), teamOf, keeperOf: { A: keeper(input.xi.A), B: keeper(input.xi.B) }, mySide: "A" as Side };
  })();
  const skill: Record<string, Skill> = {};
  for (const side of ["A", "B"] as Side[]) {
    for (const e of input.xi[side]) {
      const tr = traitsOf(e.player);
      skill[e.player.id] = {
        rate: e.player.rating,
        att: e.player.attack,
        def: e.player.defense,
        line: lineOfPosition(e),
        drb: tr.dribbler ? LANE_MODEL.DRIBBLER : 0,
        tkl: tr.lockdown ? LANE_MODEL.LOCKDOWN : tr.ballwinner ? LANE_MODEL.BALLWINNER : 0,
      };
    }
  }
  const total = input.stats.possessionA + input.stats.possessionB || 100;
  const share: Record<Side, number> = { A: input.stats.possessionA / total, B: input.stats.possessionB / total };

  const start = kickoffPlay("A", ctx);
  const s: Sim = {
    rng,
    ctx,
    skill,
    share,
    frames: [],
    replays: [],
    pos: { ...ctx.home },
    t: 0,
    lastMinute: 0,
    poss: "A",
    carrier: start.carrier,
    ball: { x: CENTER_SPOT.x + 0.4, y: CENTER_SPOT.y },
    timeBy: { A: 0, B: 0 },
    out: [],
    homeOf: ctx.home,
  };
  emit(s, { ms: 900, cue: "whistle", comm: { code: "kickoff", a: start.carrier }, phase: "break", zoom: 1 });

  const items = scheduleItems(rng, input);
  let next = 0;
  let halfDone = input.endMinute <= HALF_TIME_MINUTE;
  let guard = 0;
  while (s.t < input.endMinute && guard++ < 4000) {
    const item = items[next];
    // the break comes as soon as the clock reaches 45', once the first half's own items (minute <= 45) have been played
    const secondHalfNext = item === undefined || item.minute > HALF_TIME_MINUTE;
    if (!halfDone && s.t >= HALF_TIME_MINUTE && secondHalfNext) {
      halfTime(s);
      halfDone = true;
      continue;
    }
    // an item of the second half does not start (and so cannot push the clock past) the break
    const waitsForBreak = !halfDone && item !== undefined && item.minute > HALF_TIME_MINUTE;
    if (item && !waitsForBreak && item.minute - s.t <= BUILD_LEAD) {
      next += 1;
      const before = s.t;
      if (item.kind === "moment") playMoment(s, item.m, item.index);
      else if (item.kind === "shot") playShot(s, item.side, item.result);
      else if (item.kind === "duel") playDuel(s, item);
      else playOffside(s, item.side);
      // the build-up and the scene are staged for the picture, they are not extra match time: the clock goes back to
      // where the schedule puts it, otherwise every item (about 40 a match) pushes it ahead and the half-time break
      // (and the whole second half) slides later and later
      s.t = Math.max(before, item.minute);
      continue;
    }
    openAction(s);
  }
  // a real moment right at the final whistle still has to be played (the feed and the score depend on it)
  for (; next < items.length; next++) {
    const item = items[next];
    if (item.kind === "moment") playMoment(s, item.m, item.index);
  }
  emit(s, { ms: 1200, ball: CENTER_SPOT, carrier: null, label: "fullTime", zoom: 1, cue: "whistle", phase: "break" });

  const played = s.timeBy.A + s.timeBy.B || 1;
  const possession: Record<Side, number> = { A: Math.round((100 * s.timeBy.A) / played), B: 0 };
  possession.B = 100 - possession.A;

  if (input.viewSide === "B") {
    for (const f of s.frames) {
      f.ball = mirror(f.ball);
      for (const id of Object.keys(f.moves)) f.moves[id] = mirror(f.moves[id]);
    }
  }
  return { frames: s.frames, replays: s.replays, possession };
}
