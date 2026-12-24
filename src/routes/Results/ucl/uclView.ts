import type { UclMonteCarloResult, UclScenario } from "../../../engine/uclMonteCarlo";
import type { XIEntry } from "../../../engine/strength";

/** Everything a Champions League results tab needs, so each tab takes one prop. */
export interface UclView {
  result: UclMonteCarloResult;
  scenario: UclScenario;
  xi: XIEntry[];
  teamName: (teamId: string) => string;
  playerName: (playerId: string) => string;
}
