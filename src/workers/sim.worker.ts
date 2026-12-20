/// <reference lib="webworker" />
import { runWorldCupMonteCarlo, type WorldCupMonteCarloResult } from "../engine/montecarlo";
import type { XIEntry } from "../engine/strength";
import type { OpponentTeam } from "../engine/types";

export interface SimWorkerRequest {
  seed: string;
  xi: XIEntry[];
  opponents: OpponentTeam[];
  userTeamName: string;
  replacedTeamId?: string;
  runs?: number;
}

export type SimWorkerMessage =
  | { type: "progress"; done: number; total: number }
  | { type: "result"; result: WorldCupMonteCarloResult };

self.onmessage = (event: MessageEvent<SimWorkerRequest>) => {
  const { seed, xi, opponents, userTeamName, replacedTeamId, runs } = event.data;

  const result = runWorldCupMonteCarlo({
    seed,
    xi,
    opponents,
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
