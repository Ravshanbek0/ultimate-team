import type { Player, Position } from "./types";
import type { FormationSlot } from "./formations";
import { ATTACK_WEIGHTS, DEFENSE_WEIGHTS, POSITION_LINES, POSITION_PENALTY } from "./config";
import { type RNG, weightedPick } from "./rng";

export interface XIEntry {
  slot: FormationSlot;
  player: Player;
}

export interface TeamStrength {
  attack: number;
  defense: number;
  /** The starting goalkeeper's own `gk` rating, used for penalty-shootout odds. */
  gk: number;
}

export function positionPenalty(assigned: Position, natural: Position[]): number {
  if (natural.includes(assigned)) return POSITION_PENALTY.NATURAL;

  const assignedIsGk = assigned === "GK";
  const naturalHasGk = natural.some((p) => p === "GK");
  if (assignedIsGk || naturalHasGk) return POSITION_PENALTY.GK_MISMATCH;

  const assignedLine = POSITION_LINES[assigned];
  const sameLine = natural.some((p) => POSITION_LINES[p] === assignedLine);
  return sameLine ? POSITION_PENALTY.SAME_LINE : POSITION_PENALTY.DIFFERENT_LINE;
}

export function effectiveRating(player: Player, assigned: Position): number {
  return player.rating * positionPenalty(assigned, player.positions);
}

export function computeTeamStrength(xi: XIEntry[]): TeamStrength {
  let attackSum = 0;
  let attackWeightSum = 0;
  let defenseSum = 0;
  let defenseWeightSum = 0;
  let gk = 0;

  for (const { slot, player } of xi) {
    const penalty = positionPenalty(slot.position, player.positions);
    const attackWeight = ATTACK_WEIGHTS[slot.position];
    const defenseWeight = DEFENSE_WEIGHTS[slot.position];
    const defenseBase = slot.position === "GK" ? (player.gk ?? player.defense) : player.defense;

    attackSum += player.attack * penalty * attackWeight;
    attackWeightSum += attackWeight;
    defenseSum += defenseBase * penalty * defenseWeight;
    defenseWeightSum += defenseWeight;

    if (slot.position === "GK") gk = player.gk ?? player.defense;
  }

  return {
    attack: attackWeightSum > 0 ? attackSum / attackWeightSum : 0,
    defense: defenseWeightSum > 0 ? defenseSum / defenseWeightSum : 0,
    gk,
  };
}

/** Weighted-random scorer among outfield players, by attack rating x position attack weight. */
export function pickScorer(rng: RNG, xi: XIEntry[]): string {
  const weights = xi.map(({ slot, player }) => player.attack * ATTACK_WEIGHTS[slot.position]);
  const index = weightedPick(rng, weights);
  return xi[index].player.id;
}
