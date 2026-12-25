import { LANE_MODEL } from "./config";
import { positionPenalty, type XIEntry } from "./strength";
import { traitsOf } from "./traits";
import type { Position } from "./types";

/**
 * Individual duels. Every attacking slot is matched with the defenders who mark it; the chance that the attacker gets
 * the better of them follows from both players' skills (rating plus what their tags add). The sum over the lanes is a small
 * capped adjustment to the attacking team's attack (see LANE_MODEL for why only the departure from the team-level
 * estimate counts).
 */

export interface Lane {
  attackerId: string;
  attackerSlot: Position;
  markerIds: string[];
  weight: number;
  attackerSkill: number;
  markerSkill: number;
  /** Chance the attacker wins a duel with his marker. */
  pWin: number;
  /** The same two skills without any tag bonus: what the team-level ratings already say about this lane. */
  plainAttacker: number;
  plainMarker: number;
}

export interface LaneResult {
  lanes: Lane[];
  /** Rating points added to the attacking team's attack (negative when the markers win their duels). */
  adjustment: number;
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The opposing slots whose players mark an attacker in a given slot, best fallback last. */
function markersOf(position: Position, defenders: XIEntry[]): XIEntry[] {
  const at = (...positions: Position[]) => defenders.filter((e) => positions.includes(e.slot.position));
  // a winger meets the full-back on the other side of the pitch (his own right is the opponent's left)
  const primary =
    position === "RW" ? at("LB") : position === "LW" ? at("RB") : position === "ST" ? at("CB") : position === "CAM" ? at("CDM", "CM") : at("CM", "CDM");
  if (primary.length > 0) return primary;
  const line = defenders.filter((e) => ["RB", "CB", "LB", "CDM"].includes(e.slot.position));
  return line.length > 0 ? line : defenders.filter((e) => e.slot.position !== "GK");
}

function attackSkill(entry: XIEntry, withTags: boolean): number {
  const { slot, player } = entry;
  let skill = player.attack * positionPenalty(slot.position, player.positions);
  if (!withTags) return skill;
  const t = traitsOf(player);
  const m = LANE_MODEL;
  if (t.dribbler) skill += m.DRIBBLER;
  if (t.pace > 0) skill += m.PACE_ATT;
  if (t.finishing > 0 && slot.position === "ST") skill += m.FINISHER_ST;
  if (t.creator && (slot.position === "CAM" || slot.position === "CM")) skill += m.CREATOR_MID;
  return skill;
}

function defendSkill(entry: XIEntry, withTags: boolean): number {
  const { slot, player } = entry;
  let skill = player.defense * positionPenalty(slot.position, player.positions);
  if (!withTags) return skill;
  const t = traitsOf(player);
  const m = LANE_MODEL;
  if (t.lockdown) skill += m.LOCKDOWN;
  if (t.pace > 0) skill += m.PACE_DEF;
  if (t.ballwinner && (slot.position === "CDM" || slot.position === "CM" || slot.position === "CAM")) skill += m.BALLWINNER;
  return skill;
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);

/** The duels of one attacking team against the other team's defenders, and what they add to the attacker's attack. */
export function computeLanes(attackers: XIEntry[], defenders: XIEntry[]): LaneResult {
  const m = LANE_MODEL;
  const lanes: Lane[] = [];
  for (const entry of attackers) {
    const weight = (m.WEIGHT as Record<string, number>)[entry.slot.position];
    if (!weight) continue;
    const markers = markersOf(entry.slot.position, defenders);
    if (markers.length === 0) continue;
    const attackerSkill = attackSkill(entry, true);
    const markerSkill = mean(markers.map((e) => defendSkill(e, true)));
    lanes.push({
      attackerId: entry.player.id,
      attackerSlot: entry.slot.position,
      markerIds: markers.map((e) => e.player.id),
      weight,
      attackerSkill,
      markerSkill,
      pWin: sigmoid((attackerSkill - markerSkill) / m.SCALE),
      plainAttacker: attackSkill(entry, false),
      plainMarker: mean(markers.map((e) => defendSkill(e, false))),
    });
  }
  if (lanes.length === 0) return { lanes, adjustment: 0 };
  // what the ratings alone say for the team as a whole, taken from the same lanes so a strong front line is not counted twice
  const totalWeight = lanes.reduce((sum, l) => sum + l.weight, 0);
  const refAttack = lanes.reduce((sum, l) => sum + l.weight * l.plainAttacker, 0) / totalWeight;
  const refMarker = lanes.reduce((sum, l) => sum + l.weight * l.plainMarker, 0) / totalWeight;
  const pRef = sigmoid((refAttack - refMarker) / m.SCALE);
  const adjustment = clamp(m.K * lanes.reduce((sum, l) => sum + l.weight * (l.pWin - pRef), 0), -m.CAP, m.CAP);
  return { lanes, adjustment };
}
