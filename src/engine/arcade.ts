import { aiThink } from "./arcadeAI";
import {
  GOAL_MID,
  NO_INPUT,
  clamp,
  dirOf,
  dist,
  emit,
  giveBall,
  kickPass,
  kickShot,
  minuteOf,
  other,
  type ArcadeGame,
  type ArcadeGoal,
  isDriven,
  type ArcadeInput,
  type Body,
} from "./arcadeCore";
import { ARCADE, type Tactic } from "./config";
import type { PlayedMatch } from "./duel";
import type { Side } from "./match";
import { GOAL_Y_MAX, GOAL_Y_MIN, PITCH_H, PITCH_W, layoutXI, mirror } from "./pitchLayout";
import { createRng } from "./rng";
import type { XIEntry } from "./strength";

export { NO_INPUT } from "./arcadeCore";
export type { ArcadeGame, ArcadeInput, ArcadeGoal, ArcadePhase } from "./arcadeCore";

/**
 * A football match you play by hand (the 2D pitch of the playable tournaments): you move the player nearest
 * the ball, pass and shoot; the other twenty-one are computer-controlled. Pure and deterministic: the same
 * seed and the same sequence of inputs always give the same match. `stepArcade` advances it by one fixed
 * step (`ARCADE.STEP`); the screen calls it as many times as real time requires.
 */

export interface ArcadeSetup {
  seed: string;
  /** The user's team (attacks right) and the opponent (attacks left). */
  xiA: XIEntry[];
  xiB: XIEntry[];
  tacticA?: Tactic;
  /** Both teams played by the computer. */
  autopilot?: boolean;
  /** A second person plays side B (online 1v1); otherwise only side A has a person (unless `autopilot`). */
  humanB?: boolean;
}

function makeBody(entry: XIEntry, side: Side, home: { x: number; y: number }, index: number): Body {
  const p = entry.player;
  const speed = clamp(ARCADE.SPEED_BASE + (p.rating - 60) * ARCADE.SPEED_PER_RATING, ARCADE.SPEED_MIN, ARCADE.SPEED_MAX);
  const keeper = entry.slot.position === "GK";
  return {
    id: p.id,
    side,
    pos: entry.slot.position,
    index,
    x: home.x,
    y: home.y,
    vx: 0,
    vy: 0,
    fx: dirOf(side),
    fy: 0,
    homeX: home.x,
    homeY: home.y,
    speed: keeper ? speed * ARCADE.GK_SPEED_FACTOR : speed,
    passSkill: p.rating,
    shotSkill: p.attack,
    tackleSkill: p.defense,
    gkSkill: p.gk ?? p.defense,
    tx: home.x,
    ty: home.y,
    tackleCd: 0,
    stun: 0,
    think: 0.2 + (index % 7) * 0.05,
    hold: 0,
  };
}

export function createArcade(setup: ArcadeSetup): ArcadeGame {
  const layoutA = layoutXI(setup.xiA);
  const layoutB = layoutXI(setup.xiB);
  const bodies: Body[] = [
    ...setup.xiA.map((e, i) => makeBody(e, "A", layoutA[e.player.id], i)),
    ...setup.xiB.map((e, i) => makeBody(e, "B", mirror(layoutB[e.player.id]), setup.xiA.length + i)),
  ];
  const g: ArcadeGame = {
    rng: createRng(`${setup.seed}#arcade`),
    bodies,
    ball: { x: PITCH_W / 2, y: PITCH_H / 2, vx: 0, vy: 0, owner: null, flight: null, lastTouch: 0, assist: null },
    t: 0,
    phase: "kickoff",
    phaseT: ARCADE.KICKOFF_S,
    half: 1,
    kickingSide: "A",
    score: { A: 0, B: 0 },
    goals: [],
    shots: { A: 0, B: 0 },
    onTarget: { A: 0, B: 0 },
    possession: { A: 0, B: 0 },
    ctl: {
      A: { human: !setup.autopilot, controlled: -1, lockT: 0, idleT: 0, assisted: false },
      B: { human: Boolean(setup.humanB) && !setup.autopilot, controlled: -1, lockT: 0, idleT: 0, assisted: false },
    },
    lineShiftA: ARCADE.TACTIC_LINE[setup.tacticA ?? "balanced"],
    event: null,
    restartHold: 0,
    autopilot: setup.autopilot ?? false,
    contest: null,
    contestCd: 0,
  };
  g.ctl.A.controlled = nearestOutfield(g, "A", PITCH_W / 2, PITCH_H / 2);
  g.ctl.B.controlled = g.ctl.B.human ? nearestOutfield(g, "B", PITCH_W / 2, PITCH_H / 2) : -1;
  setKickoff(g);
  return g;
}

