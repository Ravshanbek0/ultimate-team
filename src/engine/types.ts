export type Position = "GK" | "RB" | "CB" | "LB" | "CDM" | "CM" | "CAM" | "RW" | "LW" | "ST";

export type PositionLine = "GK" | "DEF" | "MID" | "FWD";

export interface Player {
  id: string;
  name: string;
  nation: string;
  positions: Position[];
  rating: number;
  attack: number;
  defense: number;
  gk?: number;
  priceM?: number;
}

export interface Squad {
  id: string;
  kind: "national" | "club";
  code: string;
  name: string;
  year: number;
  playerIds: string[];
}

export interface OpponentTeam {
  id: string;
  name: string;
  attack: number;
  defense: number;
  pot?: 1 | 2 | 3 | 4;
}
