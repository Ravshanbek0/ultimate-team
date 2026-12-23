import type { Scenario, WorldCupMonteCarloResult } from "../../engine/montecarlo";
import type { MatchRound, PlayedMatch } from "../../engine/worldcup";
import type { XIEntry } from "../../engine/strength";

/** Everything a results tab needs to render, so each tab takes one prop. */
export interface ReportView {
  result: WorldCupMonteCarloResult;
  scenario: Scenario;
  xi: XIEntry[];
  teamName: (teamId: string) => string;
  playerName: (playerId: string) => string;
}

export const KNOCKOUT_ROUNDS: MatchRound[] = ["r32", "r16", "qf", "sf", "thirdPlace", "final"];

/** 0.004 -> "<1%", 0.5 -> "50%". Never shows a misleading "0%" for something that can happen. */
export function pct(value: number): string {
  if (value > 0 && value < 0.005) return "<1%";
  return `${Math.round(value * 100)}%`;
}

export function surname(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(" ") : fullName;
}

export function scoreText(match: PlayedMatch): string {
  return `${match.goalsA} : ${match.goalsB}`;
}

export function ratingTone(rating: number): "high" | "mid" | "low" {
  if (rating >= 7.5) return "high";
  if (rating >= 6.5) return "mid";
  return "low";
}
