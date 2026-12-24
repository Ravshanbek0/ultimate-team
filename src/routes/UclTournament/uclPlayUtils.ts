import type { UclRound } from "../../engine/ucl";
import { UCL_USER_ID } from "../../engine/uclMonteCarlo";
import type { UclPlayState, UclPlayTie } from "../../engine/uclPlay";

export function uclTeamName(play: UclPlayState, id: string): string {
  return play.teams.find((t) => t.id === id)?.name ?? id;
}

/** A finished leg seen from the user's side: [my goals, their goals]. */
export function userLegGoals(leg: { homeId: string; homeGoals: number; awayGoals: number }): [number, number] {
  return leg.homeId === UCL_USER_ID ? [leg.homeGoals, leg.awayGoals] : [leg.awayGoals, leg.homeGoals];
}

export function legOutcome(leg: { homeId: string; homeGoals: number; awayGoals: number }): "win" | "draw" | "loss" {
  const [a, b] = userLegGoals(leg);
  return a === b ? "draw" : a > b ? "win" : "loss";
}

/** Aggregate of a tie seen as [team A goals, team B goals]. */
export function tieAggregate(tie: UclPlayTie): [number, number] {
  const sum = (id: string) =>
    tie.legs.reduce((s, l) => s + (l.homeId === id ? l.homeGoals : l.awayId === id ? l.awayGoals : 0), 0);
  return [sum(tie.teamA), sum(tie.teamB)];
}

export const roundKey = (round: "league" | UclRound) => (round === "league" ? "ucl.tab.league" : `ucl.round.${round}`);
