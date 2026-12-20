import type { Position } from "./types";

export type FormationName = "4-3-3" | "4-4-2" | "4-2-3-1" | "3-5-2" | "4-1-4-1" | "5-3-2";

export interface FormationSlot {
  id: string;
  position: Position;
}

export const FORMATIONS: Record<FormationName, FormationSlot[]> = {
  "4-3-3": [
    { id: "GK", position: "GK" },
    { id: "RB", position: "RB" },
    { id: "CB1", position: "CB" },
    { id: "CB2", position: "CB" },
    { id: "LB", position: "LB" },
    { id: "CDM", position: "CDM" },
    { id: "CM1", position: "CM" },
    { id: "CM2", position: "CM" },
    { id: "RW", position: "RW" },
    { id: "ST", position: "ST" },
    { id: "LW", position: "LW" },
  ],
  "4-4-2": [
    { id: "GK", position: "GK" },
    { id: "RB", position: "RB" },
    { id: "CB1", position: "CB" },
    { id: "CB2", position: "CB" },
    { id: "LB", position: "LB" },
    { id: "RM", position: "RW" },
    { id: "CM1", position: "CM" },
    { id: "CM2", position: "CM" },
    { id: "LM", position: "LW" },
    { id: "ST1", position: "ST" },
    { id: "ST2", position: "ST" },
  ],
  "4-2-3-1": [
    { id: "GK", position: "GK" },
    { id: "RB", position: "RB" },
    { id: "CB1", position: "CB" },
    { id: "CB2", position: "CB" },
    { id: "LB", position: "LB" },
    { id: "CDM1", position: "CDM" },
    { id: "CDM2", position: "CDM" },
    { id: "RW", position: "RW" },
    { id: "CAM", position: "CAM" },
    { id: "LW", position: "LW" },
    { id: "ST", position: "ST" },
  ],
  "3-5-2": [
    { id: "GK", position: "GK" },
    { id: "CB1", position: "CB" },
    { id: "CB2", position: "CB" },
    { id: "CB3", position: "CB" },
    { id: "RWB", position: "RB" },
    { id: "CM1", position: "CM" },
    { id: "CDM", position: "CDM" },
    { id: "CM2", position: "CM" },
    { id: "LWB", position: "LB" },
    { id: "ST1", position: "ST" },
    { id: "ST2", position: "ST" },
  ],
  "4-1-4-1": [
    { id: "GK", position: "GK" },
    { id: "RB", position: "RB" },
    { id: "CB1", position: "CB" },
    { id: "CB2", position: "CB" },
    { id: "LB", position: "LB" },
    { id: "CDM", position: "CDM" },
    { id: "RM", position: "RW" },
    { id: "CM1", position: "CM" },
    { id: "CM2", position: "CM" },
    { id: "LM", position: "LW" },
    { id: "ST", position: "ST" },
  ],
  "5-3-2": [
    { id: "GK", position: "GK" },
    { id: "RWB", position: "RB" },
    { id: "CB1", position: "CB" },
    { id: "CB2", position: "CB" },
    { id: "CB3", position: "CB" },
    { id: "LWB", position: "LB" },
    { id: "CDM", position: "CDM" },
    { id: "CM1", position: "CM" },
    { id: "CM2", position: "CM" },
    { id: "ST1", position: "ST" },
    { id: "ST2", position: "ST" },
  ],
};

export const DEFAULT_FORMATION: FormationName = "4-3-3";
