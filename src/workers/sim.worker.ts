/// <reference lib="webworker" />
import { runWorldCupMonteCarlo, type WorldCupMonteCarloResult } from "../engine/montecarlo";
import type { XIEntry } from "../engine/strength";
import type { Player, Squad } from "../engine/types";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import worldcupData from "../data/competitions/worldcup.json";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const GROUPS = worldcupData.groups as { id: string; teamIds: string[] }[];

export interface SimWorkerRequest {
  seed: string;
  xi: XIEntry[];
  userTeamName: string;
  replacedTeamId?: string;
  runs?: number;
}

export type SimWorkerMessage =
  | { type: "progress"; done: number; total: number }
  | { type: "result"; result: WorldCupMonteCarloResult };

self.onmessage = (event: MessageEvent<SimWorkerRequest>) => {
  const { seed, xi, userTeamName, replacedTeamId, runs } = event.data;

  const result = runWorldCupMonteCarlo({
    seed,
    xi,
    squads: SQUADS,
    players: PLAYERS,
    groups: GROUPS,
    userTeamName,
    replacedTeamId,
    runs,
    onProgress: (done, total) => {
      const message: SimWorkerMessage = { type: "progress", done, total };
      self.postMessage(message);
    },
  });

  const message: SimWorkerMessage = { type: "result", result };
  self.postMessage(message);
};
