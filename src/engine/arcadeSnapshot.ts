import type { ArcadeGame, ArcadePhase } from "./arcadeCore";
import type { Side } from "./match";

/**
 * What a screen needs to draw an arcade match, and the compact form of it that travels between two phones in an
 * online 1v1. Pure: no React, no three.js, no network. The bodies keep the order of `ArcadeGame.bodies`
 * (side A's XI, then side B's), which both players derive from the same squads.
 */

export interface RenderBody {
  x: number;
  y: number;
  /** Facing (unit vector). */
  fx: number;
  fy: number;
  /** Speed in pitch units per second (for running animation). */
  v: number;
}

export interface RenderFrame {
  bodies: RenderBody[];
  ball: { x: number; y: number; /** Height above the ground, in pitch units. */ h: number; owner: number };
  /** Body index each side's person moves (-1 when nobody). */
  controlled: [number, number];
  contest: { side: Side; ids: number[]; foeId: number } | null;
}

export interface Snapshot {
  /** Step counter of the sender's game; grows by one per step. */
  n: number;
  /** Seconds of play. */
  t: number;
  ph: ArcadePhase;
  h: 1 | 2;
  s: [number, number];
  /** Ball: x, y, owner (-1 none), flight kind (0 none, 1 pass, 2 shot), flight age. */
  b: [number, number, number, number, number];
  /** Flat per body: x, y, fx, fy, speed. */
  p: number[];
  c: [number, number];
  ct: { side: Side; ids: number[]; foeId: number } | null;
  /** Seconds until the contest button works again. */
  cd: number;
  ev: { seq: number; kind: string; side: Side } | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The ball's height above the ground: a hump over a pass or a shot, resting on the ground otherwise. */
export function ballHeight(kind: 0 | 1 | 2, age: number): number {
  if (kind === 2) return 0.5 + 1.9 * Math.sin(Math.PI * Math.min(1, age / 0.9));
  if (kind === 1) return 0.3 + 0.55 * Math.sin(Math.PI * Math.min(1, age / 0.7));
  return 0.3;
}

export function snapshotOf(g: ArcadeGame, n: number): Snapshot {
  const flight = g.ball.flight;
  const kind = flight ? (flight.kind === "shot" ? 2 : 1) : 0;
  const p: number[] = [];
  for (const b of g.bodies) p.push(r2(b.x), r2(b.y), r2(b.fx), r2(b.fy), r2(Math.hypot(b.vx, b.vy)));
  return {
    n,
    t: r2(g.t),
    ph: g.phase,
    h: g.half,
    s: [g.score.A, g.score.B],
    b: [r2(g.ball.x), r2(g.ball.y), g.ball.owner ?? -1, kind, r2(flight ? flight.age : 0)],
    p,
    c: [g.ctl.A.controlled, g.ctl.B.controlled],
    ct: g.contest ? { side: g.contest.side, ids: g.contest.ids, foeId: g.contest.foeId } : null,
    cd: r2(g.contestCd),
    ev: g.event ? { seq: g.event.seq, kind: g.event.kind, side: g.event.side } : null,
  };
}

export function frameFromGame(g: ArcadeGame): RenderFrame {
  const flight = g.ball.flight;
  const kind = flight ? (flight.kind === "shot" ? 2 : 1) : 0;
  return {
    bodies: g.bodies.map((b) => ({ x: b.x, y: b.y, fx: b.fx, fy: b.fy, v: Math.hypot(b.vx, b.vy) })),
    ball: { x: g.ball.x, y: g.ball.y, h: ballHeight(kind, flight ? flight.age : 0), owner: g.ball.owner ?? -1 },
    controlled: [g.ctl.A.controlled, g.ctl.B.controlled],
    contest: g.contest ? { side: g.contest.side, ids: g.contest.ids, foeId: g.contest.foeId } : null,
  };
}

export function frameFromSnapshot(s: Snapshot): RenderFrame {
  const bodies: RenderBody[] = [];
  for (let i = 0; i + 4 < s.p.length; i += 5) bodies.push({ x: s.p[i], y: s.p[i + 1], fx: s.p[i + 2], fy: s.p[i + 3], v: s.p[i + 4] });
  return {
    bodies,
    ball: { x: s.b[0], y: s.b[1], h: ballHeight(s.b[3] as 0 | 1 | 2, s.b[4]), owner: s.b[2] },
    controlled: s.c,
    contest: s.ct,
  };
}

/** A frame between two others (k = 0 gives `a`, 1 gives `b`); used to draw a guest's screen smoothly between snapshots. */
export function lerpFrames(a: RenderFrame, b: RenderFrame, k: number): RenderFrame {
  const lerp = (p: number, q: number) => p + (q - p) * k;
  const near = k < 0.5 ? a : b;
  return {
    bodies: b.bodies.map((q, i) => {
      const p = a.bodies[i] ?? q;
      const fx = lerp(p.fx, q.fx);
      const fy = lerp(p.fy, q.fy);
      const len = Math.hypot(fx, fy) || 1;
      return { x: lerp(p.x, q.x), y: lerp(p.y, q.y), fx: fx / len, fy: fy / len, v: lerp(p.v, q.v) };
    }),
    ball: { x: lerp(a.ball.x, b.ball.x), y: lerp(a.ball.y, b.ball.y), h: lerp(a.ball.h, b.ball.h), owner: near.ball.owner },
    controlled: near.controlled,
    contest: near.contest,
  };
}

/** Turns a screen-relative stick for a mirrored view (side B's player sees the pitch turned around) into the pitch's own directions. */
export function toPitchInput<T extends { dx: number; dy: number }>(input: T, mirrored: boolean): T {
  return mirrored ? { ...input, dx: -input.dx, dy: -input.dy } : input;
}
