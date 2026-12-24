import { createRng } from "./rng";
import { sha256Hex } from "./sha256";
import type { Side } from "./match";
import type { XIEntry } from "./strength";
import { PENALTY_MODEL } from "./config";

/**
 * Interactive penalty shootout, pure and deterministic given the seed, both XIs and the ordered
 * event log. Each kick: the shooter picks a corner, the keeper picks a dive, both at the same time.
 * Picks are hidden with commit/reveal (a SHA-256 of the pick plus a random salt is written first, the
 * pick and salt only once both have committed), so neither user can read the other's choice from the
 * database before making their own. Both clients replay the same events and reach the same result.
 * Randomness that is not a player's choice (does the shot miss, does a correct dive save it) comes
 * from a rng seeded by seed + kick number, never from a client.
 */

export type PenaltyDir = "L" | "C" | "R";
export const PENALTY_DIRS: PenaltyDir[] = ["L", "C", "R"];
const other = (side: Side): Side => (side === "A" ? "B" : "A");
const isDir = (value: unknown): value is PenaltyDir => value === "L" || value === "C" || value === "R";

export interface PenaltyEvent {
  side: Side;
  type: "start" | "commit" | "reveal" | "timeout";
  kick?: number;
  commit?: string;
  dir?: PenaltyDir;
  salt?: string;
  /** For a timeout: which phase of the kick it ends. */
  phase?: "commit" | "reveal";
  /** Server time in ms. */
  at: number;
}

export type PenaltyOutcome = "goal" | "saved" | "miss";

export interface PenaltyKick {
  index: number;
  shooterSide: Side;
  shooterId: string;
  keeperId: string;
  /** `null` when the shooter forfeited the kick by never revealing a committed pick. */
  shotDir: PenaltyDir | null;
  diveDir: PenaltyDir | null;
  shotAuto: boolean;
  diveAuto: boolean;
  outcome: PenaltyOutcome;
}

export interface PenaltyPhase {
  index: number;
  shooterSide: Side;
  phase: "commit" | "reveal";
  phaseStartedAt: number;
  deadline: number;
  committed: Side[];
  revealed: Side[];
}

export interface ShootoutState {
  firstSide: Side;
  kicks: PenaltyKick[];
  score: Record<Side, number>;
  status: "waiting" | "running" | "finished";
  winner: Side | null;
  current: PenaltyPhase | null;
}

/** The hash a player writes before revealing. Binds the pick to this kick, side and room seed. */
export function penaltyCommit(seed: number, kick: number, side: Side, dir: PenaltyDir, salt: string): string {
  return sha256Hex(`${seed}:${kick}:${side}:${dir}:${salt}`);
}

/** Deterministic stand-in pick for a user who did not choose in time. */
export function autoPenaltyDir(seed: number, kick: number, side: Side): PenaltyDir {
  return PENALTY_DIRS[Math.floor(createRng(`${seed}#penauto#${kick}#${side}`)() * 3)];
}

/** Penalty takers in order: best attackers first, the goalkeeper last. */
export function penaltyTakers(xi: XIEntry[]): XIEntry[] {
  const field = xi.filter(({ slot }) => slot.position !== "GK");
  const keeper = xi.filter(({ slot }) => slot.position === "GK");
  const sorted = [...field].sort((a, b) => b.player.attack - a.player.attack || a.player.id.localeCompare(b.player.id));
  return [...sorted, ...keeper];
}

export function firstPenaltySide(seed: number): Side {
  return seed % 2 === 0 ? "A" : "B";
}

export function missChance(kickerAttack: number): number {
  const m = PENALTY_MODEL;
  return Math.min(m.MISS_MAX, Math.max(m.MISS_MIN, m.MISS_BASE - (kickerAttack - m.ATTACK_ANCHOR) * m.MISS_PER_ATTACK));
}

export function saveChance(keeperRating: number, kickerAttack: number): number {
  const m = PENALTY_MODEL;
  return Math.min(m.SAVE_MAX, Math.max(m.SAVE_MIN, m.SAVE_BASE + (keeperRating - kickerAttack) * m.SAVE_PER_POINT));
}

export function resolvePenalty(
  seed: number,
  kick: number,
  kickerAttack: number,
  keeperRating: number,
  shotDir: PenaltyDir | null,
  diveDir: PenaltyDir | null,
): PenaltyOutcome {
  const rng = createRng(`${seed}#pen#${kick}`);
  const missRoll = rng();
  const saveRoll = rng();
  if (shotDir === null) return "miss";
  if (missRoll < missChance(kickerAttack)) return "miss";
  if (diveDir !== null && diveDir === shotDir && saveRoll < saveChance(keeperRating, kickerAttack)) return "saved";
  return "goal";
}

interface LiveKick {
  index: number;
  phase: "commit" | "reveal";
  phaseStartedAt: number;
  commits: Partial<Record<Side, string>>;
  reveals: Partial<Record<Side, PenaltyDir>>;
  auto: Partial<Record<Side, boolean>>;
}

/** Who has won once `taken` kicks per side are done, or `null` if it is still open. */
export function shootoutWinner(taken: Record<Side, number>, score: Record<Side, number>): Side | null {
  const rounds = PENALTY_MODEL.ROUNDS;
  if (Math.max(taken.A, taken.B) <= rounds) {
    const remainingA = rounds - taken.A;
    const remainingB = rounds - taken.B;
    if (score.A > score.B + remainingB) return "A";
    if (score.B > score.A + remainingA) return "B";
    return null;
  }
  if (taken.A !== taken.B) return null;
  return score.A === score.B ? null : score.A > score.B ? "A" : "B";
}

