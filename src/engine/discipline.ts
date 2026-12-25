import type { RNG } from "./rng";
import { weightedPick } from "./rng";
import type { Side } from "./match";
import type { XIEntry } from "./strength";
import { DEFENSE_WEIGHTS, DISCIPLINE_MODEL, HOTHEAD_CARD_FACTOR } from "./config";
import { traitsOf } from "./traits";

/**
 * Yellow and red cards of one match. Pure and deterministic from the supplied rng.
 *
 * A player who collects a second yellow is shown a red as well and leaves the pitch; the same happens (rarely) with
 * a straight red. Players who are already booked are likelier to be booked again (foul-prone), which is what makes
 * second yellows happen at a realistic rate. A sent-off player takes no further card.
 */

export interface CardEvent {
  minute: number;
  side: Side;
  playerId: string;
  kind: "yellow" | "red";
  /** For a red: a second yellow or a straight red. */
  reason?: "second_yellow" | "straight";
}

export interface Discipline {
  cards: CardEvent[];
  yellows: Record<Side, number>;
  reds: Record<Side, number>;
}

const SIDES: Side[] = ["A", "B"];

function foulProneness(entry: XIEntry): number {
  return (DEFENSE_WEIGHTS[entry.slot.position] + 0.5) * (traitsOf(entry.player).hothead ? HOTHEAD_CARD_FACTOR : 1);
}

/**
 * `allowRed = false` is for a match that was played by hand: no card can change that result, so no player is
 * booked twice (a second yellow would otherwise have to be a red).
 */
export function generateDiscipline(rng: RNG, xi: Record<Side, XIEntry[]>, allowRed: boolean): Discipline {
  const m = DISCIPLINE_MODEL;
  const cards: CardEvent[] = [];
  const yellows: Record<Side, number> = { A: 0, B: 0 };
  const reds: Record<Side, number> = { A: 0, B: 0 };

  for (const side of SIDES) {
    const field = xi[side].filter(({ slot }) => slot.position !== "GK");
    if (field.length === 0) continue;
    const count = Math.min(m.MAX_YELLOWS, Math.floor(rng() * 3 + rng() * 2));
    // one event per card, in minute order: "y" = yellow, "r" = straight red
    const events: { minute: number; type: "y" | "r" }[] = [];
    for (let i = 0; i < count; i++) events.push({ minute: 1 + Math.floor(rng() * 90), type: "y" });
    if (allowRed && rng() < m.STRAIGHT_RED_CHANCE) events.push({ minute: 5 + Math.floor(rng() * 85), type: "r" });
    events.sort((a, b) => a.minute - b.minute);

    const booked = new Set<string>();
    const off = new Set<string>();
    for (const event of events) {
      const candidates = field.filter((e) => !off.has(e.player.id) && (allowRed || !booked.has(e.player.id) || event.type === "r"));
      if (candidates.length === 0) continue;
      const weights = candidates.map((e) => foulProneness(e) * (booked.has(e.player.id) ? m.REPEAT_WEIGHT : 1));
      const playerId = candidates[weightedPick(rng, weights)].player.id;
      if (event.type === "r") {
        cards.push({ minute: event.minute, side, playerId, kind: "red", reason: "straight" });
        off.add(playerId);
        reds[side] += 1;
        continue;
      }
      cards.push({ minute: event.minute, side, playerId, kind: "yellow" });
      yellows[side] += 1;
      if (booked.has(playerId)) {
        cards.push({ minute: event.minute, side, playerId, kind: "red", reason: "second_yellow" });
        off.add(playerId);
        reds[side] += 1;
      } else {
        booked.add(playerId);
      }
    }
  }
  return { cards, yellows, reds };
}

/**
 * Multiplier on a side's expected goals from the red cards of the match: each red costs its own team
 * `RED_OWN_LOSS` and helps the opponent `RED_OPP_GAIN`, both scaled by the share of the 90 minutes still to play.
 */
export function redCardFactor(cards: CardEvent[], side: Side): number {
  const m = DISCIPLINE_MODEL;
  let factor = 1;
  for (const card of cards) {
    if (card.kind !== "red") continue;
    const left = Math.max(0, m.MATCH_MINUTES - card.minute) / m.MATCH_MINUTES;
    factor *= card.side === side ? 1 - m.RED_OWN_LOSS * left : 1 + m.RED_OPP_GAIN * left;
  }
  return factor;
}
