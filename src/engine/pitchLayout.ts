import type { Side } from "./match";
import type { XIEntry } from "./strength";
import type { Position } from "./types";

/**
 * Where each player stands on a top-down pitch for the live 2D view. Pure geometry, no randomness.
 * The pitch is 100 wide and 64 high; the goals are at x = 0 and x = 100, the posts at y = 28 and y = 36.
 * `layoutXI` gives positions for a team attacking to the right (towards x = 100); `mirror` flips them
 * for the team attacking to the left.
 */

export const PITCH_W = 100;
export const PITCH_H = 64;
export const GOAL_Y_MIN = 28;
export const GOAL_Y_MAX = 36;

export interface Pt {
  x: number;
  y: number;
}

/** Depth rows from the own goal line to the opposite goal. */
type Row = "GK" | "DEF" | "WB" | "DM" | "MID" | "AM" | "FWD";
const ROW_X: Record<Row, number> = { GK: 5, DEF: 21, WB: 31, DM: 36, MID: 46, AM: 56, FWD: 68 };

const ROW_BY_POSITION: Record<Position, Row> = {
  GK: "GK",
  CB: "DEF",
  RB: "DEF",
  LB: "DEF",
  CDM: "DM",
  CM: "MID",
  CAM: "AM",
  RW: "FWD",
  LW: "FWD",
  ST: "FWD",
};

/** Slot ids decide first (a "RM" slot is a midfielder even though its position is RW). */
function rowOf(slotId: string, position: Position): Row {
  if (slotId === "RWB" || slotId === "LWB") return "WB";
  if (slotId === "RM" || slotId === "LM") return "MID";
  return ROW_BY_POSITION[position];
}

/** -1 = left of the team's own view, +1 = right, 0 = central. */
function lateralOf(slotId: string, position: Position): number {
  if (position === "GK") return 0;
  if (["RB", "RW", "RM", "RWB"].includes(slotId)) return 1;
  if (["LB", "LW", "LM", "LWB"].includes(slotId)) return -1;
  return 0;
}

function spacingFor(n: number): number {
  if (n >= 4) return 14;
  if (n === 3) return 16;
  return 13;
}

/** Home positions of one XI for a team attacking to the right, keyed by player id. */
export function layoutXI(xi: XIEntry[]): Record<string, Pt> {
  const rows = new Map<Row, XIEntry[]>();
  // In a formation with an attacking midfielder (4-2-3-1) the wingers are part of that line, not of the front line.
  const hasCam = xi.some(({ slot }) => slot.position === "CAM");
  for (const entry of xi) {
    let row = rowOf(entry.slot.id, entry.slot.position);
    if (hasCam && row === "FWD" && entry.slot.position !== "ST") row = "AM";
    rows.set(row, [...(rows.get(row) ?? []), entry]);
  }
  const out: Record<string, Pt> = {};
  for (const [row, entries] of rows) {
    const sorted = [...entries].sort(
      (a, b) =>
        lateralOf(a.slot.id, a.slot.position) - lateralOf(b.slot.id, b.slot.position) || a.slot.id.localeCompare(b.slot.id),
    );
    const spacing = spacingFor(sorted.length);
    sorted.forEach((entry, i) => {
      // facing +x on a y-down screen, the team's left hand points to smaller y
      const y = PITCH_H / 2 + (i - (sorted.length - 1) / 2) * spacing;
      out[entry.player.id] = { x: ROW_X[row], y };
    });
  }
  return out;
}

export function mirror(p: Pt): Pt {
  return { x: PITCH_W - p.x, y: PITCH_H - p.y };
}

/** x of the goal a side attacks, with `mine` attacking right. */
export function attackGoalX(side: Side, mySide: Side): number {
  return side === mySide ? PITCH_W : 0;
}

/** Both XIs on one pitch: the user's team attacks right, the opponent attacks left. */
export function layoutMatch(xi: Record<Side, XIEntry[]>, mySide: Side): Record<string, Pt> {
  const theirSide: Side = mySide === "A" ? "B" : "A";
  const out: Record<string, Pt> = { ...layoutXI(xi[mySide]) };
  for (const [id, p] of Object.entries(layoutXI(xi[theirSide]))) out[id] = mirror(p);
  return out;
}
