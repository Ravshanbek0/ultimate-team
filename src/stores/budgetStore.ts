import { create } from "zustand";
import { BUDGET_DEFAULT_M } from "../engine/config";
import { priceFor } from "../engine/pricing";
import { DEFAULT_FORMATION, FORMATIONS, type FormationName, type FormationSlot } from "../engine/formations";
import { getPlayer } from "./draftStore";

function emptyAssignments(slots: FormationSlot[]): Record<string, string | null> {
  return Object.fromEntries(slots.map((s) => [s.id, null]));
}

interface BudgetState {
  formation: FormationName;
  slots: FormationSlot[];
  assignments: Record<string, string | null>;
  activeSlotId: string | null;
  budgetTotalM: number;

  setFormation: (formation: FormationName) => void;
  selectSlot: (slotId: string) => void;
  clearSlot: (slotId: string) => void;
  buyPlayer: (playerId: string) => void;
  resetBudget: () => void;
}

export const useBudgetStore = create<BudgetState>((set, get) => ({
  formation: DEFAULT_FORMATION,
  slots: FORMATIONS[DEFAULT_FORMATION],
  assignments: emptyAssignments(FORMATIONS[DEFAULT_FORMATION]),
  activeSlotId: null,
  budgetTotalM: BUDGET_DEFAULT_M,

  setFormation: (formation) => {
    const slots = FORMATIONS[formation];
    set({
      formation,
      slots,
      assignments: emptyAssignments(slots),
      activeSlotId: null,
    });
  },

  selectSlot: (slotId) => {
    set({ activeSlotId: slotId });
  },

  clearSlot: (slotId) => {
    set((state) => ({
      assignments: { ...state.assignments, [slotId]: null },
      activeSlotId: slotId,
    }));
  },

  buyPlayer: (playerId) => {
    const { activeSlotId, assignments, budgetTotalM } = get();
    if (!activeSlotId) return;
    const player = getPlayer(playerId);
    if (!player) return;
    const price = priceFor(player);
    const remaining = budgetTotalM - spentTotal(assignments);
    if (price > remaining) return;
    set({
      assignments: { ...assignments, [activeSlotId]: playerId },
      activeSlotId: null,
    });
  },

  resetBudget: () => {
    const { formation } = get();
    const slots = FORMATIONS[formation];
    set({
      slots,
      assignments: emptyAssignments(slots),
      activeSlotId: null,
    });
  },
}));

function spentTotal(assignments: Record<string, string | null>): number {
  let total = 0;
  for (const playerId of Object.values(assignments)) {
    if (!playerId) continue;
    const player = getPlayer(playerId);
    if (player) total += priceFor(player);
  }
  return total;
}

export function getBudgetSpent(assignments: Record<string, string | null>): number {
  return spentTotal(assignments);
}