function nearestOutfield(g: ArcadeGame, side: Side, x: number, y: number): number {
  let best = -1;
  let bestD = Infinity;
  for (const b of g.bodies) {
    if (b.side !== side || b.pos === "GK") continue;
    const d = dist(b.x, b.y, x, y);
    if (d < bestD) {
      bestD = d;
      best = b.index;
    }
  }
  return best;
}

/** Everyone to their own half, the ball to the kicking side's most advanced outfield player. */
function setKickoff(g: ArcadeGame): void {
  for (const b of g.bodies) {
    const shift = b.side === "A" ? g.lineShiftA : 0;
    // formation spots lie across the whole pitch; for a kick-off every player starts in his own half
    const homeRel = b.side === "A" ? b.homeX : PITCH_W - b.homeX;
    const rel = Math.min(homeRel * 0.66 + shift * 0.3, 46);
    b.x = b.side === "A" ? rel : PITCH_W - rel;
    b.y = b.homeY;
    b.vx = 0;
    b.vy = 0;
    b.fx = dirOf(b.side);
    b.fy = 0;
    b.tx = b.x;
    b.ty = b.y;
    b.stun = 0;
    b.tackleCd = 0;
    b.hold = 0;
  }
  const side = g.kickingSide;
  const front = g.bodies
    .filter((b) => b.side === side && b.pos !== "GK")
    .sort((p, q) => dirOf(side) * (q.homeX - p.homeX))[0];
  front.x = PITCH_W / 2 - dirOf(side) * 0.8;
  front.y = PITCH_H / 2;
  g.ball.x = PITCH_W / 2;
  g.ball.y = PITCH_H / 2;
  giveBall(g, front.index);
  g.restartHold = 0.5;
  if (g.ctl[side].human) g.ctl[side].controlled = front.index;
}

function hasBall(g: ArcadeGame, side: Side): boolean {
  return g.ball.owner !== null && g.bodies[g.ball.owner].side === side && g.bodies[g.ball.owner].pos !== "GK";
}

function selectControlled(g: ArcadeGame, side: Side, input: ArcadeInput, dt: number): void {
  const { ball } = g;
  const c = g.ctl[side];
  if (!c.human) {
    c.controlled = -1;
    return;
  }
  if (hasBall(g, side)) {
    c.controlled = ball.owner as number;
    c.lockT = 0;
    return;
  }
  if (ball.flight && ball.flight.kind === "pass" && ball.flight.side === side && ball.flight.target >= 0 && g.bodies[ball.flight.target].pos !== "GK") {
    c.controlled = ball.flight.target;
    return;
  }
  const rank = g.bodies
    .filter((b) => b.side === side && b.pos !== "GK")
    .sort((p, q) => dist(p.x, p.y, ball.x, ball.y) - dist(q.x, q.y, ball.x, ball.y));
  c.lockT -= dt;
  const switchWanted = input.switchPlayer || input.pass || input.shoot;
  if (switchWanted) {
    c.controlled = rank[0].index === c.controlled ? rank[1].index : rank[0].index;
    c.lockT = 1.2;
  } else if (c.lockT <= 0) {
    const cur = g.bodies[c.controlled];
    if (rank[0].index !== c.controlled && dist(rank[0].x, rank[0].y, ball.x, ball.y) + 2.5 < dist(cur.x, cur.y, ball.x, ball.y)) {
      c.controlled = rank[0].index;
    }
  }
}

