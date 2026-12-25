import { create } from "zustand";
import { BUDGET_DEFAULT_M } from "../engine/config";
import { priceFor } from "../engine/pricing";
import { DEFAULT_FORMATION, FORMATIONS, type FormationName, type FormationSlot } from "../engine/formations";
import { getPlayer } from "./draftStore";
import { isRecord, readSaved, writeSaved } from "./persist";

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
  /** Re-forms a bought XI: another formation and/or players moved between slots (nobody is added or removed). */
  setLineup: (formation: FormationName, assignments: Record<string, string | null>) => void;
  selectSlot: (slotId: string) => void;
  clearSlot: (slotId: string) => void;
  buyPlayer: (playerId: string) => void;
  resetBudget: () => void;
}

const SAVE_KEY = "ultimate-xi.budget.v1";

/** A squad being bought, as saved in localStorage; the budget itself is not saved (it is always the current default). */
function loadSavedBudget(): Pick<BudgetState, "formation" | "slots" | "assignments" | "activeSlotId"> | null {
  const raw = readSaved(SAVE_KEY);
  if (!isRecord(raw) || typeof raw.formation !== "string" || !(raw.formation in FORMATIONS) || !isRecord(raw.assignments)) return null;
  const formation = raw.formation as FormationName;
  const slots = FORMATIONS[formation];
  const assignments = emptyAssignments(slots);
  for (const slot of slots) {
    const id = raw.assignments[slot.id];
    if (typeof id === "string" && getPlayer(id)) assignments[slot.id] = id;
  }
  const active = typeof raw.activeSlotId === "string" && slots.some((x) => x.id === raw.activeSlotId) ? raw.activeSlotId : null;
  return { formation, slots, assignments, activeSlotId: active };
}

export const useBudgetStore = create<BudgetState>((set, get) => ({
  formation: DEFAULT_FORMATION,
  slots: FORMATIONS[DEFAULT_FORMATION],
  assignments: emptyAssignments(FORMATIONS[DEFAULT_FORMATION]),
  activeSlotId: null,
  budgetTotalM: BUDGET_DEFAULT_M,
  ...loadSavedBudget(),

  setFormation: (formation) => {
    const slots = FORMATIONS[formation];
    set({
      formation,
      slots,
      assignments: emptyAssignments(slots),
      activeSlotId: null,
    });
  },

  setLineup: (formation, assignments) => {
    const slots = FORMATIONS[formation];
    set({ formation, slots, assignments: { ...emptyAssignments(slots), ...assignments }, activeSlotId: null });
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

useBudgetStore.subscribe((s) => {
  writeSaved(SAVE_KEY, { formation: s.formation, assignments: s.assignments, activeSlotId: s.activeSlotId });
});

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
