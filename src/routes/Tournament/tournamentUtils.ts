import type { PlayResult, PlayState } from "../../engine/tournamentPlay";
import { USER_TEAM_ID } from "../../engine/worldcup";

export function teamNameOf(play: PlayState, teamId: string): string {
  for (const group of play.groups) {
    const team = group.teams.find((t) => t.id === teamId);
    if (team) return team.name;
  }
  return teamId;
}

/** A finished match seen from the user's side: [my goals, their goals]. */
export function userGoals(result: PlayResult): [number, number] {
  return result.teamA === USER_TEAM_ID ? [result.goalsA, result.goalsB] : [result.goalsB, result.goalsA];
}

export function opponentId(result: PlayResult): string {
  return result.teamA === USER_TEAM_ID ? result.teamB : result.teamA;
}

/** "win" | "draw" | "loss" for the user in one finished match (a shootout decides a level knockout). */
export function userOutcomeOf(result: PlayResult): "win" | "draw" | "loss" {
  if (result.winnerId === null) return "draw";
  return result.winnerId === USER_TEAM_ID ? "win" : "loss";
}