/**
 * The "contest" button: the nearest outfield team-mates (the one you move included) and the opponent nearest the
 * ball all run at it for a few seconds, and tackle harder (see ARCADE.CONTEST_*). Does nothing while your own team
 * has the ball or while the button is still recharging.
 */
export function startContest(g: ArcadeGame, side: Side): boolean {
  if (g.contest || g.contestCd > 0) return false;
  const owner = g.ball.owner !== null ? g.bodies[g.ball.owner] : null;
  if (owner && owner.side === side) return false;
  const byBall = (s: Side) =>
    g.bodies
      .filter((b) => b.side === s && b.pos !== "GK")
      .sort((p, q) => dist(p.x, p.y, g.ball.x, g.ball.y) - dist(q.x, q.y, g.ball.x, g.ball.y));
  const mine = byBall(side).slice(0, ARCADE.CONTEST_PLAYERS);
  const mover = g.ctl[side];
  if (mover.human && mover.controlled >= 0 && !mine.some((b) => b.index === mover.controlled)) mine[mine.length - 1] = g.bodies[mover.controlled];
  const foe = byBall(other(side))[0];
  g.contest = { side, until: g.t + ARCADE.CONTEST_S, ids: mine.map((b) => b.index), foeId: foe ? foe.index : -1 };
  g.contestCd = ARCADE.CONTEST_COOLDOWN_S;
  emit(g, "contest", side);
  return true;
}

/** Ends a contest when its time is up or the contesting team has the ball. */
function updateContest(g: ArcadeGame, dt: number): void {
  g.contestCd = Math.max(0, g.contestCd - dt);
  const c = g.contest;
  if (!c) return;
  const owner = g.ball.owner !== null ? g.bodies[g.ball.owner] : null;
  if (g.t >= c.until || (owner && owner.side === c.side)) g.contest = null;
}

function humanActions(g: ArcadeGame, side: Side, input: ArcadeInput): void {
  const c = g.ctl[side];
  if (!c.human) return;
  if (input.contest) startContest(g, side);
  if (!hasBall(g, side) || g.ball.owner !== c.controlled) return;
  if (input.shoot) kickShot(g, c.controlled, input.dy);
  else if (input.pass) kickPass(g, c.controlled, input.dx, input.dy);
}

function moveBodies(g: ArcadeGame, inputs: Record<Side, ArcadeInput>, dt: number): void {
  for (const b of g.bodies) {
    b.tackleCd = Math.max(0, b.tackleCd - dt);
    b.stun = Math.max(0, b.stun - dt);
    let dvx = 0;
    let dvy = 0;
    const carrying = g.ball.owner === b.index;
    const topSpeed = b.speed * (carrying ? ARCADE.CARRY_FACTOR : 1) * (b.stun > 0 ? 0.5 : 1);
    if (isDriven(g, b)) {
      const input = inputs[b.side];
      const mag = Math.hypot(input.dx, input.dy);
      if (mag > 0.12) {
        const k = Math.min(1, mag);
        dvx = (input.dx / mag) * topSpeed * k;
        dvy = (input.dy / mag) * topSpeed * k;
      }
    } else {
      const dx = b.tx - b.x;
      const dy = b.ty - b.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.5) {
        let speed = topSpeed * Math.min(1, d / 3.5);
        // a keeper diving at a shot is quicker than a keeper walking
        if (b.pos === "GK" && g.ball.flight?.kind === "shot") speed = ARCADE.GK_DIVE_SPEED * Math.min(1, d / 1.2);
        dvx = (dx / d) * speed;
        dvy = (dy / d) * speed;
      }
    }
    const ax = dvx - b.vx;
    const ay = dvy - b.vy;
    const am = Math.hypot(ax, ay);
    const maxA = ARCADE.ACCEL * dt;
    if (am > maxA) {
      b.vx += (ax / am) * maxA;
      b.vy += (ay / am) * maxA;
    } else {
      b.vx = dvx;
      b.vy = dvy;
    }
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 1) {
      b.fx = b.vx / sp;
      b.fy = b.vy / sp;
    }
    b.x = clamp(b.x + b.vx * dt, 0.6, PITCH_W - 0.6);
    b.y = clamp(b.y + b.vy * dt, 0.6, PITCH_H - 0.6);
    if (b.pos === "GK") b.x = b.side === "A" ? clamp(b.x, 0.6, 15) : clamp(b.x, PITCH_W - 15, PITCH_W - 0.6);
  }
  // keep players from stacking on one spot
  const n = g.bodies.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const p = g.bodies[i];
      const q = g.bodies[j];
      const d = dist(p.x, p.y, q.x, q.y);
      if (d < ARCADE.PERSONAL_SPACE && d > 0.001) {
        const push = (ARCADE.PERSONAL_SPACE - d) * 0.5;
        const ux = (p.x - q.x) / d;
        const uy = (p.y - q.y) / d;
        p.x += ux * push;
        p.y += uy * push;
        q.x -= ux * push;
        q.y -= uy * push;
      }
    }
  }
}

