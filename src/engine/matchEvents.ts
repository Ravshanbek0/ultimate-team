import type { RNG } from "./rng";
import { weightedPick } from "./rng";
import type { XIEntry } from "./strength";
import { ATTACK_WEIGHTS, MATCH_STATS_MODEL } from "./config";
import { pickScorer } from "./strength";

export interface GoalEvent {
  /** Match minute, 1-90 regular, 91-120 extra time. */
  minute: number;
  teamId: string;
  scorerId: string;
  assistId: string | null;
  period: "regular" | "extra";
}

export interface MatchStats {
  possessionA: number;
  possessionB: number;
  shotsA: number;
  shotsB: number;
  onTargetA: number;
  onTargetB: number;
  /** Expected goals -- the Poisson lambda the simulation actually drew this score from. */
  xgA: number;
  xgB: number;
  yellowA: number;
  yellowB: number;
}

function pickAssister(rng: RNG, xi: XIEntry[], scorerId: string): string | null {
  if (rng() >= MATCH_STATS_MODEL.ASSIST_PROBABILITY) return null;
  const candidates = xi.filter((entry) => entry.player.id !== scorerId);
  if (candidates.length === 0) return null;
  // Creators and wide players assist most: weight by attack, with a floor so defenders can too.
  const weights = candidates.map(({ slot, player }) => player.attack * (ATTACK_WEIGHTS[slot.position] + 0.2));
  return candidates[weightedPick(rng, weights)].player.id;
}

/**
 * Turns a team's goal counts into timed, attributed goal events. `regulationGoals` land in minutes
 * 1-90, `extraGoals` in 91-120. Uses only the supplied (detail) rng, never the rng that decides
 * match outcomes, so recording detail can never change who wins.
 */
export function generateGoalEvents(
  rng: RNG,
  teamId: string,
  xi: XIEntry[],
  regulationGoals: number,
  extraGoals: number,
): GoalEvent[] {
  if (xi.length === 0) return [];
  const events: GoalEvent[] = [];
  const add = (period: GoalEvent["period"], minute: number) => {
    const scorerId = pickScorer(rng, xi);
    events.push({ minute, teamId, scorerId, assistId: pickAssister(rng, xi, scorerId), period });
  };
  for (let i = 0; i < regulationGoals; i++) add("regular", 1 + Math.floor(rng() * 90));
  for (let i = 0; i < extraGoals; i++) add("extra", 91 + Math.floor(rng() * 30));
  return events;
}

export interface MatchStatsInput {
  xgA: number;
  xgB: number;
  goalsA: number;
  goalsB: number;
  /** Team power (average of attack and defense) for each side, used only to tilt possession. */
  powerA: number;
  powerB: number;
}

function shotsFor(rng: RNG, xg: number, goals: number): { shots: number; onTarget: number } {
  const m = MATCH_STATS_MODEL;
  const base = Math.round(m.SHOTS_BASE + xg * m.SHOTS_PER_XG + rng() * m.SHOTS_NOISE);
  const shots = Math.max(base, goals);
  const misses = shots - goals;
  const onTarget = goals + Math.round(misses * m.ON_TARGET_SHARE + rng());
  return { shots, onTarget: Math.min(shots, Math.max(goals, onTarget)) };
}

export function generateMatchStats(rng: RNG, input: MatchStatsInput): MatchStats {
  const m = MATCH_STATS_MODEL;
  const raw = 50 + (input.powerA - input.powerB) * m.POSSESSION_PER_POWER + (rng() - 0.5) * 2 * m.POSSESSION_NOISE;
  const possessionA = Math.round(Math.min(m.POSSESSION_MAX, Math.max(m.POSSESSION_MIN, raw)));
  const a = shotsFor(rng, input.xgA, input.goalsA);
  const b = shotsFor(rng, input.xgB, input.goalsB);
  const yellow = () => Math.min(m.MAX_YELLOW_CARDS, Math.floor(rng() * 3 + rng() * 2));
  return {
    possessionA,
    possessionB: 100 - possessionA,
    shotsA: a.shots,
    shotsB: b.shots,
    onTargetA: a.onTarget,
    onTargetB: b.onTarget,
    xgA: Math.round(input.xgA * 100) / 100,
    xgB: Math.round(input.xgB * 100) / 100,
    yellowA: yellow(),
    yellowB: yellow(),
  };
}

/** A plausible shootout score that agrees with an already-decided winner (the outcome rng chose it). */
export function generateShootoutScore(rng: RNG, winnerIsA: boolean): { a: number; b: number } {
  const loser = 2 + Math.floor(rng() * 3); // 2-4
  const suddenDeath = rng() < 0.3 ? 1 + Math.floor(rng() * 2) : 0;
  const winner = loser + 1 + suddenDeath;
  const loserFinal = loser + suddenDeath;
  return winnerIsA ? { a: winner, b: loserFinal } : { a: loserFinal, b: winner };
}
