import numbers from "../data/shirtNumbers.json";
import uclNumbers from "../data/ucl/shirtNumbers.json";
import type { Player } from "./types";

/**
 * Shirt numbers. Every player keeps the number he wore at the 2026 World Cup (`data/shirtNumbers.json`,
 * taken from the official squad lists). In a drafted or bought XI players from different nations meet,
 * so two of them can want the same number (Ronaldo's 7 and Vinicius's 7). The player with more standing
 * keeps it; the other gets the nearest similar number (7 -> 17 -> 27 ...).
 */

/** World Cup squad numbers, plus each Champions League club's own squad numbers (the ids never clash). */
const NUMBERS: Record<string, number> = { ...(numbers as Record<string, number>), ...(uclNumbers as Record<string, number>) };

/** Global icons whose shirt number is part of their identity; they win a clash over a higher-rated but less famous player. */
const ICON_BONUS = 10;
const ICON_IDS: ReadonlySet<string> = new Set(["cristiano-ronaldo-26", "lionel-messi-26", "luka-modric-26"]);

export const MAX_SHIRT_NUMBER = 99;

/** The number the player wore at the World Cup (0 when unknown). */
export function preferredNumber(player: Pick<Player, "id">): number {
  return NUMBERS[player.id] ?? 0;
}

/** Standing used only to settle a clash: rating, plus a bonus for a few global icons. */
export function prestige(player: Pick<Player, "id" | "rating">): number {
  return player.rating + (ICON_IDS.has(player.id) ? ICON_BONUS : 0);
}

/** Free numbers close to the wanted one, nearest-looking first: +10, +20, -10, then the closest by distance. */
function alternatives(wanted: number): number[] {
  const out: number[] = [];
  const push = (n: number) => {
    if (n >= 1 && n <= MAX_SHIRT_NUMBER && !out.includes(n)) out.push(n);
  };
  for (let step = 10; step <= 90; step += 10) {
    push(wanted + step);
    push(wanted - step);
  }
  for (let d = 1; d <= MAX_SHIRT_NUMBER; d++) {
    push(wanted + d);
    push(wanted - d);
  }
  return out;
}

/**
 * Shirt number for each player of one team. Deterministic, in two passes: (1) of the players wanting
 * the same number, the one with most standing keeps it; (2) the others, again in order of standing,
 * take the nearest similar number that nobody holds or wants for himself, so a player's alternative
 * can never push another player off his own real number.
 */
export function assignShirtNumbers(players: Pick<Player, "id" | "rating">[]): Record<string, number> {
  const order = [...players].sort((a, b) => prestige(b) - prestige(a) || (a.id < b.id ? -1 : 1));
  const result: Record<string, number> = {};
  const taken = new Set<number>();
  const displaced: { id: string; wanted: number }[] = [];
  for (const p of order) {
    const wanted = preferredNumber(p) || 99;
    if (!taken.has(wanted)) {
      taken.add(wanted);
      result[p.id] = wanted;
    } else {
      displaced.push({ id: p.id, wanted });
    }
  }
  for (const { id, wanted } of displaced) {
    const pick = alternatives(wanted).find((n) => !taken.has(n)) ?? wanted;
    taken.add(pick);
    result[id] = pick;
  }
  return result;
}
