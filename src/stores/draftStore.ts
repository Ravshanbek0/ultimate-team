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

export interface FreeRespins {
  team: number;
  era: number;
}

interface DraftState {
  formation: FormationName;
  slots: FormationSlot[];
  assignments: Record<string, string | null>;
  currentSquad: Squad | null;
  selectedPlayerId: string | null;
  freeRespinsLeft: FreeRespins;

  setFormation: (formation: FormationName) => void;
  spin: () => void;
  respin: (kind: "team" | "era") => void;
  selectPlayer: (playerId: string | null) => void;
  assignToSlot: (slotId: string) => void;
  clearSlot: (slotId: string) => void;
  resetDraft: () => void;
}

function emptyAssignments(slots: FormationSlot[]): Record<string, string | null> {
  return Object.fromEntries(slots.map((s) => [s.id, null]));
}

function randomSquad(exceptId?: string): Squad {
  const pool = exceptId ? SQUADS.filter((s) => s.id !== exceptId) : SQUADS;
  const choices = pool.length > 0 ? pool : SQUADS;
  return choices[Math.floor(Math.random() * choices.length)];
}

export const useDraftStore = create<DraftState>((set, get) => ({
  formation: DEFAULT_FORMATION,
  slots: FORMATIONS[DEFAULT_FORMATION],
  assignments: emptyAssignments(FORMATIONS[DEFAULT_FORMATION]),
  currentSquad: null,
  selectedPlayerId: null,
  freeRespinsLeft: { team: 1, era: 1 },

  setFormation: (formation) => {
    const slots = FORMATIONS[formation];
    set({
      formation,
      slots,
      assignments: emptyAssignments(slots),
      currentSquad: null,
      selectedPlayerId: null,
      freeRespinsLeft: { team: 1, era: 1 },
    });
  },

  spin: () => {
    set({ currentSquad: randomSquad(), selectedPlayerId: null });
  },

  respin: (kind) => {
    const { freeRespinsLeft, currentSquad } = get();
    if (freeRespinsLeft[kind] <= 0) return;
    set({
      currentSquad: randomSquad(currentSquad?.id),
      selectedPlayerId: null,
      freeRespinsLeft: { ...freeRespinsLeft, [kind]: freeRespinsLeft[kind] - 1 },
    });
  },

  selectPlayer: (playerId) => set({ selectedPlayerId: playerId }),

  assignToSlot: (slotId) => {
    const { selectedPlayerId, assignments } = get();
    if (!selectedPlayerId) return;
    set({
      assignments: { ...assignments, [slotId]: selectedPlayerId },
      currentSquad: null,
      selectedPlayerId: null,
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
      currentSquad: null,
      selectedPlayerId: null,
      freeRespinsLeft: { team: 1, era: 1 },
    });
  },
}));

export function isDraftComplete(assignments: Record<string, string | null>): boolean {
  return Object.values(assignments).every((v) => v !== null);
}

export { PLAYERS, SQUADS };
