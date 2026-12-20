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
  coach?: string;
  playerIds: string[];
}
