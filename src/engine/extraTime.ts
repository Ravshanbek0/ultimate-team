import { EXTRA_TIME_FACTOR } from "./config";
import type { DuelMoment, DuelReport } from "./duel";
import type { Side } from "./match";
import { generateGoalEvents } from "./matchEvents";
import { poissonRandom } from "./poisson";
import { createRng, mulberry32 } from "./rng";
import type { XIEntry } from "./strength";

export interface ExtraTimeResult {
  /** Goals scored in extra time only (not the running total). */
  goalsA: number;
  goalsB: number;
  /** The extra-time goals (minutes 91-120) with the running score after each one. */
  moments: DuelMoment[];
}

/**
 * Extra time for a level knockout match, played after a duel report: each side scores from its
 * expected goals of the match (`report.model.*.xg`) scaled to the 30 minutes (EXTRA_TIME_FACTOR), one
 * Poisson draw per side (A then B) from its own rng. Scorers and minutes use a separate detail rng,
 * so they can never change the score. Deterministic from the seed.
 */
export function playExtraTime(seed: number, report: DuelReport, xiA: XIEntry[], xiB: XIEntry[]): ExtraTimeResult {
  const rng = mulberry32(seed + 5);
  const goals: Record<Side, number> = {
    A: poissonRandom(rng, report.model.A.xg * EXTRA_TIME_FACTOR),
    B: poissonRandom(rng, report.model.B.xg * EXTRA_TIME_FACTOR),
  };
  const detail = createRng(`${seed}#et`);
  const moments: DuelMoment[] = [];
  // players sent off in the 90 minutes do not play on
  const gone = new Set(report.moments.filter((x) => x.kind === "red").map((x) => (x.kind === "red" ? x.playerId : "")));
  const xi: Record<Side, XIEntry[]> = {
    A: xiA.filter((e) => !gone.has(e.player.id)),
    B: xiB.filter((e) => !gone.has(e.player.id)),
  };
  for (const side of ["A", "B"] as Side[]) {
    for (const g of generateGoalEvents(detail, side, xi[side], 0, goals[side], xi[side === "A" ? "B" : "A"])) {
      moments.push({ kind: "goal", minute: g.minute, side, scorerId: g.scorerId, assistId: g.assistId, scoreA: 0, scoreB: 0, how: g.how });
    }
  }
  moments.sort((a, b) => a.minute - b.minute);
  let runA = report.goalsA;
  let runB = report.goalsB;
  for (const moment of moments) {
    if (moment.kind !== "goal") continue;
    if (moment.side === "A") runA += 1;
    else runB += 1;
    moment.scoreA = runA;
    moment.scoreB = runB;
  }
  return { goalsA: goals.A, goalsB: goals.B, moments };
}
