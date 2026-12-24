import type { Side } from "./match";
import { PENALTY_DIRS, penaltyCommit, type PenaltyDir, type PenaltyEvent } from "./penalty";
import { createRng } from "./rng";

/**
 * A penalty shootout against the computer, built on the same event log the 1v1 mode uses
 * (`replayShootout`): the computer plays the other side. Its pick for each kick is random (from the
 * seed, which the player does not know) and is committed and revealed in the same step as the
 * player's, so the player still has to choose without seeing it.
 */

const other = (side: Side): Side => (side === "A" ? "B" : "A");

export function computerPenaltyDir(seed: number, kick: number, side: Side): PenaltyDir {
  return PENALTY_DIRS[Math.floor(createRng(`${seed}#cpu#${kick}#${side}`)() * 3)];
}

/** The four events that settle one kick once the player has chosen `dir` (times `now`..`now+3`). */
export function soloKickEvents(
  seed: number,
  kick: number,
  userSide: Side,
  dir: PenaltyDir,
  salt: string,
  now: number,
): PenaltyEvent[] {
  const cpuSide = other(userSide);
  const cpuDir = computerPenaltyDir(seed, kick, cpuSide);
  const cpuSalt = `cpu${kick}`;
  return [
    { side: userSide, type: "commit", kick, commit: penaltyCommit(seed, kick, userSide, dir, salt), at: now },
    { side: cpuSide, type: "commit", kick, commit: penaltyCommit(seed, kick, cpuSide, cpuDir, cpuSalt), at: now + 1 },
    { side: userSide, type: "reveal", kick, dir, salt, at: now + 2 },
    { side: cpuSide, type: "reveal", kick, dir: cpuDir, salt: cpuSalt, at: now + 3 },
  ];
}