function startRestart(g: ArcadeGame, idx: number, x: number, y: number): void {
  const b = g.bodies[idx];
  b.x = x;
  b.y = y;
  b.vx = 0;
  b.vy = 0;
  giveBall(g, idx);
  g.restartHold = 0.7;
  emit(g, "out", b.side);
}

function ballOut(g: ArcadeGame): void {
  const { ball } = g;
  const last = g.bodies[ball.lastTouch];
  const lastSide = last.side;
  if (ball.y < 0 || ball.y > PITCH_H) {
    // throw-in for the side that did not touch it last
    const side = other(lastSide);
    const x = clamp(ball.x, 3, PITCH_W - 3);
    const y = ball.y < 0 ? 0.8 : PITCH_H - 0.8;
    startRestart(g, nearestOutfield(g, side, x, y), x, y);
    return;
  }
  // over a goal line, not a goal
  const defending: Side = ball.x < 0 ? "A" : "B";
  if (lastSide === defending) {
    // corner for the attackers
    const side = other(defending);
    const cx = defending === "A" ? 0.8 : PITCH_W - 0.8;
    const cy = ball.y < PITCH_H / 2 ? 0.8 : PITCH_H - 0.8;
    startRestart(g, nearestOutfield(g, side, cx, cy), cx, cy);
  } else {
    const keeper = g.bodies.find((b) => b.side === defending && b.pos === "GK")!;
    startRestart(g, keeper.index, defending === "A" ? 3 : PITCH_W - 3, GOAL_MID);
  }
}

function scoreGoal(g: ArcadeGame, side: Side, shooterIdx: number): void {
  const shooter = g.bodies[shooterIdx];
  const a = g.ball.assist;
  const assist = a && a.to === shooterIdx && g.t - a.t < 7 && g.bodies[a.from].side === side ? g.bodies[a.from].id : null;
  const goal: ArcadeGoal = { minute: minuteOf(g), side, scorerId: shooter.id, assistId: assist };
  g.goals.push(goal);
  g.score[side] += 1;
  g.phase = "goal";
  g.phaseT = ARCADE.GOAL_S;
  g.kickingSide = other(side);
  g.ball.owner = null;
  g.ball.flight = null;
  g.ball.vx = 0;
  g.ball.vy = 0;
  emit(g, "goal", side);
}

