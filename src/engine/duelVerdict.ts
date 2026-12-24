/**
 * 1v1 "play it by hand" mode: each player plays their own XI against the opponent's XI (played by the
 * computer), and the two results are compared. Pure, no React or Firebase.
 */

/** What one player's hand-played match came to. */
export interface PlayedSummary {
  goalsFor: number;
  goalsAgainst: number;
}

export type VerdictReason = "goalDifference" | "goalsScored" | "tie";

export interface PlayVerdict {
  winner: "me" | "opponent" | "tie";
  reason: VerdictReason;
  /** Goal difference of each player's own match. */
  gd: { me: number; opponent: number };
}

/**
 * The better goal difference wins; if level, the player who scored more goals; if still level, the match is a tie
 * and goes to the penalty shootout.
 */
export function playVerdict(me: PlayedSummary, opponent: PlayedSummary): PlayVerdict {
  const gd = { me: me.goalsFor - me.goalsAgainst, opponent: opponent.goalsFor - opponent.goalsAgainst };
  if (gd.me !== gd.opponent) return { winner: gd.me > gd.opponent ? "me" : "opponent", reason: "goalDifference", gd };
  if (me.goalsFor !== opponent.goalsFor) {
    return { winner: me.goalsFor > opponent.goalsFor ? "me" : "opponent", reason: "goalsScored", gd };
  }
  return { winner: "tie", reason: "tie", gd };
}
