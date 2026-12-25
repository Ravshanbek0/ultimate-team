import type { RNG } from "./rng";
import { weightedPick } from "./rng";
import type { XIEntry } from "./strength";
import { ATTACK_WEIGHTS, MATCH_STATS_MODEL, SET_PIECE_MODEL, SOLO_GOAL_CHANCE } from "./config";
import { pickScorer } from "./strength";
import { aerialAttack, aerialDefense, finisherWeight, headerWeight, traitsOf } from "./traits";

/** How a goal was scored: from a corner (a header), a cross (a header), a penalty, or any other open-play finish. */
/** open = open play, solo = a dribbler goes past the defenders himself, header = from a cross, corner = header from a corner. */
export type GoalHow = "open" | "solo" | "header" | "corner" | "penalty";

export interface GoalEvent {
  /** Match minute, 1-90 regular, 91-120 extra time. */
  minute: number;
  teamId: string;
  scorerId: string;
  assistId: string | null;
  period: "regular" | "extra";
  how?: GoalHow;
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
  /** Red cards (set by the 1v1/tournament duel, where players are tracked; absent in the aggregate World Cup report). */
  redA?: number;
  redB?: number;
}

function pickAssister(rng: RNG, xi: XIEntry[], scorerId: string): string | null {
  if (rng() >= MATCH_STATS_MODEL.ASSIST_PROBABILITY) return null;
  const candidates = xi.filter((entry) => entry.player.id !== scorerId);
  if (candidates.length === 0) return null;
  // Creators and wide players assist most: weight by attack, with a floor so defenders can too.
  const weights = candidates.map(({ slot, player }) => player.attack * (ATTACK_WEIGHTS[slot.position] + 0.2));
  return candidates[weightedPick(rng, weights)].player.id;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Share of a team's goals that are corner headers and cross headers, from its aerial threat against the opponent's cover. */
export function headerShares(xi: XIEntry[], opponent: XIEntry[] | undefined): { corner: number; cross: number } {
  const m = SET_PIECE_MODEL;
  const edge = aerialAttack(xi) - (opponent ? aerialDefense(opponent) : 0);
  const factor = clamp(1 + edge * m.SHARE_PER_AERIAL_POINT, m.SHARE_MIN_FACTOR, m.SHARE_MAX_FACTOR);
  return { corner: m.CORNER_HEADER_SHARE * factor, cross: m.CROSS_HEADER_SHARE * factor };
}

/** The player who takes the team's corners: wide and attacking midfielders, set-piece specialists first. */
export function pickCornerTaker(rng: RNG, xi: XIEntry[], exclude: string | null = null): string | null {
  const field = xi.filter(({ slot, player }) => slot.position !== "GK" && player.id !== exclude);
  if (field.length === 0) return null;
  const weights = field.map(({ slot, player }) => {
    const base = ["CM", "CAM", "RW", "LW"].includes(slot.position) ? 3 : ["RB", "LB"].includes(slot.position) ? 1.5 : 0.5;
    return (base + player.attack / 100) * (traitsOf(player).setPiece ? 4 : 1);
  });
  return field[weightedPick(rng, weights)].player.id;
}

/** Who crosses the ball for a header from open play: wingers and full-backs first. */
function pickCrosser(rng: RNG, xi: XIEntry[], scorerId: string): string | null {
  if (rng() >= MATCH_STATS_MODEL.ASSIST_PROBABILITY) return null;
  const candidates = xi.filter((e) => e.player.id !== scorerId && e.slot.position !== "GK");
  if (candidates.length === 0) return null;
  const weights = candidates.map(({ slot, player }) => (["RW", "LW", "RB", "LB"].includes(slot.position) ? 3 : 1) * (player.attack / 100 + 0.2));
  return candidates[weightedPick(rng, weights)].player.id;
}

function pickHeaderScorer(rng: RNG, xi: XIEntry[], exclude: string | null): string {
  const candidates = xi.filter((e) => e.player.id !== exclude);
  const pool = candidates.length > 0 ? candidates : xi;
  return pool[weightedPick(rng, pool.map(headerWeight))].player.id;
}

/**
 * Turns a team's goal counts into timed, attributed goal events. `regulationGoals` land in minutes
 * 1-90, `extraGoals` in 91-120. Each goal is also given a route (corner header, cross header or open play)
 * from the team's aerial threat against the opponent's (`opponent`, optional), and the scorer is picked to match it:
 * tall players for headers, finishers and fast players for open play. Uses only the supplied (detail) rng,
 * never the rng that decides match outcomes, so recording detail can never change who wins.
 */
export function generateGoalEvents(
  rng: RNG,
  teamId: string,
  xi: XIEntry[],
  regulationGoals: number,
  extraGoals: number,
  opponent?: XIEntry[],
): GoalEvent[] {
  if (xi.length === 0) return [];
  const events: GoalEvent[] = [];
  const shares = headerShares(xi, opponent);
  const add = (period: GoalEvent["period"], minute: number) => {
    const roll = rng();
    if (roll < shares.corner) {
      const takerId = pickCornerTaker(rng, xi);
      const scorerId = pickHeaderScorer(rng, xi, takerId);
      events.push({ minute, teamId, scorerId, assistId: takerId && takerId !== scorerId ? takerId : null, period, how: "corner" });
    } else if (roll < shares.corner + shares.cross) {
      const scorerId = pickHeaderScorer(rng, xi, null);
      events.push({ minute, teamId, scorerId, assistId: pickCrosser(rng, xi, scorerId), period, how: "header" });
    } else {
      const scorerId = pickScorer(rng, xi);
      const scorer = xi.find((e) => e.player.id === scorerId);
      // a dribbler who finishes a chance often does it on his own: past the markers and shoot, no assist
      if (scorer && traitsOf(scorer.player).dribbler && scorer.slot.position !== "GK" && rng() < SOLO_GOAL_CHANCE) {
        events.push({ minute, teamId, scorerId, assistId: null, period, how: "solo" });
      } else {
        events.push({ minute, teamId, scorerId, assistId: pickAssister(rng, xi, scorerId), period, how: "open" });
      }
    }
  };
  for (let i = 0; i < regulationGoals; i++) add("regular", 1 + Math.floor(rng() * 90));
  for (let i = 0; i < extraGoals; i++) add("extra", 91 + Math.floor(rng() * 30));
  return events;
}

export interface ShotLine {
  shots: number;
  onTarget: number;
}

/**
 * Spreads a team's shots over its players: every goal is a shot on target by its scorer, the remaining saved shots and
 * off-target shots go to players by their chance of taking one (position x attack, finishers and pacy players favoured).
 * So a good finisher turns more of his shots into goals, because his goals come from the same weights as his shots
 * plus the finishing boost. Descriptive: the totals (`shots`, `onTarget`) and the goals are already decided.
 */
export function allocateShots(rng: RNG, xi: XIEntry[], shots: number, onTarget: number, goalScorerIds: string[]): Map<string, ShotLine> {
  const lines = new Map<string, ShotLine>();
  const bump = (id: string, on: boolean) => {
    const line = lines.get(id) ?? { shots: 0, onTarget: 0 };
    line.shots += 1;
    if (on) line.onTarget += 1;
    lines.set(id, line);
  };
  for (const id of goalScorerIds) bump(id, true);
  const weights = xi.map((e) => finisherWeight(e, ATTACK_WEIGHTS[e.slot.position]) + 0.0001);
  const pick = () => xi[weightedPick(rng, weights)].player.id;
  const saved = Math.max(0, onTarget - goalScorerIds.length);
  const missed = Math.max(0, shots - Math.max(onTarget, goalScorerIds.length));
  for (let i = 0; i < saved; i++) bump(pick(), true);
  for (let i = 0; i < missed; i++) bump(pick(), false);
  return lines;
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
