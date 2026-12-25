import { ARCADE } from "./config";
import type { Side } from "./match";
import { GOAL_Y_MAX, GOAL_Y_MIN, PITCH_H, PITCH_W } from "./pitchLayout";
import type { RNG } from "./rng";
import type { Position } from "./types";

/**
 * Types and the basic ball actions of the hand-played 2D match (see arcade.ts). Pure and deterministic:
 * every random number comes from the game's own seeded rng. Side "A" attacks towards x = 100, side "B"
 * towards x = 0.
 */

/** What the player is doing this frame. `pass`, `shoot` and `switchPlayer` are one-frame presses. */
export interface ArcadeInput {
  /** Movement, each -1..1 (x right, y down). */
  dx: number;
  dy: number;
  pass: boolean;
  shoot: boolean;
  switchPlayer: boolean;
  /** The "contest" button: draw several team-mates into a fight for the ball (needs the other team to have it, or nobody). */
  contest?: boolean;
}

export const NO_INPUT: ArcadeInput = { dx: 0, dy: 0, pass: false, shoot: false, switchPlayer: false, contest: false };

export interface Body {
  id: string;
  side: Side;
  pos: Position;
  index: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Facing (unit vector). */
  fx: number;
  fy: number;
  /** Formation spot in absolute pitch coordinates. */
  homeX: number;
  homeY: number;
  speed: number;
  /** Skills, roughly the player's rating (40-99). */
  passSkill: number;
  shotSkill: number;
  tackleSkill: number;
  gkSkill: number;
  /** Where a computer-controlled player is heading. */
  tx: number;
  ty: number;
  tackleCd: number;
  stun: number;
  think: number;
  /** How long he has held the ball. */
  hold: number;
}

export interface Flight {
  kind: "pass" | "shot";
  side: Side;
  from: number;
  /** Intended receiver of a pass (-1 for a shot). */
  target: number;
  age: number;
  /** Opponents who already had their one chance at this ball. */
  tried: number[];
  /** Where a shot will cross the goal line, and whether that is between the posts. */
  crossY: number;
  onTarget: boolean;
  /** How far (-1..1 of the keeper's read error) the keeper misjudges where this shot will cross. */
  gkErr: number;
}

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  owner: number | null;
  flight: Flight | null;
  lastTouch: number;
  /** The last completed pass: who gave it, who got it and when (for credits on a goal). */
  assist: { from: number; to: number; t: number } | null;
}

export type ArcadePhase = "kickoff" | "play" | "goal" | "halftime" | "ended";

export interface ArcadeGoal {
  minute: number;
  side: Side;
  scorerId: string;
  assistId: string | null;
}

/** Something that just happened, for the screen (caption, sound). `seq` grows with every event. */
export interface ArcadeEvent {
  seq: number;
  kind: "goal" | "save" | "shot" | "tackle" | "out" | "whistle" | "contest";
  side: Side;
}

/** A contest for the ball started with the "contest" button (see ARCADE.CONTEST_*). */
export interface Contest {
  side: Side;
  /** Seconds of play at which it ends. */
  until: number;
  /** The team-mates pulled into it, and the opponent nearest the ball who is pulled in too. */
  ids: number[];
  foeId: number;
}

/** One side's human control: the player he moves, and the idle-assist state. */
export interface Control {
  /** A person plays this side. */
  human: boolean;
  /** The player the person moves right now (-1 when nobody does). */
  controlled: number;
  lockT: number;
  /** Seconds the person has given no input (stick neutral, no button). */
  idleT: number;
  /** The person is idle long enough that the computer plays his player for now. */
  assisted: boolean;
}

/** Is this body being steered by a person right now (not idle, not computer-played)? */
export function isDriven(g: { ctl: Record<Side, Control> }, b: { side: Side; index: number }): boolean {
  const c = g.ctl[b.side];
  return c.human && c.controlled === b.index && !c.assisted;
}

export interface ArcadeGame {
  rng: RNG;
  bodies: Body[];
  ball: Ball;
  /** Seconds of play so far. */
  t: number;
  phase: ArcadePhase;
  phaseT: number;
  half: 1 | 2;
  kickingSide: Side;
  score: Record<Side, number>;
  /** Per side: who is steering which player (a person, or nobody when the computer plays the side). */
  ctl: Record<Side, Control>;
  goals: ArcadeGoal[];
  shots: Record<Side, number>;
  onTarget: Record<Side, number>;
  possession: Record<Side, number>;
  /** Tactic line shift of the user's team (towards the opponent's goal). */
  lineShiftA: number;
  event: ArcadeEvent | null;
  /** Seconds before the computer lets the carrier act after a restart. */
  restartHold: number;
  /** Nobody is controlled by a person: both teams are played by the computer (tests, balance checks, a side with no human). */
  autopilot: boolean;
  /** The running contest, if any, and the seconds until the button works again. */
  contest: Contest | null;
  contestCd: number;
}

