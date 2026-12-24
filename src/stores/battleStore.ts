import { create } from "zustand";
import playersData from "../data/players.json";
import type { Player } from "../engine/types";
import type { FormationName } from "../engine/formations";
import {
  autoFillRemaining,
  auctionPool,
  createAuction,
  passLot,
  placeBid,
  replayAuctionEvents,
  type AuctionErrorCode,
  type AuctionEvent,
  type AuctionSide,
  type AuctionState,
} from "../engine/auction";
import type { XIEntry } from "../engine/strength";
import { simulateDuel, type DuelReport } from "../engine/duel";
import { mulberry32, hashSeed } from "../engine/rng";
import { getCurrentUser, signInWithEmail, signUpWithEmail, subscribeToAuthUser } from "../firebase/auth";
import {
  createRoom,
  forfeitRoom,
  joinRoomByCode,
  sideForUid,
  setRoomStatus,
  subscribeToAuctionEvents,
  subscribeToRoom,
  submitAuctionEvent,
  writeFinalTeam,
  rejoinRoom,
  writeResultHash,
  type JoinRoomError,
  type Room,
  type RoomAuctionEvent,
  type RoomWithId,
} from "../firebase/rooms";

const PLAYERS = playersData as Player[];
const PLAYERS_BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));
/** Lots (and auto-fill picks) come only from well-known, high-rated players. */
const AUCTION_PLAYERS = auctionPool(PLAYERS);

const SAVED_ROOM_KEY = "ultimate-xi.activeRoom";

/** The room this browser was last in, remembered so a page reload can put the player back in it. */
function loadActiveRoom(): string | null {
  try {
    return localStorage.getItem(SAVED_ROOM_KEY);
  } catch {
    return null; // storage unavailable (private mode, tests): resuming is simply not offered
  }
}

function saveActiveRoom(roomId: string): void {
  try {
    localStorage.setItem(SAVED_ROOM_KEY, roomId);
  } catch {
    /* ignore: resuming after a reload just won't work */
  }
}

