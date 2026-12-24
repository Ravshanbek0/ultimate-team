import { create } from "zustand";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import uclPlayersData from "../data/ucl/players.json";
import uclSquadsData from "../data/ucl/squads.json";
import type { Player, Squad } from "../engine/types";
import { DEFAULT_FORMATION, FORMATIONS, type FormationName, type FormationSlot } from "../engine/formations";
import {
  buildOffer,
  buildSquadTierPools,
  nextNoEliteStreak,
  pickSquadWithOffer,
  rollSpinTier,
  type SquadTierPools,
  type Tier,
} from "../engine/draftTiers";
import { UCL_SQUAD_TIER_POOL_FRACTIONS } from "../engine/config";
import type { RNG } from "../engine/rng";

/** The two things a drafted XI can be simulated in: the 2026 World Cup, or the 2026-27 Champions League. */
export type Competition = "worldcup" | "ucl";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const UCL_PLAYERS = uclPlayersData as Player[];
const UCL_SQUADS = uclSquadsData as Squad[];

/** Every player of both pools (their ids never clash), so a drafted XI can always be looked up. */
const PLAYERS_BY_ID = new Map([...PLAYERS, ...UCL_PLAYERS].map((p) => [p.id, p]));

/** Not seeded: draft mode is solo, so each spin can freely use the platform RNG. */
const rng: RNG = () => Math.random();

const SQUAD_TIER_POOLS: Record<Competition, SquadTierPools> = {
  worldcup: buildSquadTierPools(SQUADS, PLAYERS_BY_ID),
  ucl: buildSquadTierPools(UCL_SQUADS, PLAYERS_BY_ID, UCL_SQUAD_TIER_POOL_FRACTIONS),
};

export function getPlayer(playerId: string): Player | undefined {
  return PLAYERS_BY_ID.get(playerId);
}

export function getSquadPlayers(squad: Squad): Player[] {
  return squad.playerIds.map((id) => PLAYERS_BY_ID.get(id)).filter((p): p is Player => p !== undefined);
}

export interface CurrentSpin {
  squad: Squad;
  slot: FormationSlot;
  tier: Tier;
}

interface DraftState {
  competition: Competition;
  formation: FormationName;
  slots: FormationSlot[];
  assignments: Record<string, string | null>;
  currentSpin: CurrentSpin | null;
  freeRespinsLeft: number;
  noEliteStreak: number;

  /** Picks the competition for the next draft and clears the current one (the formation is kept). */
  setCompetition: (competition: Competition) => void;
  setFormation: (formation: FormationName) => void;
  spin: () => void;
  respin: () => void;
  pickPlayer: (playerId: string) => void;
  clearSlot: (slotId: string) => void;
  resetDraft: () => void;
}

function emptyAssignments(slots: FormationSlot[]): Record<string, string | null> {
  return Object.fromEntries(slots.map((s) => [s.id, null]));
}

/** Rolls a spin's tier (honoring pity), then draws a squad from that tier's strength pool. */
function rollSpin(
  competition: Competition,
  slots: FormationSlot[],
  assignments: Record<string, string | null>,
  noEliteStreak: number,
): { spin: CurrentSpin | null; noEliteStreak: number } {
  const emptySlots = slots.filter((s) => !assignments[s.id]);
  if (emptySlots.length === 0) return { spin: null, noEliteStreak };
  const slot = emptySlots[Math.floor(rng() * emptySlots.length)];
  const tier = rollSpinTier(rng, noEliteStreak);
  const usedIds = new Set(Object.values(assignments).filter((v): v is string => v !== null));
  const squad = pickSquadWithOffer(
    rng,
    SQUAD_TIER_POOLS[competition],
    tier,
    (candidate) => buildOffer(getSquadPlayers(candidate), slot.position, usedIds).length > 0,
  );
  return { spin: { squad, slot, tier }, noEliteStreak: nextNoEliteStreak(noEliteStreak, tier) };
}

export const useDraftStore = create<DraftState>((set, get) => ({
  competition: "worldcup",
  formation: DEFAULT_FORMATION,
  slots: FORMATIONS[DEFAULT_FORMATION],
  assignments: emptyAssignments(FORMATIONS[DEFAULT_FORMATION]),
  currentSpin: null,
  freeRespinsLeft: 1,
  noEliteStreak: 0,

  setCompetition: (competition) => {
    const slots = FORMATIONS[get().formation];
    set({
      competition,
      slots,
      assignments: emptyAssignments(slots),
      currentSpin: null,
      freeRespinsLeft: 1,
      noEliteStreak: 0,
    });
  },

  setFormation: (formation) => {
    const slots = FORMATIONS[formation];
    set({
      formation,
      slots,
      assignments: emptyAssignments(slots),
      currentSpin: null,
      freeRespinsLeft: 1,
      noEliteStreak: 0,
    });
  },

  spin: () => {
    const { competition, slots, assignments, noEliteStreak } = get();
    const result = rollSpin(competition, slots, assignments, noEliteStreak);
    set({ currentSpin: result.spin, noEliteStreak: result.noEliteStreak });
  },

  respin: () => {
    const { competition, freeRespinsLeft, currentSpin, slots, assignments, noEliteStreak } = get();
    if (freeRespinsLeft <= 0 || !currentSpin) return;
    const result = rollSpin(competition, slots, assignments, noEliteStreak);
    set({
      currentSpin: result.spin,
      noEliteStreak: result.noEliteStreak,
      freeRespinsLeft: freeRespinsLeft - 1,
    });
  },

  pickPlayer: (playerId) => {
    const { currentSpin, assignments } = get();
    if (!currentSpin) return;
    set({
      assignments: { ...assignments, [currentSpin.slot.id]: playerId },
      currentSpin: null,
    });
  },

  clearSlot: (slotId) => {
    set((state) => ({ assignments: { ...state.assignments, [slotId]: null } }));
  },

  resetDraft: () => {
    const { formation } = get();
    const slots = FORMATIONS[formation];
    set({
      slots,
      assignments: emptyAssignments(slots),
      currentSpin: null,
      freeRespinsLeft: 1,
      noEliteStreak: 0,
    });
  },
}));

export function isDraftComplete(assignments: Record<string, string | null>): boolean {
  return Object.values(assignments).every((v) => v !== null);
}

export { PLAYERS, SQUADS, UCL_PLAYERS, UCL_SQUADS };
