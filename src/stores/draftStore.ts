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
import { isRecord, readSaved, writeSaved } from "./persist";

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
  /** Re-forms a finished XI: another formation and/or players moved between slots (nobody is added or removed). */
  setLineup: (formation: FormationName, assignments: Record<string, string | null>) => void;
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

const SAVE_KEY = "ultimate-xi.draft.v1";
const TIERS: Tier[] = ["ELITE", "GOLD", "SILVER", "BRONZE"];

/** A draft in progress, as saved in localStorage (the spun squad and slot are saved by id). */
interface SavedDraft {
  competition: Competition;
  formation: FormationName;
  assignments: Record<string, string | null>;
  spin: { squadId: string; slotId: string; tier: Tier } | null;
  freeRespinsLeft: number;
  noEliteStreak: number;
}

/** Reads the saved draft back, ignoring anything that does not fit the current data (then the draft starts fresh). */
function loadSavedDraft(): Pick<DraftState, "competition" | "formation" | "slots" | "assignments" | "currentSpin" | "freeRespinsLeft" | "noEliteStreak"> | null {
  const raw = readSaved(SAVE_KEY);
  if (!isRecord(raw)) return null;
  const competition = raw.competition === "ucl" ? "ucl" : raw.competition === "worldcup" ? "worldcup" : null;
  const formation = typeof raw.formation === "string" && raw.formation in FORMATIONS ? (raw.formation as FormationName) : null;
  if (!competition || !formation || !isRecord(raw.assignments)) return null;
  const slots = FORMATIONS[formation];
  const assignments = emptyAssignments(slots);
  for (const slot of slots) {
    const id = raw.assignments[slot.id];
    if (typeof id === "string" && PLAYERS_BY_ID.has(id)) assignments[slot.id] = id;
  }
  let currentSpin: CurrentSpin | null = null;
  const spin = raw.spin;
  if (isRecord(spin) && typeof spin.squadId === "string" && typeof spin.slotId === "string") {
    const squad = (competition === "ucl" ? UCL_SQUADS : SQUADS).find((q) => q.id === spin.squadId);
    const slot = slots.find((x) => x.id === spin.slotId);
    const tier = TIERS.find((x) => x === spin.tier);
    if (squad && slot && tier && !assignments[slot.id]) currentSpin = { squad, slot, tier };
  }
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback);
  return {
    competition,
    formation,
    slots,
    assignments,
    currentSpin,
    freeRespinsLeft: num(raw.freeRespinsLeft, 1),
    noEliteStreak: num(raw.noEliteStreak, 0),
  };
}

const savedDraft = loadSavedDraft();

export const useDraftStore = create<DraftState>((set, get) => ({
  competition: "worldcup",
  formation: DEFAULT_FORMATION,
  slots: FORMATIONS[DEFAULT_FORMATION],
  assignments: emptyAssignments(FORMATIONS[DEFAULT_FORMATION]),
  currentSpin: null,
  freeRespinsLeft: 1,
  noEliteStreak: 0,
  ...savedDraft,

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

  setLineup: (formation, assignments) => {
    const slots = FORMATIONS[formation];
    set({ formation, slots, assignments: { ...emptyAssignments(slots), ...assignments }, currentSpin: null });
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

useDraftStore.subscribe((s) => {
  const saved: SavedDraft = {
    competition: s.competition,
    formation: s.formation,
    assignments: s.assignments,
    spin: s.currentSpin ? { squadId: s.currentSpin.squad.id, slotId: s.currentSpin.slot.id, tier: s.currentSpin.tier } : null,
    freeRespinsLeft: s.freeRespinsLeft,
    noEliteStreak: s.noEliteStreak,
  };
  writeSaved(SAVE_KEY, saved);
});

/** The assignments of a finished XI, keyed by slot id. */
export function assignmentsOfXi(xi: { slot: { id: string }; player: { id: string } }[]): Record<string, string | null> {
  return Object.fromEntries(xi.map((e) => [e.slot.id, e.player.id]));
}

export function isDraftComplete(assignments: Record<string, string | null>): boolean {
  return Object.values(assignments).every((v) => v !== null);
}

export { PLAYERS, SQUADS, UCL_PLAYERS, UCL_SQUADS };