function moveBall(g: ArcadeGame, dt: number): void {
  const { ball } = g;
  if (ball.owner !== null) {
    const o = g.bodies[ball.owner];
    ball.x = o.x + o.fx * ARCADE.CARRY_DISTANCE;
    ball.y = o.y + o.fy * ARCADE.CARRY_DISTANCE;
    ball.vx = 0;
    ball.vy = 0;
    return;
  }
  const prevX = ball.x;
  const prevY = ball.y;
  if (ball.flight) ball.flight.age += dt;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  const drag = Math.exp(-ARCADE.BALL_DRAG * dt);
  ball.vx *= drag;
  ball.vy *= drag;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (ball.flight && speed < 6) ball.flight = null;

  // crossing a goal line
  const crossedLeft = prevX >= 0 && ball.x < 0;
  const crossedRight = prevX <= PITCH_W && ball.x > PITCH_W;
  if (crossedLeft || crossedRight) {
    const t = (crossedLeft ? 0 - prevX : PITCH_W - prevX) / (ball.x - prevX);
    const yAt = prevY + (ball.y - prevY) * t;
    const defending: Side = crossedLeft ? "A" : "B";
    const flight = ball.flight;
    if (yAt >= GOAL_Y_MIN && yAt <= GOAL_Y_MAX && flight && flight.kind === "shot" && flight.side !== defending) {
      const keeper = g.bodies.find((b) => b.side === defending && b.pos === "GK")!;
      const corner = clamp((Math.abs(yAt - GOAL_MID) - 2) / 2, 0, 1);
      const reach =
        (ARCADE.GK_REACH_BASE + keeper.gkSkill * ARCADE.GK_REACH_PER_RATING) * (0.7 + g.rng() * 0.45) * (1 - ARCADE.GK_CORNER_PENALTY * corner);
      if (Math.abs(keeper.y - yAt) <= reach) {
        // saved: held about two times in three, otherwise pushed back into play
        emit(g, "save", defending);
        if (g.rng() < 0.62) {
          ball.x = keeper.x;
          ball.y = keeper.y;
          giveBall(g, keeper.index);
          g.restartHold = 0.5;
        } else {
          ball.x = defending === "A" ? 2 : PITCH_W - 2;
          ball.y = yAt;
          ball.vx = dirOf(defending) * (9 + g.rng() * 8);
          ball.vy = (g.rng() - 0.5) * 14;
          ball.flight = null;
          ball.lastTouch = keeper.index;
        }
        return;
      }
      scoreGoal(g, flight.side, flight.from);
      return;
    }
    ballOut(g);
    return;
  }
  if (ball.y < 0 || ball.y > PITCH_H) ballOut(g);
}

function claimBall(g: ArcadeGame, idx: number, fromFlight: Body | null): void {
  const prev = g.ball.flight;
  if (prev && prev.kind === "pass" && g.bodies[prev.from].side === g.bodies[idx].side && prev.from !== idx) {
    g.ball.assist = { from: prev.from, to: idx, t: g.t };
  }
  giveBall(g, idx);
  void fromFlight;
}

