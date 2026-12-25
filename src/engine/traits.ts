import traitData from "../data/playerTraits.json";
import type { Player, Position } from "./types";
import type { XIEntry } from "./strength";
import { SET_PIECE_MODEL, TRAIT_MODEL } from "./config";

/**
 * Individual abilities of a player: height, aerial threat, pace, finishing, set-piece delivery and (for a
 * goalkeeper) the share of shots on target he saves. Pure and deterministic.
 *
 * Only ~190 well-known players have an entry in `data/playerTraits.json` (height from the author's own knowledge,
 * plus tags). Everybody else is the average of his position, so nothing is invented for him. Every ability here is a
 * deviation from that position norm: a team of unlisted players gets exactly zero adjustment (see `traitAdjustment`).
 */

export type TraitTag =
  | "pace"
  | "finisher"
  | "aerial"
  | "stopper"
  | "setpiece"
  | "dribbler"
  | "lockdown"
  | "ballwinner"
  | "creator"
  | "leader"
  | "alpha"
  | "hothead";

interface TraitEntry {
  h?: number;
  t?: TraitTag[];
}

const TABLE = traitData as unknown as Record<string, TraitEntry>;

export interface PlayerTraits {
  heightCm: number;
  /** Aerial threat as a deviation from the position norm (about -30..+42; 0 = a normal player of his position). */
  aerial: number;
  pace: number;
  finishing: number;
  setPiece: boolean;
  /** Deviation points of a shot-stopping goalkeeper (0 for everybody else). */
  stopper: number;
  /** Only meaningful for a goalkeeper: the share of shots on target he saves. */
  saveRate: number;
  /** Beats his marker one against one. */
  dribbler: boolean;
  /** A strong one-against-one defender (full-backs and centre-backs who stay with the winger or striker). */
  lockdown: boolean;
  /** Wins the ball in midfield. */
  ballwinner: boolean;
  /** Plays the passes that make chances. */
  creator: boolean;
  /** Captain-type: organises and calms the team. */
  leader: boolean;
  /** Wants the ball to feet and the same space as other stars. */
  alpha: boolean;
  /** Card-prone. */
  hothead: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function traitsOf(player: Player): PlayerTraits {
  const m = TRAIT_MODEL;
  const entry = TABLE[player.name];
  const tags = entry?.t ?? [];
  const norm = m.NORM_HEIGHT[player.positions[0] ?? "CM"];
  const heightCm = entry?.h ?? norm;
  const aerial = clamp((heightCm - norm) * m.AERIAL_PER_CM, -m.AERIAL_CAP, m.AERIAL_CAP) + (tags.includes("aerial") ? m.AERIAL_TAG : 0);
  const gk = player.gk ?? 0;
  const saveRate = clamp(m.SAVE_BASE + (gk - 75) * m.SAVE_PER_GK + (tags.includes("stopper") ? m.SAVE_STOPPER_TAG : 0), m.SAVE_MIN, m.SAVE_MAX);
  return {
    heightCm,
    aerial,
    pace: tags.includes("pace") ? m.PACE_TAG : 0,
    finishing: tags.includes("finisher") ? m.FINISHER_TAG : 0,
    setPiece: tags.includes("setpiece"),
    stopper: tags.includes("stopper") ? m.STOPPER_TAG : 0,
    saveRate,
    dribbler: tags.includes("dribbler"),
    lockdown: tags.includes("lockdown"),
    ballwinner: tags.includes("ballwinner"),
    creator: tags.includes("creator"),
    leader: tags.includes("leader"),
    alpha: tags.includes("alpha"),
    hothead: tags.includes("hothead"),
  };
}

/**
 * Two players who really play together: the same national team, or the same club (both known). They have trained and
 * played side by side, so the "two ball-dominant stars get in each other's way" rule never applies to such a pair.
 */
export function playTogether(a: Player, b: Player): boolean {
  return a.nation === b.nation || (a.club !== undefined && a.club === b.club);
}

function weightedDeviation(xi: XIEntry[], weights: Record<Position, number>, pick: (t: PlayerTraits) => number): number {
  let sum = 0;
  let total = 0;
  for (const { slot, player } of xi) {
    const w = weights[slot.position];
    sum += w * pick(traitsOf(player));
    total += w;
  }
  return total > 0 ? sum / total : 0;
}

/** Aerial strength of a team going forward (corners, crosses): strikers and centre-backs count most. */
export function aerialAttack(xi: XIEntry[]): number {
  return weightedDeviation(xi, TRAIT_MODEL.AERIAL_ATTACK_WEIGHTS, (t) => t.aerial);
}

/** Aerial strength of a team defending: centre-backs and the goalkeeper count most. */
export function aerialDefense(xi: XIEntry[]): number {
  return weightedDeviation(xi, TRAIT_MODEL.AERIAL_DEFENSE_WEIGHTS, (t) => t.aerial);
}

const capTeam = (v: number) => clamp(v, -TRAIT_MODEL.TEAM_CAP, TRAIT_MODEL.TEAM_CAP);

/**
 * Small adjustment (in rating points, capped) added to a team's attack and defence from its players' abilities:
 * finishers, pace in attack, aerial threat on corners and crosses, pace and aerial cover in defence, and a
 * shot-stopping keeper. Zero for a team of players without an entry. The opponent's matching quality is captured by
 * the usual `attack - opponent defence` gap in the expected-goals formula.
 */
export function traitAdjustment(xi: XIEntry[]): { attack: number; defense: number } {
  const m = TRAIT_MODEL;
  const attackW = { GK: 0, RB: 0.25, CB: 0.1, LB: 0.25, CDM: 0.3, CM: 0.5, CAM: 0.8, RW: 0.9, LW: 0.9, ST: 1 } as Record<Position, number>;
  const defenseW = { GK: 0, RB: 0.8, CB: 1, LB: 0.8, CDM: 0.7, CM: 0.4, CAM: 0.1, RW: 0.1, LW: 0.1, ST: 0.1 } as Record<Position, number>;
  const attack =
    m.FINISH_ATTACK * weightedDeviation(xi, attackW, (t) => t.finishing) +
    m.PACE_ATTACK * weightedDeviation(xi, attackW, (t) => t.pace) +
    m.AERIAL_ATTACK * aerialAttack(xi);
  const keeper = xi.find(({ slot }) => slot.position === "GK");
  const defense =
    m.PACE_DEFENSE * weightedDeviation(xi, defenseW, (t) => t.pace) +
    m.AERIAL_DEFENSE * aerialDefense(xi) +
    m.KEEPER_DEFENSE * (keeper ? traitsOf(keeper.player).stopper : 0);
  return { attack: capTeam(attack), defense: capTeam(defense) };
}

/** Relative weight of a player as the finisher of an open-play chance (position x attack, boosted by finishing and pace). */
export function finisherWeight(entry: XIEntry, positionWeight: number): number {
  const t = traitsOf(entry.player);
  return (
    entry.player.attack *
    positionWeight *
    Math.exp(t.finishing / SET_PIECE_MODEL.FINISH_SCALE) *
    (1 + t.pace / SET_PIECE_MODEL.PACE_SCALE) *
    (t.dribbler ? 1.15 : 1)
  );
}

/** Relative weight of a player as the header scorer of a corner or cross: position x exp(aerial). */
export function headerWeight(entry: XIEntry): number {
  const w = SET_PIECE_MODEL.HEADER_POSITION_WEIGHTS[entry.slot.position];
  return w * Math.exp(traitsOf(entry.player).aerial / SET_PIECE_MODEL.AERIAL_SCALE) + 0.001;
}
