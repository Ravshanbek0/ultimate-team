import { create } from "zustand";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import type { Player, Squad } from "../engine/types";
import { DEFAULT_FORMATION, FORMATIONS, type FormationName, type FormationSlot } from "../engine/formations";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];

const PLAYERS_BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

export function getPlayer(playerId: string): Player | undefined {
  return PLAYERS_BY_ID.get(playerId);
}

export function getSquadPlayers(squad: Squad): Player[] {
  return squad.playerIds.map((id) => PLAYERS_BY_ID.get(id)).filter((p): p is Player => p !== undefined);
}

export interface CurrentSpin {
  squad: Squad;
  slot: FormationSlot;
}

interface DraftState {
  formation: FormationName;
  slots: FormationSlot[];
  assignments: Record<string, string | null>;
  currentSpin: CurrentSpin | null;
  freeRespinsLeft: number;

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

function randomSquad(): Squad {
  return SQUADS[Math.floor(Math.random() * SQUADS.length)];
}

function randomSpin(slots: FormationSlot[], assignments: Record<string, string | null>): CurrentSpin | null {
  const emptySlots = slots.filter((s) => !assignments[s.id]);
  if (emptySlots.length === 0) return null;
  const slot = emptySlots[Math.floor(Math.random() * emptySlots.length)];
  return { squad: randomSquad(), slot };
}

export const useDraftStore = create<DraftState>((set, get) => ({
  formation: DEFAULT_FORMATION,
  slots: FORMATIONS[DEFAULT_FORMATION],
  assignments: emptyAssignments(FORMATIONS[DEFAULT_FORMATION]),
  currentSpin: null,
  freeRespinsLeft: 1,

  setFormation: (formation) => {
    const slots = FORMATIONS[formation];
    set({
      formation,
      slots,
      assignments: emptyAssignments(slots),
      currentSpin: null,
      freeRespinsLeft: 1,
    });
  },

  spin: () => {
    const { slots, assignments } = get();
    set({ currentSpin: randomSpin(slots, assignments) });
  },

  respin: () => {
    const { freeRespinsLeft, currentSpin, slots, assignments } = get();
    if (freeRespinsLeft <= 0 || !currentSpin) return;
    set({
      currentSpin: randomSpin(slots, assignments),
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
    });
  },
}));

export function isDraftComplete(assignments: Record<string, string | null>): boolean {
  return Object.values(assignments).every((v) => v !== null);
}

export { PLAYERS, SQUADS };