export const other = (s: Side): Side => (s === "A" ? "B" : "A");
export const dirOf = (s: Side): 1 | -1 => (s === "A" ? 1 : -1);
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
export const goalXOf = (attacking: Side) => (attacking === "A" ? PITCH_W : 0);
export const GOAL_MID = (GOAL_Y_MIN + GOAL_Y_MAX) / 2;

export function emit(g: ArcadeGame, kind: ArcadeEvent["kind"], side: Side): void {
  g.event = { seq: (g.event?.seq ?? 0) + 1, kind, side };
}

export function minuteOf(g: ArcadeGame): number {
  return Math.min(90, Math.max(1, Math.ceil((g.t / ARCADE.MATCH_SECONDS) * 90)));
}

export function giveBall(g: ArcadeGame, idx: number): void {
  const b = g.bodies[idx];
  g.ball.owner = idx;
  g.ball.flight = null;
  g.ball.lastTouch = idx;
  g.ball.vx = 0;
  g.ball.vy = 0;
  g.ball.x = b.x + b.fx * ARCADE.CARRY_DISTANCE;
  g.ball.y = b.y + b.fy * ARCADE.CARRY_DISTANCE;
  b.hold = 0;
  b.think = ARCADE.AI_THINK_S * 0.6;
}

/** Sends the ball away from `idx` at the given velocity. */
function release(g: ArcadeGame, idx: number, vx: number, vy: number, flight: Flight | null): void {
  const body = g.bodies[idx];
  g.ball.owner = null;
  g.ball.flight = flight;
  g.ball.lastTouch = idx;
  g.ball.vx = vx;
  g.ball.vy = vy;
  // start just in front of the kicker so he does not immediately pick the ball up again
  g.ball.x = body.x + (vx === 0 && vy === 0 ? 0 : (vx / Math.hypot(vx, vy)) * 1.6);
  g.ball.y = body.y + (vx === 0 && vy === 0 ? 0 : (vy / Math.hypot(vx, vy)) * 1.6);
  body.stun = Math.max(body.stun, 0.25);
}

/** How many opponents stand in the lane of a pass from `from` to (x, y): close to the segment and between the two ends. */
export function laneBlockers(g: ArcadeGame, from: Body, x: number, y: number): number {
  const dx = x - from.x;
  const dy = y - from.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1) return 0;
  let n = 0;
  for (const o of g.bodies) {
    if (o.side === from.side) continue;
    const u = ((o.x - from.x) * dx + (o.y - from.y) * dy) / len2;
    if (u < 0.08 || u > 0.98) continue;
    const px = from.x + dx * u;
    const py = from.y + dy * u;
    if (Math.hypot(o.x - px, o.y - py) < ARCADE.LANE_WIDTH) n += 1;
  }
  return n;
}

/** A rough "how good is this pass option" score; higher is better. */
function passScore(g: ArcadeGame, from: Body, to: Body, dirX: number, dirY: number, minCos: number, aimWeight: number): number | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d < 4 || d > 62) return null;
  const cos = (dx * dirX + dy * dirY) / d;
  if (cos < minCos) return null;
  let open = 12;
  for (const o of g.bodies) {
    if (o.side === from.side) continue;
    open = Math.min(open, dist(o.x, o.y, to.x, to.y));
  }
  return cos * aimWeight + Math.min(open, 12) * 0.08 - d * 0.012 - laneBlockers(g, from, to.x, to.y) * ARCADE.LANE_PENALTY;
}

/**
 * A pass from `idx`: to `forceTarget` if given, else to the best team-mate inside a cone around the wanted
 * direction (`dirX`/`dirY`, or the carrier's facing if both are 0). With no one there it is a long ball.
 * Returns the receiver's index (or -1 for a long ball).
 */