function contacts(g: ArcadeGame): void {
  const { ball } = g;

  // tackles: a defender next to the carrier tries to take the ball, at most once per cooldown
  if (ball.owner !== null) {
    const owner = g.bodies[ball.owner];
    const c = g.contest && g.contest.side !== owner.side ? g.contest : null;
    const gang = c ? c.ids.filter((i) => dist(g.bodies[i].x, g.bodies[i].y, owner.x, owner.y) <= ARCADE.CONTEST_TACKLE_RADIUS).length : 0;
    for (const d of g.bodies) {
      if (d.side === owner.side || d.stun > 0 || d.tackleCd > 0 || d.pos === "GK") continue;
      const pressing = c !== null && c.ids.includes(d.index);
      if (dist(d.x, d.y, owner.x, owner.y) > (pressing ? ARCADE.CONTEST_TACKLE_RADIUS : ARCADE.TACKLE_RADIUS)) continue;
      d.tackleCd = pressing ? ARCADE.CONTEST_TACKLE_COOLDOWN : ARCADE.TACKLE_COOLDOWN;
      const bonus = pressing ? ARCADE.CONTEST_GANG_BONUS * Math.max(0, gang - 1) : 0;
      const p = clamp(0.34 + (d.tackleSkill - owner.passSkill) / 250 + (pressing ? 0.05 : 0) + bonus, 0.12, pressing ? 0.72 : 0.6);
      if (g.rng() < p) {
        emit(g, "tackle", d.side);
        owner.stun = ARCADE.STUN_S;
        if (g.rng() < 0.6) {
          claimBall(g, d.index, null);
        } else {
          ball.owner = null;
          ball.flight = null;
          ball.lastTouch = d.index;
          ball.vx = d.fx * 7 + (g.rng() - 0.5) * 6;
          ball.vy = d.fy * 7 + (g.rng() - 0.5) * 6;
        }
        return;
      }
    }
    return;
  }

  const flight = ball.flight;
  // a shot can be blocked by a defender standing in its way
  if (flight && flight.kind === "shot") {
    for (const d of g.bodies) {
      if (d.side === flight.side || d.pos === "GK" || flight.tried.includes(d.index)) continue;
      if (dist(d.x, d.y, ball.x, ball.y) > 1.3) continue;
      flight.tried.push(d.index);
      if (g.rng() < ARCADE.BLOCK_CHANCE * (d.tackleSkill / 75)) {
        ball.vx *= -0.35 + (g.rng() - 0.5) * 0.6;
        ball.vy = ball.vy * 0.4 + (g.rng() - 0.5) * 16;
        ball.flight = null;
        ball.lastTouch = d.index;
        return;
      }
    }
    return;
  }

  // passes and loose balls: the player the ball reaches first (relative to how far each can reach) takes it
  const contest = g.contest;
  let best = -1;
  let bestScore = 0;
  for (const b of g.bodies) {
    const isPass = flight !== null && flight.kind === "pass";
    const receiver = isPass && b.index === flight.target;
    if (b.stun > 0 && !receiver) continue;
    const pressing = contest !== null && (contest.ids.includes(b.index) || contest.foeId === b.index);
    const intercepting = isPass && b.side !== flight.side && !receiver;
    const reach =
      (receiver ? ARCADE.RECEIVE_RADIUS : intercepting ? ARCADE.INTERCEPT_RADIUS : ARCADE.CONTROL_RADIUS) +
      (pressing && !receiver ? ARCADE.CONTEST_REACH_BONUS : 0);
    const d = dist(b.x, b.y, ball.x, ball.y);
    if (d >= reach || d - reach >= bestScore) continue;
    if (intercepting) {
      // an opponent standing in the lane gets one chance to cut the pass out
      if (flight.tried.includes(b.index)) continue;
      flight.tried.push(b.index);
      const passer = g.bodies[flight.from];
      const chance = clamp(
        ARCADE.INTERCEPT_BASE + (b.tackleSkill - passer.passSkill) / ARCADE.INTERCEPT_SKILL_DIV + (pressing ? 0.1 : 0),
        ARCADE.INTERCEPT_MIN,
        ARCADE.INTERCEPT_MAX,
      );
      if (g.rng() >= chance) continue;
    }
    if (isPass && flight.age < 0.12 && b.index === flight.from) continue;
    best = b.index;
    bestScore = d - reach;
  }
  if (best >= 0) claimBall(g, best, null);
}

function stepBreak(g: ArcadeGame, dt: number): void {
  g.phaseT -= dt;
  if (g.phaseT > 0) return;
  if (g.phase === "goal") {
    g.phase = "kickoff";
    g.phaseT = ARCADE.KICKOFF_S;
    setKickoff(g);
  } else if (g.phase === "halftime") {
    g.phase = "kickoff";
    g.phaseT = ARCADE.KICKOFF_S;
    g.kickingSide = "B";
    setKickoff(g);
  } else if (g.phase === "kickoff") {
    g.phase = "play";
    emit(g, "whistle", g.kickingSide);
  }
}

/**
 * Advances the match by one fixed step. `input` is side A's person, `inputB` side B's (only used when a
 * second person plays it; both are in the pitch's own coordinates, x towards side B's goal for A).
 */
