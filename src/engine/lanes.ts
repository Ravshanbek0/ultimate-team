import { LANE_MODEL } from "./config";
import { positionPenalty, type XIEntry } from "./strength";
import { playTogether, traitsOf } from "./traits";
import type { Position } from "./types";

/**
 * Individual duels with company. An attacker is not alone against one marker: a winger is met by the full-back, but the
 * holding midfielder and a centre-back close in as well; and he is not alone either: the full-back behind him, the
 * midfielders, the striker and the number ten offer passes. So a lane has
 *   - markers: the opposing players around him, each with a share of the cover (LANE_MODEL.MARKERS), and
 *   - supporters: his team-mates around him, each with a share of the help (LANE_MODEL.SUPPORT).
 * The attacker's strength in the duel is his own skill blended with how well his supporters combine with him (passing
 * ability, a creator among them, the same nation, not two ball-dominant stars fighting for the ball); the defence's is the
 * weighted skill of everyone covering him. The chance of the attacker getting the better of it follows from the two, and
 * the sum over the lanes is a small capped adjustment to the attacking team's attack (see LANE_MODEL for why only the
 * departure from the team-level estimate counts).
 */

export interface LaneMember {
  id: string;
  /** Share of the cover (markers) or help (supporters), summing to 1 inside a lane. */
  weight: number;
}

export interface Lane {
  attackerId: string;
  attackerSlot: Position;
  /** The covering defenders, the biggest share first (the first is the main marker). */
  markers: LaneMember[];
  /** The team-mates who help, the biggest share first. */
  supporters: LaneMember[];
  /** Same ids as `markers`, in the same order. */
  markerIds: string[];
  weight: number;
  attackerSkill: number;
  markerSkill: number;
  /** Chance the attacker gets the better of the cover in a duel. */
  pWin: number;
  /** The same lane without any tag, nation or combination bonus: what the team-level ratings already say about it. */
  plainAttacker: number;
  plainMarker: number;
}

export interface LaneResult {
  lanes: Lane[];
  /** Rating points added to the attacking team's attack (negative when the cover wins its duels). */
  adjustment: number;
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Table = Partial<Record<Position, number>>;

/** Members of the groups named in `table` found in `players`: each group's share is split evenly inside the group. */
function pick(table: Table, players: XIEntry[], skip?: string): LaneMember[] {
  const found: LaneMember[] = [];
  for (const [position, share] of Object.entries(table) as [Position, number][]) {
    const inGroup = players.filter((e) => e.slot.position === position && e.player.id !== skip);
    for (const e of inGroup) found.push({ id: e.player.id, weight: share / inGroup.length });
  }
  const total = found.reduce((s, m) => s + m.weight, 0);
  return total > 0 ? found.map((m) => ({ id: m.id, weight: m.weight / total })).sort((a, b) => b.weight - a.weight) : [];
}

/** Fallback when a formation has none of the usual groups (e.g. no full-backs in a back three): the whole back line. */
function fallbackMarkers(defenders: XIEntry[]): LaneMember[] {
  const line = defenders.filter((e) => ["RB", "CB", "LB", "CDM"].includes(e.slot.position));
  const pool = line.length > 0 ? line : defenders.filter((e) => e.slot.position !== "GK");
  return pool.map((e) => ({ id: e.player.id, weight: 1 / pool.length }));
}

function attackSkill(entry: XIEntry, withTags: boolean): number {
  const { slot, player } = entry;
  let skill = player.attack * positionPenalty(slot.position, player.positions);
  if (!withTags) return skill;
  const t = traitsOf(player);
  const m = LANE_MODEL;
  if (t.dribbler) skill += m.DRIBBLER;
  if (t.pace > 0) skill += m.PACE_ATT;
  if (t.finishing > 0) skill += slot.position === "ST" ? m.FINISHER_ST : m.FINISHER_OTHER;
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

/** How well a team-mate links up with the attacker: passing quality and chemistry, on the rating scale. */
function linkSkill(mate: XIEntry, attacker: XIEntry, withTags: boolean): number {
  const m = LANE_MODEL;
  const base = 0.5 * mate.player.attack * positionPenalty(mate.slot.position, mate.player.positions) + 0.5 * mate.player.rating;
  if (!withTags) return base;
  const t = traitsOf(mate.player);
  let link = base;
  if (t.creator) link += m.LINK_CREATOR;
  if (mate.player.nation === attacker.player.nation) link += m.LINK_SAME_NATION;
  // two ball-dominant stars compete for the ball instead of combining (not if they play together for club or country)
  if (t.alpha && traitsOf(attacker.player).alpha && !playTogether(mate.player, attacker.player)) link -= m.LINK_ALPHA_CLASH;
  return link;
}

const weightedMean = (values: { v: number; w: number }[]) => {
  const total = values.reduce((s, x) => s + x.w, 0);
  return total > 0 ? values.reduce((s, x) => s + x.v * x.w, 0) / total : 0;
};

/** The duels of one attacking team against the other team's defenders, and what they add to the attacker's attack. */
export function computeLanes(attackers: XIEntry[], defenders: XIEntry[]): LaneResult {
  const m = LANE_MODEL;
  const byId = new Map([...attackers, ...defenders].map((e) => [e.player.id, e]));
  const lanes: Lane[] = [];
  for (const entry of attackers) {
    const weight = (m.WEIGHT as Record<string, number>)[entry.slot.position];
    if (!weight) continue;
    let markers = pick(m.MARKERS[entry.slot.position as keyof typeof m.MARKERS] ?? {}, defenders);
    if (markers.length === 0) markers = fallbackMarkers(defenders);
    if (markers.length === 0) continue;
    const supporters = pick(m.SUPPORT[entry.slot.position as keyof typeof m.SUPPORT] ?? {}, attackers, entry.player.id);

    const own = attackSkill(entry, true);
    const ownPlain = attackSkill(entry, false);
    const help = (withTags: boolean) =>
      supporters.length > 0 ? weightedMean(supporters.map((s) => ({ v: linkSkill(byId.get(s.id)!, entry, withTags), w: s.weight }))) : null;
    const helpTagged = help(true);
    const helpPlain = help(false);
    const attackerSkill = helpTagged === null ? own : (1 - m.SUPPORT_SHARE) * own + m.SUPPORT_SHARE * helpTagged;
    const plainAttacker = helpPlain === null ? ownPlain : (1 - m.SUPPORT_SHARE) * ownPlain + m.SUPPORT_SHARE * helpPlain;
    const markerSkill = weightedMean(markers.map((x) => ({ v: defendSkill(byId.get(x.id)!, true), w: x.weight })));
    const plainMarker = weightedMean(markers.map((x) => ({ v: defendSkill(byId.get(x.id)!, false), w: x.weight })));

    lanes.push({
      attackerId: entry.player.id,
      attackerSlot: entry.slot.position,
      markers,
      supporters,
      markerIds: markers.map((x) => x.id),
      weight,
      attackerSkill,
      markerSkill,
      pWin: sigmoid((attackerSkill - markerSkill) / m.SCALE),
      plainAttacker,
      plainMarker,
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
