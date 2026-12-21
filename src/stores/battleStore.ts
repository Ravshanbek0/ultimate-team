import { create } from "zustand";
import playersData from "../data/players.json";
import type { Player } from "../engine/types";
import type { FormationName } from "../engine/formations";
import {
  autoFillRemaining,
  createAuction,
  passLot,
  placeBid,
  replayAuctionEvents,
  type AuctionErrorCode,
  type AuctionEvent,
  type AuctionSide,
  type AuctionState,
} from "../engine/auction";
import { computeTeamStrength, type XIEntry } from "../engine/strength";
import { simulateMatch } from "../engine/match";
import { mulberry32, hashSeed } from "../engine/rng";
import { ensureSignedIn } from "../firebase/auth";
import {
  createRoom,
  joinRoomByCode,
  sideForUid,
  setRoomStatus,
  subscribeToAuctionEvents,
  subscribeToRoom,
  submitAuctionEvent,
  writeFinalTeam,
  writeResultHash,
  type JoinRoomError,
  type Room,
  type RoomAuctionEvent,
  type RoomWithId,
} from "../firebase/rooms";

const PLAYERS = playersData as Player[];
const PLAYERS_BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

/** Only a client's own locally-replayed state is authoritative for it; see engine/auction.ts's `replayAuctionEvents`. */
function deriveAuctionState(room: Room, events: RoomAuctionEvent[]): AuctionState | null {
  if (typeof room.createdAt !== "number") return null; // createdAt not yet resolved from serverTimestamp()

  const hostFormation = room.players[room.hostUid]?.formation;
  if (!hostFormation) return null;

  const rng = mulberry32(room.seed);
  const initial = createAuction(rng, PLAYERS, PLAYERS_BY_ID, hostFormation, room.budgetM, room.createdAt);

  const resolvedEvents: AuctionEvent[] = events
    .filter((e): e is RoomAuctionEvent & { at: number } => typeof e.at === "number")
    .map((e) => ({ uid: e.uid, side: e.side, type: e.type, slotId: e.slotId, amount: e.amount, at: e.at }));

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

  init: () => Promise<void>;
  hostRoom: (name: string, formation: FormationName, budgetM: number) => Promise<string>;
  joinRoom: (name: string, code: string) => Promise<boolean>;
  leaveRoom: () => void;
  bid: (slotId: string, amount: number) => void;
  pass: () => void;
  tickIfExpired: () => void;
  revealMatch: () => void;
}

let unsubRoom: (() => void) | null = null;
let unsubEvents: (() => void) | null = null;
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

  init: async () => {
    const user = await ensureSignedIn();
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
    set({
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

    const strengthA = computeTeamStrength(xiA);
    const strengthB = computeTeamStrength(xiB);
    const rng = mulberry32(room.seed + 1); // independent of the auction's own lot-shuffle rng stream
    const result = simulateMatch(rng, strengthA, strengthB, false, false);
    const myGoals = mySide === "A" ? result.goalsA : result.goalsB;
    const opponentGoals = mySide === "A" ? result.goalsB : result.goalsA;

    const hash = hashSeed(`${room.seed}:${myGoals}:${opponentGoals}`).toString(16);
    set({ myResult: { myGoals, opponentGoals, hash } });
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
  set({ room, mySide, auctionState });

  if (auctionState && auctionState.status === "complete") {
    const finalState = autoFillRemaining(auctionState, PLAYERS);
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

function attachRoom(
  roomId: string,
  set: (partial: Partial<BattleState>) => void,
  get: () => BattleState,
): void {
  set({ roomId });

  unsubRoom = subscribeToRoom(roomId, (room) => {
    if (!room) {
      set({ room: null });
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
