/**
 * The real FIFA World Cup 2026 knockout bracket (match numbers 73-104), expressed as data.
 *
 * Round of 32 pairings are fixed by group position (e.g. match 73 is runner-up of group A vs
 * runner-up of group B). Eight of the sixteen ties also feature one of the eight best third-placed
 * teams; which group's third-placed team goes where depends on which eight groups they came from.
 * Every one of those slots may only take a team from a short list of groups (`thirdFrom`).
 */
export type KnockoutRound = "r32" | "r16" | "qf" | "sf" | "thirdPlace" | "final";

export type SlotRef =
  | { type: "group"; position: 1 | 2; group: string }
  /** One of the eight best third-placed teams, chosen by `assignThirdPlaceSlots`. */
  | { type: "third" }
  | { type: "winner"; match: number }
  | { type: "loser"; match: number };

export interface BracketMatch {
  number: number;
  round: KnockoutRound;
  a: SlotRef;
  b: SlotRef;
  /** For ties containing a best-third team: the groups that slot may legally take one from. */
  thirdFrom?: string[];
}

const g = (position: 1 | 2, group: string): SlotRef => ({ type: "group", position, group });
const w = (match: number): SlotRef => ({ type: "winner", match });
const l = (match: number): SlotRef => ({ type: "loser", match });
const third = (from: string): { b: SlotRef; thirdFrom: string[] } => ({ b: { type: "third" }, thirdFrom: from.split("") });

/** All 32 knockout matches in the order they are played (a round never depends on a later one). */
export const BRACKET: BracketMatch[] = [
  // Round of 32
  { number: 73, round: "r32", a: g(2, "A"), b: g(2, "B") },
  { number: 74, round: "r32", a: g(1, "E"), ...third("ABCDF") },
  { number: 75, round: "r32", a: g(1, "F"), b: g(2, "C") },
  { number: 76, round: "r32", a: g(1, "C"), b: g(2, "F") },
  { number: 77, round: "r32", a: g(1, "I"), ...third("CDFGH") },
  { number: 78, round: "r32", a: g(2, "E"), b: g(2, "I") },
  { number: 79, round: "r32", a: g(1, "A"), ...third("CEFHI") },
  { number: 80, round: "r32", a: g(1, "L"), ...third("EHIJK") },
  { number: 81, round: "r32", a: g(1, "D"), ...third("BEFIJ") },
  { number: 82, round: "r32", a: g(1, "G"), ...third("AEHIJ") },
  { number: 83, round: "r32", a: g(2, "K"), b: g(2, "L") },
  { number: 84, round: "r32", a: g(1, "H"), b: g(2, "J") },
  { number: 85, round: "r32", a: g(1, "B"), ...third("EFGIJ") },
  { number: 86, round: "r32", a: g(1, "J"), b: g(2, "H") },
  { number: 87, round: "r32", a: g(1, "K"), ...third("DEIJL") },
  { number: 88, round: "r32", a: g(2, "D"), b: g(2, "G") },
  // Round of 16
  { number: 89, round: "r16", a: w(74), b: w(77) },
  { number: 90, round: "r16", a: w(73), b: w(75) },
  { number: 91, round: "r16", a: w(76), b: w(78) },
  { number: 92, round: "r16", a: w(79), b: w(80) },
  { number: 93, round: "r16", a: w(83), b: w(84) },
  { number: 94, round: "r16", a: w(81), b: w(82) },
  { number: 95, round: "r16", a: w(86), b: w(88) },
  { number: 96, round: "r16", a: w(85), b: w(87) },
  // Quarter-finals
  { number: 97, round: "qf", a: w(89), b: w(90) },
  { number: 98, round: "qf", a: w(93), b: w(94) },
  { number: 99, round: "qf", a: w(91), b: w(92) },
  { number: 100, round: "qf", a: w(95), b: w(96) },
  // Semi-finals, third-place match, final
  { number: 101, round: "sf", a: w(97), b: w(98) },
  { number: 102, round: "sf", a: w(99), b: w(100) },
  { number: 103, round: "thirdPlace", a: l(101), b: l(102) },
  { number: 104, round: "final", a: w(101), b: w(102) },
];

const THIRD_SLOTS = BRACKET.filter((m) => m.thirdFrom);

export interface ThirdAssignment {
  /** Match number -> the group whose third-placed team plays there. */
  byMatch: Map<number, string>;
  /** `false` if no assignment respecting every slot's allowed groups exists (never for real input). */
  exact: boolean;
}

/**
 * Places the eight qualified third-placed teams (given by their group letters) into the eight
 * third-place slots so that each slot only receives a group it is allowed to take. This is a small
 * bipartite matching, solved by backtracking in a fixed order, so it is deterministic.
 *
 * FIFA publishes one specific assignment per combination of qualifying groups (its Annex C table of
 * 495 rows). Where several assignments satisfy the slot constraints, this returns the first valid one
 * in a fixed order, which may differ from FIFA's published row; every constraint FIFA's table obeys is
 * obeyed here, but the exact table is not reproduced.
 */
export function assignThirdPlaceSlots(qualifiedGroups: string[]): ThirdAssignment {
  const groups = [...qualifiedGroups].sort();
  const byMatch = new Map<number, string>();
  const used = new Set<string>();

  const solve = (index: number): boolean => {
    if (index === THIRD_SLOTS.length) return true;
    const slot = THIRD_SLOTS[index];
    for (const group of groups) {
      if (used.has(group) || !slot.thirdFrom!.includes(group)) continue;
      used.add(group);
      byMatch.set(slot.number, group);
      if (solve(index + 1)) return true;
      used.delete(group);
      byMatch.delete(slot.number);
    }
    return false;
  };

  if (solve(0)) return { byMatch, exact: true };

  // Defensive fallback so a simulation never crashes: fill slots with whatever groups are left.
  byMatch.clear();
  const leftover = [...groups];
  for (const slot of THIRD_SLOTS) {
    const fit = leftover.findIndex((group) => slot.thirdFrom!.includes(group));
    const pick = fit >= 0 ? fit : 0;
    const [group] = leftover.splice(pick, 1);
    if (group !== undefined) byMatch.set(slot.number, group);
  }
  return { byMatch, exact: false };
}
