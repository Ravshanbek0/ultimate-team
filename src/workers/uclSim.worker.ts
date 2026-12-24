/// <reference lib="webworker" />
import { runUclMonteCarlo, type UclMonteCarloResult } from "../engine/uclMonteCarlo";
import type { XIEntry } from "../engine/strength";
import type { Player, Squad } from "../engine/types";
import playersData from "../data/ucl/players.json";
import squadsData from "../data/ucl/squads.json";
import uclData from "../data/competitions/ucl.json";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const POTS = uclData.pots as Record<string, string[]>;

export interface UclSimRequest {
  seed: string;
  xi: XIEntry[];
  userTeamName: string;
  replacedTeamId?: string;
  runs?: number;
}

export type UclSimMessage =
  | { type: "progress"; done: number; total: number }
  | { type: "result"; result: UclMonteCarloResult };

self.onmessage = (event: MessageEvent<UclSimRequest>) => {
  const { seed, xi, userTeamName, replacedTeamId, runs } = event.data;
  const result = runUclMonteCarlo({
    seed,
    xi,
    squads: SQUADS,
    players: PLAYERS,
    pots: POTS,
    userTeamName,
    replacedTeamId,
    runs,
    onProgress: (done, total) => {
      const message: UclSimMessage = { type: "progress", done, total };
      self.postMessage(message);
    },
  });
  const message: UclSimMessage = { type: "result", result };
  self.postMessage(message);
};
