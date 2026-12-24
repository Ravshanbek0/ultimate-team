import type { Side } from "./match";
import { PITCH_H, PITCH_W, type Pt } from "./pitchLayout";
import type { SceneContext } from "./liveScenes";

/**
 * Where all 22 players stand for a given ball position: the shape of each team (compress towards the
 * ball, the team in possession pushes up and the other drops back), pressure on the ball by the
 * nearest defenders, support for the player on the ball, and a small push-apart so circles do not
 * stack. Pure geometry used by the play simulation; coordinates are those of `ctx` (pitch 100 x 64).
 */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const MIN_GAP = 2.7;
/** The ball sits this far in front of the player who has it. */
export const CARRY_GAP = 1.9;

function dirOf(side: Side, ctx: SceneContext): number {
  return side === ctx.mySide ? 1 : -1;
}

function nearestTo(ids: string[], pos: Record<string, Pt>, to: Pt, count: number): string[] {
  return [...ids].sort((a, b) => dist(pos[a], to) - dist(pos[b], to) || a.localeCompare(b)).slice(0, count);
}

export function formationPositions(
  ctx: SceneContext,
  ball: Pt,
  possession: Side,
  carrier: string | null,
  overrides: Record<string, Pt> = {},
): Record<string, Pt> {
  const ids = Object.keys(ctx.home).sort();
  const pos: Record<string, Pt> = {};
  for (const id of ids) {
    const side = ctx.teamOf[id];
    const home = ctx.home[id];
    const dir = dirOf(side, ctx);
    if (ctx.keeperOf[side] === id) {
      const ownGoalX = dir === 1 ? 0 : PITCH_W;
      const closing = Math.abs(ball.x - ownGoalX) < 28 ? dir * 1.5 : 0;
      pos[id] = { x: home.x + closing, y: clamp(PITCH_H / 2 + (ball.y - PITCH_H / 2) * 0.16, 25, 39) };
      continue;
    }
    const shift = (ball.x - PITCH_W / 2) * 0.3 + dir * (side === possession ? 6 : -3);
    pos[id] = {
      x: clamp(home.x + shift, 4, PITCH_W - 4),
      y: clamp(home.y + (ball.y - home.y) * 0.22, 4, PITCH_H - 4),
    };
  }

  const outfieldOf = (side: Side) => ids.filter((id) => ctx.teamOf[id] === side && ctx.keeperOf[side] !== id);
  const defending: Side = possession === "A" ? "B" : "A";
  const defDir = dirOf(defending, ctx);
  // the two nearest defenders close the ball down from the goal side
  nearestTo(outfieldOf(defending), pos, ball, 2).forEach((id, i) => {
    pos[id] = { x: clamp(ball.x - defDir * (2.8 + i * 1.4), 2, PITCH_W - 2), y: clamp(ball.y + (i === 0 ? 1.4 : -2.6), 2, PITCH_H - 2) };
  });
  // two team-mates offer themselves: one beside and behind, one running ahead
  const dir = dirOf(possession, ctx);
  const helpers = nearestTo(outfieldOf(possession).filter((id) => id !== carrier), pos, ball, 2);
  helpers.forEach((id, i) => {
    pos[id] = {
      x: clamp(ball.x + dir * (i === 0 ? -4.5 : 7), 2, PITCH_W - 2),
      y: clamp(ball.y + (i === 0 ? 8 : -6) * (ball.y > PITCH_H / 2 ? -1 : 1), 2, PITCH_H - 2),
    };
  });
  if (carrier && pos[carrier]) pos[carrier] = { x: clamp(ball.x - dir * CARRY_GAP, 1.5, PITCH_W - 1.5), y: ball.y };
  for (const [id, p] of Object.entries(overrides)) pos[id] = p;

  // push overlapping circles apart (the carrier and overridden players stay put)
  const fixed = new Set([...(carrier ? [carrier] : []), ...Object.keys(overrides)]);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = pos[ids[i]];
        const b = pos[ids[j]];
        const d = dist(a, b);
        if (d >= MIN_GAP) continue;
        const dx = d < 0.01 ? 0 : (a.x - b.x) / d;
        const dy = d < 0.01 ? 1 : (a.y - b.y) / d;
        const push = (MIN_GAP - d) / 2;
        if (!fixed.has(ids[i])) pos[ids[i]] = { x: clamp(a.x + dx * push, 1.5, PITCH_W - 1.5), y: clamp(a.y + dy * push, 1.5, PITCH_H - 1.5) };
        if (!fixed.has(ids[j])) pos[ids[j]] = { x: clamp(b.x - dx * push, 1.5, PITCH_W - 1.5), y: clamp(b.y - dy * push, 1.5, PITCH_H - 1.5) };
      }
    }
  }
  return pos;
}
