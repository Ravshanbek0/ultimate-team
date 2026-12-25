import {
  ref,
  push,
  set,
  update,
  get,
  onValue,
  query,
  orderByChild,
  equalTo,
  onDisconnect,
  serverTimestamp,
  type Unsubscribe,
} from "firebase/database";
import { getFirebaseDb } from "./app";
import type { RNG } from "../engine/rng";
import type { FormationName } from "../engine/formations";
import type { AuctionSide } from "../engine/auction";
import type { PenaltyDir } from "../engine/penalty";
import type { PlayedMatch } from "../engine/duel";

/**
 * Realtime Database battle-room logic (section 6), for the budget-duel/Auction 1v1 mode only --
 * random matchmaking (`queue/{uid}`), snake draft, Elo and the Firestore leaderboard are out of
 * scope here (no elo.ts or Firestore wiring exists yet; see CLAUDE.md section 13). Each player
 * has their own `formation` (the host picks theirs at creation, the guest when joining); the
 * Auction engine keeps a separate set of slots for each side (CLAUDE.md section 52).
 */

export type RoomStatus = "waiting" | "building" | "playing" | "finished" | "abandoned";

export interface RoomPlayer {
  name: string;
  formation: FormationName;
  team: Record<string, string | null>;
  ready: boolean;
  online: boolean;
  /** When `online` last flipped to false, via `onDisconnect`; a number once resolved. Null while online. */
  offlineSince?: number | object | null;
  resultHash?: string;
  /** Set once this player has finished watching a drawn match and is ready for the penalty shootout. */
  penaltyReady?: boolean;
  /** Simulated rooms: this player pressed "Simulate the match"; it starts for both once both have pressed. */
  simReady?: boolean;
  /** "Play it by hand" rooms: how this player's own match against the opponent's XI ended (written once, when it is over). */
  played?: { goalsFor: number; goalsAgainst: number };
  /** Live rooms, host only: the whole finished match (goals with scorers, shot counts), so the guest can build the same report. */
  playedFull?: PlayedMatch;
  /**
   * The guest only: when they joined, i.e. when the auction started (a number once the server resolves
   * it). Kept on the player's own node because the database rules let a player write only there.
   * Absent in rooms made before the overall auction clock existed.
   */
  joinedAt?: number | object;
}

/** How the final match is decided: simulated for both (default), or each player plays it by hand against the computer. */
export type MatchMode = "sim" | "play" | "live";

export interface Room {
  code: string;
  mode: "budget";
  status: RoomStatus;
  /** Shared seed for the auction's lot order and, later, the match simulation. */
  seed: number;
  budgetM: number;
  /** Absent in rooms made before this existed: treated as "sim". */
  matchMode?: MatchMode;
  hostUid: string;
  /** A number once the server resolves it; briefly a serverTimestamp() placeholder object right after creation. */
  createdAt: number | object;
  players: Record<string, RoomPlayer>;
  /** Set alongside `status: "abandoned"`: the uid whose 30s+ disconnect ended the room (section 6). */
  forfeitedBy?: string;
}

export interface RoomWithId extends Room {
  id: string;
}

export interface RoomAuctionEvent {
  uid: string;
  side: AuctionSide;
  type: "bid" | "pass" | "tick";
  slotId?: string;
  amount?: number;
  /** A number once resolved; briefly a serverTimestamp() placeholder right after a client pushes it. */
  at: number | object;
}

export interface RoomPenaltyEvent {
  uid: string;
  side: AuctionSide;
  type: "start" | "commit" | "reveal" | "timeout";
  kick?: number;
  /** SHA-256 hex of the hidden pick (see engine/penalty.ts). */
  commit?: string;
  dir?: PenaltyDir;
  salt?: string;
  phase?: "commit" | "reveal";
  at: number | object;
}

export type JoinRoomError = "NOT_FOUND" | "FULL" | "ALREADY_STARTED";

const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I: avoids visually ambiguous codes
const ROOM_CODE_LENGTH = 5;

