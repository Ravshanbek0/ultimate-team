import type { Position, PositionLine } from "./types";

/** Match simulation constants. */
export const BASE_GOALS = 1.35;
export const SCALE = 12;
export const HOME_ADV = 1.1;
export const LAMBDA_MIN = 0.15;
export const LAMBDA_MAX = 4.5;
export const EXTRA_TIME_FACTOR = 30 / 90;

/** Monte Carlo defaults. */
export const MONTE_CARLO_RUNS = 5000;

/** Budget mode defaults. */
export const BUDGET_DEFAULT_M = 500;

/** World Cup 2026 format constants. */
export const WORLDCUP_TEAMS = 48;
export const WORLDCUP_GROUPS = 12;
export const WORLDCUP_GROUP_SIZE = 4;
export const WORLDCUP_ADVANCING_THIRDS = 8;

export const POSITION_LINES: Record<Position, PositionLine> = {
  GK: "GK",
  RB: "DEF",
  CB: "DEF",
  LB: "DEF",
  CDM: "MID",
  CM: "MID",
  CAM: "MID",
  RW: "FWD",
  LW: "FWD",
  ST: "FWD",
};

/** Weight of each position's `attack` rating in the team attack average. */
export const ATTACK_WEIGHTS: Record<Position, number> = {
  GK: 0,
  RB: 0.25,
  CB: 0.1,
  LB: 0.25,
  CDM: 0.3,
  CM: 0.5,
  CAM: 0.8,
  RW: 0.9,
  LW: 0.9,
  ST: 1.0,
};

/** Weight of each position's `defense` rating (GK uses `gk`) in the team defense average. */
export const DEFENSE_WEIGHTS: Record<Position, number> = {
  GK: 1.3,
  RB: 0.8,
  CB: 1.0,
  LB: 0.8,
  CDM: 0.7,
  CM: 0.4,
  CAM: 0.2,
  RW: 0.15,
  LW: 0.15,
  ST: 0.1,
};

export const POSITION_PENALTY = {
  NATURAL: 1.0,
  SAME_LINE: 0.95,
  DIFFERENT_LINE: 0.8,
  GK_MISMATCH: 0.4,
} as const;
