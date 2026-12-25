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
  /**
   * The club the player plays for (a short id such as "real-madrid"); teammates at the same club get a chemistry link
   * (engine/chemistry.ts). Optional: a player whose club is not known simply has none and links with nobody.
   */
  club?: string;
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