/** Pure: a 5-char friend code (e.g. "K7P2Q"), per section 6. Exported for unit testing. */
export function generateRoomCode(rng: RNG): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_CHARS[Math.floor(rng() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

/** Pure: resolves which auction side (A/B) a uid plays -- the host is always "A". */
export function sideForUid(room: Room, uid: string): AuctionSide | null {
  if (uid === room.hostUid) return "A";
  const guestUid = Object.keys(room.players ?? {}).find((id) => id !== room.hostUid);
  return uid === guestUid ? "B" : null;
}

export async function createRoom(
  hostUid: string,
  hostName: string,
  formation: FormationName,
  budgetM: number,
  matchMode: MatchMode = "sim",
): Promise<{ roomId: string; code: string }> {
  const db = getFirebaseDb();
  const newRoomRef = push(ref(db, "rooms"));
  const roomId = newRoomRef.key;
  if (!roomId) throw new Error("Failed to allocate a room id");

  const code = generateRoomCode(() => Math.random());
  const seed = Math.floor(Math.random() * 2 ** 31);

  await set(newRoomRef, {
    code,
    mode: "budget",
    status: "waiting",
    seed,
    budgetM,
    matchMode,
    hostUid,
    createdAt: serverTimestamp(),
    players: {
      [hostUid]: { name: hostName, formation, team: {}, ready: false, online: true },
    },
  });

  setupPresence(roomId, hostUid);
  return { roomId, code };
}

export async function joinRoomByCode(
  uid: string,
  name: string,
  code: string,
  formation?: FormationName,
): Promise<{ roomId: string } | { error: JoinRoomError }> {
  const db = getFirebaseDb();
  const matchQuery = query(ref(db, "rooms"), orderByChild("code"), equalTo(code.toUpperCase()));
  const snapshot = await get(matchQuery);
  if (!snapshot.exists()) return { error: "NOT_FOUND" };

  let foundId: string | null = null;
  let foundRoom: Room | null = null;
  snapshot.forEach((child) => {
    foundId = child.key;
    foundRoom = child.val() as Room;
    return true; // there should only ever be one match; stop at the first
  });
  if (!foundId || !foundRoom) return { error: "NOT_FOUND" };

  const room: Room = foundRoom;
  const existingPlayers = Object.keys(room.players ?? {});

  // A returning participant (e.g. after a page refresh mid-auction) can always rejoin the room
  // they already belong to, regardless of its current status -- this check must come before the
  // "waiting" / "full" checks below, which exist only to gate a NEW player joining in.
  if (existingPlayers.includes(uid)) {
    setupPresence(foundId, uid);
    return { roomId: foundId };
  }

  if (room.status !== "waiting") return { error: "ALREADY_STARTED" };
  if (existingPlayers.length >= 2) return { error: "FULL" };

  // The joiner picks their own formation; if none is given they get the host's.
  const joinFormation = formation ?? room.players[room.hostUid].formation;
  await update(ref(db, `rooms/${foundId}`), {
    [`players/${uid}`]: { name, formation: joinFormation, team: {}, ready: false, online: true, joinedAt: serverTimestamp() },
    status: "building",
  });
  setupPresence(foundId, uid);
  return { roomId: foundId };
}

/**
 * Re-enters a room this uid already belongs to, by id (used to resume after a page reload, when the
 * in-memory room is gone). Returns false if the room no longer exists, the user is not one of its
 * participants, or it is already over -- the caller then forgets the saved room.
 */
export async function rejoinRoom(uid: string, roomId: string): Promise<boolean> {
  const db = getFirebaseDb();
  const snapshot = await get(ref(db, `rooms/${roomId}`));
  if (!snapshot.exists()) return false;
  const room = snapshot.val() as Room;
  if (!room.players?.[uid]) return false;
  if (room.status === "abandoned" || room.status === "finished") return false;
  setupPresence(roomId, uid);
  return true;
}

function setupPresence(roomId: string, uid: string): void {
  const db = getFirebaseDb();
  const playerRef = ref(db, `rooms/${roomId}/players/${uid}`);
  // If a player is offline > 30s during building/playing, the other wins by forfeit (section 6);
  // battleStore watches `online` + `offlineSince` together to time that 30s window.
  onDisconnect(playerRef).update({ online: false, offlineSince: serverTimestamp() });
  void update(playerRef, { online: true, offlineSince: null });
}

export function subscribeToRoom(roomId: string, callback: (room: RoomWithId | null) => void): Unsubscribe {
  const db = getFirebaseDb();
  return onValue(ref(db, `rooms/${roomId}`), (snapshot) => {
    if (!snapshot.exists()) {
      callback(null);
      return;
    }
    callback({ id: roomId, ...(snapshot.val() as Room) });
  });
}

export function subscribeToAuctionEvents(
  roomId: string,
  callback: (events: RoomAuctionEvent[]) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  return onValue(ref(db, `rooms/${roomId}/auctionEvents`), (snapshot) => {
    const events: RoomAuctionEvent[] = [];
    snapshot.forEach((child) => {
      events.push(child.val() as RoomAuctionEvent);
      return false;
    });
    callback(events);
  });
}

export async function submitAuctionEvent(roomId: string, event: Omit<RoomAuctionEvent, "at">): Promise<void> {
  const db = getFirebaseDb();
  await push(ref(db, `rooms/${roomId}/auctionEvents`), { ...event, at: serverTimestamp() });
}

export function subscribeToPenaltyEvents(
  roomId: string,
  callback: (events: RoomPenaltyEvent[]) => void,
): Unsubscribe {
  const db = getFirebaseDb();
  return onValue(ref(db, `rooms/${roomId}/penaltyEvents`), (snapshot) => {
    const events: RoomPenaltyEvent[] = [];
    snapshot.forEach((child) => {
      events.push(child.val() as RoomPenaltyEvent);
      return false;
    });
    callback(events);
  });
}

export async function submitPenaltyEvent(roomId: string, event: Omit<RoomPenaltyEvent, "at">): Promise<void> {
  const db = getFirebaseDb();
  // Realtime Database rejects `undefined` values, so only the fields that are set are written.
  const clean = Object.fromEntries(Object.entries(event).filter(([, value]) => value !== undefined));
  await push(ref(db, `rooms/${roomId}/penaltyEvents`), { ...clean, at: serverTimestamp() });
}

/** Records how this player's own hand-played match ended, so both clients can compare the two results. */
export async function writePlayedResult(
  roomId: string,
  uid: string,
  played: { goalsFor: number; goalsAgainst: number },
  full?: PlayedMatch,
): Promise<void> {
  const db = getFirebaseDb();
  // Realtime Database rejects `undefined`: the match is round-tripped through JSON to drop any
  await update(ref(db, `rooms/${roomId}/players/${uid}`), full ? { played, playedFull: JSON.parse(JSON.stringify(full)) } : { played });
}

/** Marks this player as ready to start the simulated final match. */
export async function markSimReady(roomId: string, uid: string): Promise<void> {
  const db = getFirebaseDb();
  await update(ref(db, `rooms/${roomId}/players/${uid}`), { simReady: true });
}

/** Marks this player as done watching a drawn match, so the shootout can start for both at once. */
export async function markPenaltyReady(roomId: string, uid: string): Promise<void> {
  const db = getFirebaseDb();
  await update(ref(db, `rooms/${roomId}/players/${uid}`), { penaltyReady: true });
}

export async function writeFinalTeam(roomId: string, uid: string, team: Record<string, string | null>): Promise<void> {
  const db = getFirebaseDb();
  await update(ref(db, `rooms/${roomId}/players/${uid}`), { team, ready: true });
}

export async function setRoomStatus(roomId: string, status: RoomStatus): Promise<void> {
  const db = getFirebaseDb();
  await update(ref(db, `rooms/${roomId}`), { status });
}

/** Called by the still-connected player once the other has been offline for the section-6 30s forfeit window. */
export async function forfeitRoom(roomId: string, forfeitedByUid: string): Promise<void> {
  const db = getFirebaseDb();
  await update(ref(db, `rooms/${roomId}`), { status: "abandoned", forfeitedBy: forfeitedByUid });
}

/** Section 6's client-side result-integrity check: both clients write their own computed match-result hash. */
export async function writeResultHash(roomId: string, uid: string, hash: string): Promise<void> {
  const db = getFirebaseDb();
  await update(ref(db, `rooms/${roomId}/players/${uid}`), { resultHash: hash });
}