export function replayShootout(seed: number, xiA: XIEntry[], xiB: XIEntry[], events: PenaltyEvent[]): ShootoutState {
  const takers: Record<Side, XIEntry[]> = { A: penaltyTakers(xiA), B: penaltyTakers(xiB) };
  const keeperOf = (xi: XIEntry[]) => xi.find(({ slot }) => slot.position === "GK")?.player ?? null;
  const keepers: Record<Side, ReturnType<typeof keeperOf>> = { A: keeperOf(xiA), B: keeperOf(xiB) };
  const firstSide = firstPenaltySide(seed);
  const shooterSideOf = (index: number): Side => (index % 2 === 0 ? firstSide : other(firstSide));

  const state: ShootoutState = {
    firstSide,
    kicks: [],
    score: { A: 0, B: 0 },
    status: "waiting",
    winner: null,
    current: null,
  };
  const taken: Record<Side, number> = { A: 0, B: 0 };
  let live: LiveKick | null = null;

  const begin = (index: number, at: number) => {
    live = { index, phase: "commit", phaseStartedAt: at, commits: {}, reveals: {}, auto: {} };
  };

  const resolve = (at: number) => {
    if (!live) return;
    const index = live.index;
    const shooterSide = shooterSideOf(index);
    const keeperSide = other(shooterSide);
    const list = takers[shooterSide];
    const taker = list[Math.floor(index / 2) % list.length];
    const keeper = keepers[keeperSide];
    const shotForfeit = live.commits[shooterSide] !== undefined && live.reveals[shooterSide] === undefined;
    const diveForfeit = live.commits[keeperSide] !== undefined && live.reveals[keeperSide] === undefined;
    const shotDir = shotForfeit ? null : (live.reveals[shooterSide] ?? null);
    const diveDir = diveForfeit ? null : (live.reveals[keeperSide] ?? null);
    const outcome = resolvePenalty(
      seed,
      index,
      taker.player.attack,
      keeper ? (keeper.gk ?? keeper.defense) : 0,
      shotDir,
      diveDir,
    );
    state.kicks.push({
      index,
      shooterSide,
      shooterId: taker.player.id,
      keeperId: keeper?.id ?? "",
      shotDir,
      diveDir,
      shotAuto: Boolean(live.auto[shooterSide]),
      diveAuto: Boolean(live.auto[keeperSide]),
      outcome,
    });
    taken[shooterSide] += 1;
    if (outcome === "goal") state.score[shooterSide] += 1;
    const winner = shootoutWinner(taken, state.score);
    if (winner) {
      state.status = "finished";
      state.winner = winner;
      live = null;
    } else {
      begin(index + 1, at);
    }
  };

  for (const event of events) {
    if (state.status === "finished") break;
    if (event.type === "start") {
      if (state.status === "waiting") {
        state.status = "running";
        begin(0, event.at);
      }
      continue;
    }
    const kick = live as LiveKick | null;
    if (!kick || event.kick !== kick.index) continue;
    const side = event.side;

    if (event.type === "commit") {
      if (kick.phase !== "commit" || kick.commits[side] !== undefined || !event.commit) continue;
      kick.commits[side] = event.commit;
      if (kick.commits.A !== undefined && kick.commits.B !== undefined) {
        kick.phase = "reveal";
        kick.phaseStartedAt = event.at;
      }
    } else if (event.type === "reveal") {
      const committed = kick.commits[side];
      if (kick.phase !== "reveal" || committed === undefined || kick.reveals[side] !== undefined) continue;
      if (!isDir(event.dir) || typeof event.salt !== "string") continue;
      if (penaltyCommit(seed, kick.index, side, event.dir, event.salt) !== committed) continue;
      kick.reveals[side] = event.dir;
      const stillWaiting = (["A", "B"] as Side[]).some((s) => kick.commits[s] !== undefined && kick.reveals[s] === undefined);
      if (!stillWaiting) resolve(event.at);
    } else if (event.type === "timeout") {
      if (event.phase !== kick.phase) continue;
      if (kick.phase === "commit") {
        if (event.at < kick.phaseStartedAt + PENALTY_MODEL.COMMIT_MS) continue;
        for (const s of ["A", "B"] as Side[]) {
          if (kick.commits[s] === undefined) {
            kick.auto[s] = true;
            kick.reveals[s] = autoPenaltyDir(seed, kick.index, s);
          }
        }
        const anyCommitted = kick.commits.A !== undefined || kick.commits.B !== undefined;
        if (anyCommitted) {
          kick.phase = "reveal";
          kick.phaseStartedAt = event.at;
        } else {
          resolve(event.at);
        }
      } else {
        if (event.at < kick.phaseStartedAt + PENALTY_MODEL.REVEAL_MS) continue;
        resolve(event.at);
      }
    }
  }

  const finalLive = live as LiveKick | null;
  if (finalLive && state.status === "running") {
    const limit = finalLive.phase === "commit" ? PENALTY_MODEL.COMMIT_MS : PENALTY_MODEL.REVEAL_MS;
    state.current = {
      index: finalLive.index,
      shooterSide: shooterSideOf(finalLive.index),
      phase: finalLive.phase,
      phaseStartedAt: finalLive.phaseStartedAt,
      deadline: finalLive.phaseStartedAt + limit,
      committed: (["A", "B"] as Side[]).filter((s) => finalLive.commits[s] !== undefined),
      revealed: (["A", "B"] as Side[]).filter((s) => finalLive.reveals[s] !== undefined && !finalLive.auto[s]),
    };
  }
  return state;
}