export function kickPass(g: ArcadeGame, idx: number, dirX: number, dirY: number, forceTarget = -1): number {
  const from = g.bodies[idx];
  let dx = dirX;
  let dy = dirY;
  // a stick held on purpose decides who gets the ball; a neutral stick leaves it to the best-placed team-mate in front
  const aimWeight = Math.hypot(dx, dy) >= 0.5 ? ARCADE.PASS_AIM_WEIGHT : ARCADE.PASS_FACING_WEIGHT;
  if (Math.hypot(dx, dy) < 0.2) {
    dx = from.fx;
    dy = from.fy;
  }
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;

  let target = forceTarget;
  // first look inside the cone the player pointed at; if nobody is there, take the best team-mate anywhere
  // (a pass button that sends the ball into empty space is never what the player wanted)
  for (const minCos of [ARCADE.PASS_CONE_COS, -1]) {
    if (target >= 0) break;
    let best = -Infinity;
    for (const m of g.bodies) {
      if (m.side !== from.side || m.index === idx || m.pos === "GK") continue;
      const s = passScore(g, from, m, dx, dy, minCos, aimWeight);
      if (s !== null && s > best) {
        best = s;
        target = m.index;
      }
    }
  }

  let aimX: number;
  let aimY: number;
  let speed: number;
  if (target >= 0) {
    const t = g.bodies[target];
    const d = dist(from.x, from.y, t.x, t.y);
    speed = clamp(18 + d * 0.9, ARCADE.PASS_SPEED_MIN, ARCADE.PASS_SPEED_MAX);
    const lead = (d / speed) * 0.7; // aim a little ahead of a moving receiver
    aimX = t.x + t.vx * lead;
    aimY = t.y + t.vy * lead;
  } else {
    aimX = from.x + dx * 30;
    aimY = from.y + dy * 30;
    speed = 30;
  }
  const ax = aimX - from.x;
  const ay = aimY - from.y;
  const angle = Math.atan2(ay, ax) + (g.rng() - 0.5) * 2 * ((100 - from.passSkill) / 100) * ARCADE.PASS_ANGLE_ERROR;
  release(g, idx, Math.cos(angle) * speed, Math.sin(angle) * speed, {
    kind: "pass",
    side: from.side,
    from: idx,
    target,
    age: 0,
    tried: [],
    crossY: 0,
    onTarget: false,
    gkErr: 0,
  });
  return target;
}

/** The point where a ball from (x, y) with velocity (vx, vy) reaches the goal line it is heading for. */
function projectToLine(x: number, y: number, vx: number, vy: number, lineX: number): number | null {
  if (vx === 0 || (lineX - x) / vx < 0) return null;
  return y + vy * ((lineX - x) / vx);
}

/**
 * A shot from `idx` at the goal it attacks. `aimDy` (-1..1) moves the aim off the goal's centre; with no
 * input (|aimDy| tiny) the shooter picks the corner away from the keeper. Accuracy falls with distance and
 * a weaker finisher.
 */
export function kickShot(g: ArcadeGame, idx: number, aimDy: number): void {
  const from = g.bodies[idx];
  const goalX = goalXOf(from.side);
  const keeper = g.bodies.find((b) => b.side === other(from.side) && b.pos === "GK");
  let aimY: number;
  if (Math.abs(aimDy) > 0.25) aimY = GOAL_MID + aimDy * ARCADE.AIM_RANGE;
  else aimY = GOAL_MID + (keeper && keeper.y > GOAL_MID ? -1 : 1) * 2.9;
  const d = dist(from.x, from.y, goalX, aimY);
  const sigma = ((100 - from.shotSkill) / 100) * ARCADE.SHOT_SPREAD_SKILL + d * ARCADE.SHOT_SPREAD_DIST;
  const angle = Math.atan2(aimY - from.y, goalX - from.x) + (g.rng() - 0.5) * 2 * sigma * 1.4;
  const speed = ARCADE.SHOT_SPEED * (0.92 + (from.shotSkill / 100) * 0.16);
  const vx = Math.cos(angle) * speed;
  const vy = Math.sin(angle) * speed;
  const crossY = projectToLine(from.x, from.y, vx, vy, goalX);
  const onTarget = crossY !== null && crossY >= GOAL_Y_MIN && crossY <= GOAL_Y_MAX;
  g.shots[from.side] += 1;
  if (onTarget) g.onTarget[from.side] += 1;
  release(g, idx, vx, vy, {
    kind: "shot",
    side: from.side,
    from: idx,
    target: -1,
    age: 0,
    tried: [],
    crossY: crossY ?? GOAL_MID,
    onTarget,
    gkErr: g.rng() * 2 - 1,
  });
  emit(g, "shot", from.side);
}

export const PITCH = { W: PITCH_W, H: PITCH_H };
