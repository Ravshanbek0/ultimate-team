import { create } from "zustand";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import type { Player, Squad } from "../engine/types";
import { DEFAULT_FORMATION, FORMATIONS, type FormationName, type FormationSlot } from "../engine/formations";
import { buildSquadTierPools, nextNoEliteStreak, pickSquadWithOffer, rollSpinTier, type Tier } from "../engine/draftTiers";
import { POSITION_PENALTY } from "../engine/config";
import { positionPenalty } from "../engine/strength";
import type { RNG } from "../engine/rng";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];

const PLAYERS_BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

/** Not seeded: draft mode is solo, so each spin can freely use the platform RNG. */
const rng: RNG = () => Math.random();

const SQUAD_TIER_POOLS = buildSquadTierPools(SQUADS, PLAYERS_BY_ID);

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
  formation: FormationName;
  slots: FormationSlot[];
  assignments: Record<string, string | null>;
  currentSpin: CurrentSpin | null;
  freeRespinsLeft: number;
  noEliteStreak: number;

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
  slots: FormationSlot[],
  assignments: Record<string, string | null>,
  noEliteStreak: number,
): { spin: CurrentSpin | null; noEliteStreak: number } {
  const emptySlots = slots.filter((s) => !assignments[s.id]);
  if (emptySlots.length === 0) return { spin: null, noEliteStreak };
  const slot = emptySlots[Math.floor(rng() * emptySlots.length)];
  const tier = rollSpinTier(rng, noEliteStreak);
  const usedIds = new Set(Object.values(assignments).filter((v): v is string => v !== null));
  const squad = pickSquadWithOffer(rng, SQUAD_TIER_POOLS, tier, (candidate) =>
    getSquadPlayers(candidate).some(
      (p) => !usedIds.has(p.id) && positionPenalty(slot.position, p.positions) >= POSITION_PENALTY.SAME_LINE,
    ),
  );
  return { spin: { squad, slot, tier }, noEliteStreak: nextNoEliteStreak(noEliteStreak, tier) };
}

export const useDraftStore = create<DraftState>((set, get) => ({
  formation: DEFAULT_FORMATION,
  slots: FORMATIONS[DEFAULT_FORMATION],
  assignments: emptyAssignments(FORMATIONS[DEFAULT_FORMATION]),
  currentSpin: null,
  freeRespinsLeft: 1,
  noEliteStreak: 0,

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
    const { slots, assignments, noEliteStreak } = get();
    const result = rollSpin(slots, assignments, noEliteStreak);
    set({ currentSpin: result.spin, noEliteStreak: result.noEliteStreak });
  },

  respin: () => {
    const { freeRespinsLeft, currentSpin, slots, assignments, noEliteStreak } = get();
    if (freeRespinsLeft <= 0 || !currentSpin) return;
    const result = rollSpin(slots, assignments, noEliteStreak);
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

export { PLAYERS, SQUADS };
