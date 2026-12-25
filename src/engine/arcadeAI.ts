import { ARCADE } from "./config";
import {
  GOAL_MID,
  clamp,
  dirOf,
  dist,
  goalXOf,
  kickPass,
  isDriven,
  kickShot,
  laneBlockers,
  type ArcadeGame,
  type Body,
} from "./arcadeCore";
import { GOAL_Y_MAX, GOAL_Y_MIN } from "./pitchLayout";

/**
 * The computer's players (every player of the opponent, and the user's team-mates he is not moving):
 * where to stand without the ball, who presses, and what the carrier does. Reads and writes the game
 * only through its own rng, so a match is reproducible from its seed and the user's inputs.
 */

/** How far each position joins an attack (and drops back in defence), 0..1. */
const ROLE_PUSH: Record<string, number> = { GK: 0, CB: 0.2, RB: 0.6, LB: 0.6, CDM: 0.5, CM: 0.8, CAM: 1, RW: 1, LW: 1, ST: 1 };

function homeAbs(b: Body, g: ArcadeGame): { x: number; y: number } {
  const shift = b.side === "A" ? g.lineShiftA : 0;
  return { x: b.homeX + dirOf(b.side) * shift, y: b.homeY };
}

/** The two outfield players of each side closest to the ball. */
function chasersOf(g: ArcadeGame): Record<"A" | "B", number[]> {
  const out: Record<"A" | "B", number[]> = { A: [], B: [] };
  for (const side of ["A", "B"] as const) {
    out[side] = g.bodies
      .filter((b) => b.side === side && b.pos !== "GK")
      .sort((p, q) => dist(p.x, p.y, g.ball.x, g.ball.y) - dist(q.x, q.y, g.ball.x, g.ball.y))
      .slice(0, 2)
      .map((b) => b.index);
  }
  return out;
}

function opponentsNear(g: ArcadeGame, b: Body, radius: number): Body[] {
  return g.bodies.filter((o) => o.side !== b.side && dist(o.x, o.y, b.x, b.y) < radius);
}

function goalkeeper(g: ArcadeGame, b: Body): void {
  const dir = dirOf(b.side);
  const lineX = b.side === "A" ? 3.5 : 96.5;
  const flight = g.ball.flight;
  // a shot at my goal: dive towards where it will cross, after a short reaction delay
  if (flight && flight.kind === "shot" && flight.side !== b.side && flight.onTarget && flight.age > ARCADE.GK_REACTION_S) {
    b.tx = lineX;
    // he cannot read the shot perfectly: a weaker keeper dives further off the real crossing point
    const err = ARCADE.GK_READ_ERROR * clamp((105 - b.gkSkill) / 30, 0.4, 1.6);
    b.ty = clamp(flight.crossY + flight.gkErr * err, GOAL_Y_MIN - 1, GOAL_Y_MAX + 1);
    return;
  }
  const ballDist = Math.abs(g.ball.x - lineX);
  const follow = ballDist < 24 ? 0.6 : 0.32;
  b.tx = lineX + dir * (ballDist < 16 && g.ball.owner !== null && g.bodies[g.ball.owner].side !== b.side ? 2.5 : 0);
  b.ty = clamp(GOAL_MID + (g.ball.y - GOAL_MID) * follow, GOAL_Y_MIN - 1.5, GOAL_Y_MAX + 1.5);
}

/** Where a pass in flight can still be met: the point of its line the player can reach first, and how far off the line he stands. */
function lanePoint(g: ArcadeGame, b: Body): { x: number; y: number; off: number; ahead: number } | null {
  const { ball } = g;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed < 4) return null;
  const ux = ball.vx / speed;
  const uy = ball.vy / speed;
  const rx = b.x - ball.x;
  const ry = b.y - ball.y;
  const ahead = clamp(rx * ux + ry * uy, 0, 45);
  const x = ball.x + ux * ahead;
  const y = ball.y + uy * ahead;
  return { x, y, off: Math.hypot(b.x - x, b.y - y), ahead };
}

/** The (at most two) defending players who can still reach the line of an opponent's pass before the ball gets there. */
function laneCutters(g: ArcadeGame): number[] {
  const flight = g.ball.flight;
  if (!flight || flight.kind !== "pass") return [];
  const speed = Math.hypot(g.ball.vx, g.ball.vy);
  const found: { index: number; off: number }[] = [];
  for (const b of g.bodies) {
    if (b.side === flight.side || b.pos === "GK" || (b.index === g.ctl[b.side].controlled && g.ctl[b.side].human)) continue;
    const p = lanePoint(g, b);
    if (!p || p.ahead < 3 || p.off > 14) continue;
    if (p.off / b.speed <= p.ahead / Math.max(speed * 0.8, 10) + 0.35) found.push({ index: b.index, off: p.off });
  }
  return found.sort((p, q) => p.off - q.off).slice(0, 2).map((f) => f.index);
}