export function stepArcade(g: ArcadeGame, input: ArcadeInput = NO_INPUT, inputB: ArcadeInput = NO_INPUT): void {
  if (g.phase === "ended") return;
  const dt = ARCADE.STEP;
  if (g.phase !== "play") {
    stepBreak(g, dt);
    return;
  }
  g.t += dt;
  g.restartHold = Math.max(0, g.restartHold - dt);
  if (g.half === 1 && g.t >= ARCADE.MATCH_SECONDS / 2) {
    g.half = 2;
    g.phase = "halftime";
    g.phaseT = ARCADE.HALFTIME_S;
    g.ball.owner = null;
    g.ball.flight = null;
    emit(g, "whistle", "A");
    return;
  }
  if (g.t >= ARCADE.MATCH_SECONDS) {
    g.phase = "ended";
    emit(g, "whistle", "A");
    return;
  }

  const inputs: Record<Side, ArcadeInput> = { A: input, B: inputB };
  for (const side of ["A", "B"] as Side[]) {
    const c = g.ctl[side];
    const inp = inputs[side];
    selectControlled(g, side, inp, dt);
    // no input for a moment: the computer plays his player so an idle or hesitating user is not left a man down
    const active = Math.hypot(inp.dx, inp.dy) > 0.12 || inp.pass || inp.shoot || inp.switchPlayer || Boolean(inp.contest);
    c.idleT = active ? 0 : c.idleT + dt;
    c.assisted = c.human && c.idleT > (hasBall(g, side) && g.ball.owner === c.controlled ? ARCADE.ASSIST_IDLE_BALL_S : ARCADE.ASSIST_IDLE_S);
  }
  updateContest(g, dt);
  aiThink(g, dt);
  if (g.restartHold <= 0) for (const side of ["A", "B"] as Side[]) humanActions(g, side, inputs[side]);
  moveBodies(g, inputs, dt);
  moveBall(g, dt);
  if (g.phase === "play") contacts(g);

  const owner = g.ball.owner !== null ? g.bodies[g.ball.owner].side : g.bodies[g.ball.lastTouch].side;
  g.possession[owner] += dt;
}

export interface ArcadeResult {
  goals: Record<Side, ArcadeGoal[]>;
  stats: { possessionA: number; shotsA: number; shotsB: number; onTargetA: number; onTargetB: number };
}

/** What a finished (or unfinished) match produced, in the form the report builder takes. */
export function summarizeArcade(g: ArcadeGame): ArcadeResult {
  const total = g.possession.A + g.possession.B;
  return {
    goals: { A: g.goals.filter((x) => x.side === "A"), B: g.goals.filter((x) => x.side === "B") },
    stats: {
      possessionA: total > 0 ? Math.round((100 * g.possession.A) / total) : 50,
      shotsA: g.shots.A,
      shotsB: g.shots.B,
      onTargetA: g.onTarget.A,
      onTargetB: g.onTarget.B,
    },
  };
}

/** The finished match in the form `simulateDuel` takes (`DuelOptions.played`): real goals, scorers, assists and shot counts. */
export function playedMatch(g: ArcadeGame): PlayedMatch {
  const s = summarizeArcade(g);
  return {
    goals: g.goals.map((x) => ({ side: x.side, minute: x.minute, scorerId: x.scorerId, assistId: x.assistId })),
    stats: s.stats,
  };
}

/** A simple stand-in for the user (used by the tests and the simulations): runs at the ball, then at goal, passes under pressure, shoots from range. */
export function botInput(g: ArcadeGame): ArcadeInput {
  const me = g.bodies[g.ctl.A.controlled];
  const ball = g.ball;
  if (g.ball.owner === g.ctl.A.controlled) {
    const dGoal = dist(me.x, me.y, PITCH_W, GOAL_MID);
    if (dGoal < 24) return { dx: 1, dy: 0, pass: false, shoot: true, switchPlayer: false };
    const pressed = g.bodies.some((o) => o.side === "B" && dist(o.x, o.y, me.x, me.y) < 4);
    const mx = PITCH_W - me.x;
    const my = GOAL_MID - me.y;
    const len = Math.hypot(mx, my) || 1;
    return { dx: mx / len, dy: my / len, pass: pressed && g.rng() < 0.15, shoot: false, switchPlayer: false };
  }
  const mx = ball.x - me.x;
  const my = ball.y - me.y;
  const len = Math.hypot(mx, my) || 1;
  return { dx: len > 1 ? mx / len : 0, dy: len > 1 ? my / len : 0, pass: false, shoot: false, switchPlayer: false };
}
