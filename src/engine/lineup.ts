import { POSITION_LINES } from "./config";
import { FORMATIONS, type FormationName } from "./formations";
import { computeTeamStrength, effectiveRating, type XIEntry } from "./strength";
import type { Player } from "./types";

/**
 * The formation an XI is in, read from its slot ids and positions (null if it matches none of the six). 3-5-2 and
 * 5-3-2 use the same slots (they differ only in where they are drawn), so callers that know the formation should pass
 * it on instead of detecting it.
 */
export function detectFormation(xi: XIEntry[]): FormationName | null {
  for (const name of Object.keys(FORMATIONS) as FormationName[]) {
    const slots = FORMATIONS[name];
    if (slots.length !== xi.length) continue;
    if (slots.every((slot) => xi.some((e) => e.slot.id === slot.id && e.slot.position === slot.position))) return name;
  }
  return null;
}

/**
 * Two players may trade places only inside the same broad line (a defender for a defender, a midfielder for
 * a midfielder ...), the same rule the draft uses: an outfield player is never put in goal.
 */
export function canSwap(xi: XIEntry[], slotA: string, slotB: string): boolean {
  if (slotA === slotB) return false;
  const a = xi.find((e) => e.slot.id === slotA);
  const b = xi.find((e) => e.slot.id === slotB);
  if (!a || !b) return false;
  return POSITION_LINES[a.slot.position] === POSITION_LINES[b.slot.position];
}

/** The same XI with the players of two slots traded (unchanged if the swap is not allowed). */
export function swapSlots(xi: XIEntry[], slotA: string, slotB: string): XIEntry[] {
  if (!canSwap(xi, slotA, slotB)) return xi;
  const a = xi.find((e) => e.slot.id === slotA)!;
  const b = xi.find((e) => e.slot.id === slotB)!;
  return xi.map((e) => {
    if (e.slot.id === slotA) return { slot: e.slot, player: b.player };
    if (e.slot.id === slotB) return { slot: e.slot, player: a.player };
    return e;
  });
}

/**
 * Minimum-cost assignment of rows (players) to columns (slots) by the Hungarian algorithm, O(n^3).
 * `cost[i][j]` is the cost of giving player i slot j; returns the slot index for each player.
 */
function hungarian(cost: number[][]): number[] {
  const n = cost.length;
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(n + 1).fill(0);
  const p = new Array<number>(n + 1).fill(0);
  const way = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(n + 1).fill(Infinity);
    const used = new Array<boolean>(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  const result = new Array<number>(n).fill(0);
  for (let j = 1; j <= n; j++) result[p[j] - 1] = j - 1;
  return result;
}

/**
 * The best way to place these eleven players in a formation: the assignment that maximises the sum of their
 * effective ratings (rating after the position penalty). The goalkeeper's slot only ever goes to a goalkeeper
 * when the XI has one. Ties are broken by player id so the result is deterministic.
 */
export function rearrange(players: Player[], formation: FormationName): XIEntry[] {
  const slots = FORMATIONS[formation];
  if (players.length !== slots.length) return [];
  const sorted = [...players].sort((a, b) => a.id.localeCompare(b.id));
  const cost = sorted.map((player) =>
    slots.map((slot, j) => -(effectiveRating(player, slot.position) * 1000 - j * 0.001)),
  );
  const pick = hungarian(cost);
  return sorted.map((player, i) => ({ slot: slots[pick[i]], player })).sort((a, b) => slots.indexOf(a.slot) - slots.indexOf(b.slot));
}

export interface LineupPower {
  attack: number;
  defense: number;
  /** Mean effective rating of the eleven (after position penalties). */
  rating: number;
  /** Players who are not in a natural position for their slot. */
  outOfPosition: number;
}

/** A short summary of an XI's strength, used by the lineup editor to show the effect of a change. */
export function lineupPower(xi: XIEntry[]): LineupPower {
  const { attack, defense } = computeTeamStrength(xi);
  const rating = xi.reduce((sum, e) => sum + effectiveRating(e.player, e.slot.position), 0) / Math.max(1, xi.length);
  const outOfPosition = xi.filter((e) => !e.player.positions.includes(e.slot.position)).length;
  return { attack, defense, rating, outOfPosition };
}