function offBall(g: ArcadeGame, b: Body, chasers: Record<"A" | "B", number[]>, cutters: number[]): void {
  const flight = g.ball.flight;
  // the player a pass is meant for runs to meet it instead of waiting where he stands
  if (flight && flight.kind === "pass" && flight.target === b.index) {
    const p = lanePoint(g, b);
    b.tx = p ? p.x : g.ball.x;
    b.ty = p ? p.y : g.ball.y;
    return;
  }
  // a pressing player of the "contest" button, or the opponent drawn into it, goes straight for the ball
  const c = g.contest;
  if (c && (c.ids.includes(b.index) || c.foeId === b.index)) {
    b.tx = g.ball.x + g.ball.vx * 0.18;
    b.ty = g.ball.y + g.ball.vy * 0.18;
    return;
  }
  // a defender who can still reach the line of an opponent's pass steps into it
  if (cutters.includes(b.index)) {
    const p = lanePoint(g, b);
    if (p) {
      b.tx = p.x;
      b.ty = p.y;
      return;
    }
  }
  const owner = g.ball.owner;
  const ownerSide = owner !== null ? g.bodies[owner].side : null;
  const dir = dirOf(b.side);
  const home = homeAbs(b, g);
  const push = ROLE_PUSH[b.pos] ?? 0.5;

  if (ownerSide !== b.side) {
    const rank = chasers[b.side].indexOf(b.index);
    const d = dist(b.x, b.y, g.ball.x, g.ball.y);
    // the closest player goes for the ball; the second joins in when the other team has it close to him
    if (rank === 0 || (rank === 1 && ownerSide !== null && d < ARCADE.SECOND_CHASER_RANGE)) {
      const lead = 0.18;
      b.tx = g.ball.x + g.ball.vx * lead;
      b.ty = g.ball.y + g.ball.vy * lead;
      return;
    }
  }
  const follow = (g.ball.x - 50) * ARCADE.SHAPE_FOLLOW_X;
  const mode = ownerSide === b.side ? 1 : ownerSide === null ? 0 : -0.7;
  b.tx = clamp(home.x + follow + dir * ARCADE.SHAPE_PUSH * push * mode, 4, 96);
  b.ty = clamp(home.y + (g.ball.y - 32) * ARCADE.SHAPE_FOLLOW_Y, 3, 61);
}

/** The carrier decides what to do every `AI_THINK_S` seconds: shoot, pass, or run at goal. */
function carrier(g: ArcadeGame, b: Body, dt: number): void {
  const side = b.side;
  const dir = dirOf(side);
  const goalX = goalXOf(side);
  b.hold += dt;

  if (b.pos === "GK") {
    // a keeper who has the ball waits a moment, then rolls it out to the nearest team-mate ahead of him
    b.tx = b.x;
    b.ty = b.y;
    if (b.hold > 0.9) {
      const mate = g.bodies
        .filter((m) => m.side === side && m.pos !== "GK")
        .sort((p, q) => dist(p.x, p.y, b.x, b.y) - dist(q.x, q.y, b.x, b.y))[1];
      kickPass(g, b.index, dir, 0, mate ? mate.index : -1);
    }
    return;
  }
  if (g.restartHold > 0) {
    b.tx = b.x;
    b.ty = b.y;
    return;
  }

  const dGoal = dist(b.x, b.y, goalX, GOAL_MID);
  const near = opponentsNear(g, b, 5);
  const pressure = near.length > 0;

  // head for goal, steering round the closest opponent
  let mx = goalX - b.x;
  let my = GOAL_MID - b.y;
  const len = Math.hypot(mx, my) || 1;
  mx /= len;
  my /= len;
  for (const o of near) {
    const ox = b.x - o.x;
    const oy = b.y - o.y;
    const od = Math.hypot(ox, oy) || 1;
    mx += (ox / od) * (1.4 / Math.max(od, 1));
    my += (oy / od) * (1.4 / Math.max(od, 1));
  }
  b.tx = b.x + mx * 10;
  b.ty = clamp(b.y + my * 10, 2, 62);

  if (b.think > 0) return;
  b.think = ARCADE.AI_THINK_S * (0.7 + g.rng() * 0.8);

  // shoot when close enough, more eagerly the closer and the better the finisher
  if (dGoal < ARCADE.AI_SHOOT_RANGE) {
    const eager = (1 - dGoal / ARCADE.AI_SHOOT_RANGE) * 0.8 + ARCADE.AI_SHOOT_BASE + (b.shotSkill - 70) / 250;
    if (g.rng() < eager) {
      kickShot(g, b.index, (g.rng() - 0.5) * 1.6);
      return;
    }
  }
  // pass when pressed or when a team-mate is clearly better placed
  const wantPass = pressure ? g.rng() < 0.7 : g.rng() < 0.22;
  if (wantPass) {
    let best = -Infinity;
    let pick = -1;
    for (const m of g.bodies) {
      if (m.side !== side || m.index === b.index || m.pos === "GK") continue;
      const d = dist(b.x, b.y, m.x, m.y);
      if (d < 6 || d > 48) continue;
      let open = 14;
      for (const o of g.bodies) if (o.side !== side) open = Math.min(open, dist(o.x, o.y, m.x, m.y));
      const gain = (m.x - b.x) * dir;
      const score = gain * 0.09 + Math.min(open, 14) * 0.18 - d * 0.015 - (pressure ? 0 : 0.4) - laneBlockers(g, b, m.x, m.y) * ARCADE.LANE_PENALTY;
      if (score > best) {
        best = score;
        pick = m.index;
      }
    }
    if (pick >= 0 && best > 0.3) {
      const t = g.bodies[pick];
      kickPass(g, b.index, t.x - b.x, t.y - b.y, pick);
    }
  }
}

/** Sets every computer-controlled player's target (and lets carriers and keepers act). */
export function aiThink(g: ArcadeGame, dt: number): void {
  const chasers = chasersOf(g);
  const cutters = laneCutters(g);
  for (const b of g.bodies) {
    if (isDriven(g, b)) continue;
    b.think -= dt;
    if (b.pos === "GK" && g.ball.owner !== b.index) goalkeeper(g, b);
    else if (g.ball.owner === b.index) carrier(g, b, dt);
    else offBall(g, b, chasers, cutters);
  }
}