function clearActiveRoom(): void {
  try {
    localStorage.removeItem(SAVED_ROOM_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * The hash both clients write for the match result. It uses the canonical side-A / side-B goals,
 * never "my goals / their goals": built from each player's own point of view the two strings are
 * mirror images, so the hashes of an honest pair differed in every non-drawn match and each game
 * was wrongly voided.
 */
export function matchResultHash(seed: number, goalsA: number, goalsB: number): string {
  return hashSeed(`${seed}:${goalsA}:${goalsB}`).toString(16);
}

/** Section 6: "If a player is offline > 30s during building/playing, the other player wins by forfeit." */
const FORFEIT_TIMEOUT_MS = 30_000;

/**
 * Only a client's own locally-replayed state is authoritative for it; see engine/auction.ts's
 * `replayAuctionEvents`. `side` is never trusted from the stored event -- it's re-derived here
 * from `uid` + room membership on every replay, so a forged event (e.g. a dishonest "B" writing
 * `{uid: theirOwnUid, side: "A"}` to bid away the host's budget or fill the host's slots) is
 * corrected back to the writer's true side rather than applied as an attack on the other side.
 * The database rules add the same check at write time (defense in depth); this is the check that
 * actually matters, since every client, including the cheater's own, runs this same replay.
 */
export function deriveAuctionState(room: Room, events: RoomAuctionEvent[]): AuctionState | null {
  if (typeof room.createdAt !== "number") return null; // createdAt not yet resolved from serverTimestamp()

  const hostFormation = room.players[room.hostUid]?.formation;
  if (!hostFormation) return null;

  const rng = mulberry32(room.seed);
  const initial = createAuction(rng, AUCTION_PLAYERS, PLAYERS_BY_ID, hostFormation, room.budgetM, room.createdAt);

  const resolvedEvents: AuctionEvent[] = [];
  for (const e of events) {
    if (typeof e.at !== "number") continue; // serverTimestamp() placeholder not yet resolved
    const side = sideForUid(room, e.uid);
    if (!side) continue; // event from a uid that isn't (or isn't yet) a participant of this room
    resolvedEvents.push({ uid: e.uid, side, type: e.type, slotId: e.slotId, amount: e.amount, at: e.at });
  }

  return replayAuctionEvents(initial, PLAYERS_BY_ID, resolvedEvents);
}

function buildXI(state: AuctionState, side: AuctionSide): XIEntry[] {
  const entries: XIEntry[] = [];
  for (const slot of state.slots) {
    const playerId = state.sides[side].assignments[slot.id];
    const player = playerId ? PLAYERS_BY_ID.get(playerId) : undefined;
    if (player) entries.push({ slot, player });
  }
  return entries;
}

interface BattleMatchResult {
  myGoals: number;
  opponentGoals: number;
  hash: string;
  /** Who scored, assists, stats, ratings and why: identical on both clients (see engine/duel.ts). */
  report: DuelReport;
}

interface BattleState {
  uid: string | null;
  roomId: string | null;
  room: RoomWithId | null;
  mySide: AuctionSide | null;
  auctionState: AuctionState | null;
  finalState: AuctionState | null;
  myResult: BattleMatchResult | null;
  opponentHashMismatch: boolean;
  bidError: AuctionErrorCode | null;
  joinError: JoinRoomError | null;
  /** True while a room saved before a page reload is being re-entered (the Battle page waits instead of bouncing to the lobby). */
  resuming: boolean;

  init: () => void;
  signUp: (email: string, password: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  hostRoom: (name: string, formation: FormationName, budgetM: number) => Promise<string>;
  joinRoom: (name: string, code: string) => Promise<boolean>;
  leaveRoom: () => void;
  bid: (slotId: string, amount: number) => void;
  pass: () => void;
  tickIfExpired: () => void;
  checkForfeit: () => void;
  revealMatch: () => void;
}

let unsubRoom: (() => void) | null = null;
let unsubEvents: (() => void) | null = null;
let unsubAuth: (() => void) | null = null;
let latestEvents: RoomAuctionEvent[] = [];
let lastTickSubmittedAt = 0;
let finalTeamWritten = false;

function stopSubscriptions(): void {
  unsubRoom?.();
  unsubEvents?.();
  unsubRoom = null;
  unsubEvents = null;
  latestEvents = [];
  lastTickSubmittedAt = 0;
  finalTeamWritten = false;
}

export const useBattleStore = create<BattleState>((set, get) => ({
  uid: null,
  roomId: null,
  room: null,
  mySide: null,
  auctionState: null,
  finalState: null,
  myResult: null,
  opponentHashMismatch: false,
  bidError: null,
  joinError: null,
  resuming: loadActiveRoom() !== null,

  init: () => {
    // Resolve any session Firebase Auth already restored (e.g. on reload), then keep listening
    // for sign-in/out so the UI reacts to signUp/signIn below without a manual refresh. Once a
    // user is known, a room saved before the reload is re-entered.
    const existing = getCurrentUser();
    if (existing) {
      set({ uid: existing.uid });
      void resumeSavedRoom(existing.uid, set, get);
    }
    if (unsubAuth) return;
    unsubAuth = subscribeToAuthUser((user) => {
      set({ uid: user?.uid ?? null });
      if (user) void resumeSavedRoom(user.uid, set, get);
      else set({ resuming: false });
    });
  },

  signUp: async (email, password) => {
    const user = await signUpWithEmail(email, password);
    set({ uid: user.uid });
  },

  signIn: async (email, password) => {
    const user = await signInWithEmail(email, password);
    set({ uid: user.uid });
  },

  hostRoom: async (name, formation, budgetM) => {
    const uid = get().uid;
    if (!uid) throw new Error("Not signed in");
    const { roomId, code } = await createRoom(uid, name, formation, budgetM);
    get().leaveRoom();
    attachRoom(roomId, set, get);
    return code;
  },

  joinRoom: async (name, code) => {
    const uid = get().uid;
    if (!uid) throw new Error("Not signed in");
    const result = await joinRoomByCode(uid, name, code);
    if ("error" in result) {
      set({ joinError: result.error });
      return false;
    }
    get().leaveRoom();
    attachRoom(result.roomId, set, get);
    return true;
  },

  leaveRoom: () => {
    stopSubscriptions();
    clearActiveRoom();
    set({
      resuming: false,
      roomId: null,
      room: null,
      mySide: null,
      auctionState: null,
      finalState: null,
      myResult: null,
      opponentHashMismatch: false,
      bidError: null,
      joinError: null,
    });
  },

  bid: (slotId, amount) => {
    const { room, mySide, auctionState, uid } = get();
    if (!room || !mySide || !auctionState || !uid) return;
    const result = placeBid(auctionState, PLAYERS_BY_ID, mySide, slotId, amount, Date.now());
    if (!result.ok) {
      set({ bidError: result.error });
      return;
    }
    set({ bidError: null });
    void submitAuctionEvent(get().roomId!, { uid, side: mySide, type: "bid", slotId, amount });
  },

  pass: () => {
    const { room, mySide, auctionState, uid } = get();
    if (!room || !mySide || !auctionState || !uid) return;
    const result = passLot(auctionState, PLAYERS_BY_ID, mySide, Date.now());
    if (!result.ok) {
      set({ bidError: result.error });
      return;
    }
    set({ bidError: null });
    void submitAuctionEvent(get().roomId!, { uid, side: mySide, type: "pass" });
  },

  tickIfExpired: () => {
    const { auctionState, roomId, uid, mySide } = get();
    if (!auctionState || !roomId || !uid || !mySide) return;
    if (auctionState.status !== "bidding" || !auctionState.currentLot) return;
    const now = Date.now();
    if (now < auctionState.currentLot.deadlineMs) return;
    if (now - lastTickSubmittedAt < 3000) return; // debounce: avoid spamming one tick event per render
    lastTickSubmittedAt = now;
    void submitAuctionEvent(roomId, { uid, side: mySide, type: "tick" });
  },

  checkForfeit: () => {
    const { room, uid, roomId } = get();
    if (!room || !uid || !roomId) return;
    if (room.status !== "building" && room.status !== "playing") return;

    const opponentUid = Object.keys(room.players ?? {}).find((id) => id !== uid);
    if (!opponentUid) return;
    const opponent = room.players[opponentUid];
    if (!opponent || opponent.online) return;
    if (typeof opponent.offlineSince !== "number") return; // still an unresolved serverTimestamp() placeholder
    if (Date.now() - opponent.offlineSince < FORFEIT_TIMEOUT_MS) return;

    void forfeitRoom(roomId, opponentUid);
  },

  revealMatch: () => {
    const { room, finalState, uid } = get();
    if (!room || !finalState || !uid) return;
    const mySide = sideForUid(room, uid);
    if (!mySide) return;

    // Always simulate in canonical A-then-B order (never my/opponent order): the Poisson draw for
    // goalsA consumes a different number of rng() calls depending on lambda, so if the two clients
    // called this with their own side's strength first, they'd each shift the OTHER side's draw to
    // a different point in the shared rng stream and silently diverge on the opponent's score.
    const xiA = buildXI(finalState, "A");
    const xiB = buildXI(finalState, "B");
    if (xiA.length === 0 || xiB.length === 0) return;

    // The score is the same draw as before (rng seed + 1, side A then B); the rest of the report is
    // descriptive detail from a separate rng, so it can never change the result or its hash.
    const report = simulateDuel(room.seed, xiA, xiB);
    const myGoals = mySide === "A" ? report.goalsA : report.goalsB;
    const opponentGoals = mySide === "A" ? report.goalsB : report.goalsA;

    const hash = matchResultHash(room.seed, report.goalsA, report.goalsB);
    set({ myResult: { myGoals, opponentGoals, hash, report } });
    void writeResultHash(get().roomId!, uid, hash);
  },
}));

/** Recomputes everything derived from the latest known room + event log, and applies it to the store. */
function recomputeAndApply(
  roomId: string,
  room: RoomWithId,
  set: (partial: Partial<BattleState>) => void,
  get: () => BattleState,
): void {
  const uid = get().uid;
  const mySide = uid ? sideForUid(room, uid) : null;

  const auctionState = deriveAuctionState(room, latestEvents);
  set({ room, mySide, auctionState, resuming: false });

  if (auctionState && auctionState.status === "complete" && room.status !== "abandoned") {
    const finalState = autoFillRemaining(auctionState, AUCTION_PLAYERS);
    set({ finalState });

    if (!finalTeamWritten && mySide && uid) {
      finalTeamWritten = true;
      void writeFinalTeam(roomId, uid, finalState.sides[mySide].assignments);
      void setRoomStatus(roomId, "playing");
    }
  }

  // Client-side result-integrity check (section 6): if both sides have reported a hash
  // and they don't match, flag it instead of trusting either client's reported score.
  const hashes = Object.values(room.players ?? {})
    .map((p) => p.resultHash)
    .filter((h): h is string => Boolean(h));
  if (hashes.length === 2) {
    set({ opponentHashMismatch: hashes[0] !== hashes[1] });
  }
}

let resumeInFlight = false;

async function resumeSavedRoom(
  uid: string,
  set: (partial: Partial<BattleState>) => void,
  get: () => BattleState,
): Promise<void> {
  const savedId = loadActiveRoom();
  if (!savedId) {
    set({ resuming: false });
    return;
  }
  if (get().roomId || resumeInFlight) return;
  resumeInFlight = true;
  try {
    if (await rejoinRoom(uid, savedId)) {
      attachRoom(savedId, set, get); // `resuming` is cleared by the first room snapshot
      return;
    }
    clearActiveRoom(); // the room is gone, over, or not ours
    set({ resuming: false });
  } catch {
    set({ resuming: false }); // network problem: keep the saved room for the next load
  } finally {
    resumeInFlight = false;
  }
}

function attachRoom(
  roomId: string,
  set: (partial: Partial<BattleState>) => void,
  get: () => BattleState,
): void {
  set({ roomId });
  saveActiveRoom(roomId);

  unsubRoom = subscribeToRoom(roomId, (room) => {
    if (!room) {
      set({ room: null, resuming: false });
      return;
    }
    recomputeAndApply(roomId, room, set, get);
  });

  unsubEvents = subscribeToAuctionEvents(roomId, (events) => {
    latestEvents = events;
    const room = get().room;
    if (!room) return;
    recomputeAndApply(roomId, room, set, get);
  });
}
