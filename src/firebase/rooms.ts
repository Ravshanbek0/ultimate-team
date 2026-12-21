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

/**
 * Realtime Database battle-room logic (section 6), for the budget-duel/Auction 1v1 mode only --
 * random matchmaking (`queue/{uid}`), snake draft, Elo and the Firestore leaderboard are out of
 * scope here (no elo.ts or Firestore wiring exists yet; see CLAUDE.md section 13). A room's two
 * sides always share one `formation`, chosen by the host at creation, since the Auction engine
 * (section 12) bids both sides into one shared set of slots.
 */

export type RoomStatus = "waiting" | "building" | "playing" | "finished" | "abandoned";

export interface RoomPlayer {
  name: string;
  formation: FormationName;
  team: Record<string, string | null>;
  ready: boolean;
  online: boolean;
  resultHash?: string;
}

export interface Room {
  code: string;
  mode: "budget";
  status: RoomStatus;
  /** Shared seed for the auction's lot order and, later, the match simulation. */
  seed: number;
  budgetM: number;
  hostUid: string;
  /** A number once the server resolves it; briefly a serverTimestamp() placeholder object right after creation. */
  createdAt: number | object;
  players: Record<string, RoomPlayer>;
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
  if (room.status !== "waiting") return { error: "ALREADY_STARTED" };
  const existingPlayers = Object.keys(room.players ?? {});
  if (existingPlayers.length >= 2) return { error: "FULL" };
  if (existingPlayers.includes(uid)) return { roomId: foundId };

  const hostFormation = room.players[room.hostUid].formation;
  await update(ref(db, `rooms/${foundId}`), {
    [`players/${uid}`]: { name, formation: hostFormation, team: {}, ready: false, online: true },
    status: "building",
  });
  setupPresence(foundId, uid);
  return { roomId: foundId };
}

function setupPresence(roomId: string, uid: string): void {
  const db = getFirebaseDb();
  const onlineRef = ref(db, `rooms/${roomId}/players/${uid}/online`);
  // If a player is offline > 30s during building/playing, the UI treats the other as the winner by forfeit.
  onDisconnect(onlineRef).set(false);
  void set(onlineRef, true);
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

export async function writeFinalTeam(roomId: string, uid: string, team: Record<string, string | null>): Promise<void> {
  const db = getFirebaseDb();
  await update(ref(db, `rooms/${roomId}/players/${uid}`), { team, ready: true });
}

export async function setRoomStatus(roomId: string, status: RoomStatus): Promise<void> {
  const db = getFirebaseDb();
  await update(ref(db, `rooms/${roomId}`), { status });
}

/** Section 6's client-side result-integrity check: both clients write their own computed match-result hash. */
export async function writeResultHash(roomId: string, uid: string, hash: string): Promise<void> {
  const db = getFirebaseDb();
  await update(ref(db, `rooms/${roomId}/players/${uid}`), { resultHash: hash });
}
