import { create } from "zustand";
import { DUEL_PLAYERS, DUEL_PLAYERS_BY_ID } from "../engine/duelPool";
import type { FormationName } from "../engine/formations";
import {
  autoFillRemaining,
  auctionPool,
  createAuction,
  passLot,
  placeBid,
  replayAuctionEvents,
  slotsOf,
  type AuctionErrorCode,
  type AuctionEvent,
  type AuctionSide,
  type AuctionState,
} from "../engine/auction";
import type { XIEntry } from "../engine/strength";
import { simulateDuel, type DuelReport, type PlayedMatch } from "../engine/duel";
import { flipPlayed, playVerdict, type PlayVerdict } from "../engine/duelVerdict";
import {
  penaltyCommit,
  replayShootout,
  type PenaltyDir,
  type PenaltyEvent,
  type ShootoutState,
} from "../engine/penalty";
import { mulberry32, hashSeed } from "../engine/rng";
import { AUCTION_TOTAL_MS, DUEL_1V1_MODEL } from "../engine/config";
import { getCurrentUser, signInWithEmail, signUpWithEmail, subscribeToAuthUser } from "../firebase/auth";
import {
  createRoom,
  forfeitRoom,
  joinRoomByCode,
  sideForUid,
  setRoomStatus,
  markPenaltyReady,
  markSimReady,
  subscribeToAuctionEvents,
  subscribeToPenaltyEvents,
  subscribeToRoom,
  submitAuctionEvent,
  submitPenaltyEvent,
  writeFinalTeam,
  rejoinRoom,
  writeResultHash,
  writePlayedResult,
  type JoinRoomError,
  type MatchMode,
  type Room,
  type RoomAuctionEvent,
  type RoomPenaltyEvent,
  type RoomWithId,
} from "../firebase/rooms";

import { clearSaved, isRecord, readSaved, writeSaved } from "./persist";

const PLAYERS_BY_ID = DUEL_PLAYERS_BY_ID;
/** Lots (and auto-fill picks) come only from well-known, high-rated players. */
const AUCTION_PLAYERS = auctionPool(DUEL_PLAYERS);

/** The goal model of every 1v1 report (see `DUEL_1V1_MODEL`): both clients must pass the same options. */
const DUEL_1V1_OPTIONS = { scale: DUEL_1V1_MODEL.SCALE, baseGoals: DUEL_1V1_MODEL.BASE_GOALS };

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

const PROGRESS_KEY = "ultimate-xi.battleProgress.v1";

/**
 * What a player has already done in the current room that the shared room data does not record, kept
 * so a reload does not undo it: that the match was simulated, that its live broadcast was watched, and
 * the player's own hidden penalty pick (a reload between committing and revealing used to forfeit the kick).
 */
interface BattleProgress {
  roomId: string;
  revealed: boolean;
  liveDone: boolean;
  pick: PenaltyPick | null;
  /** My hand-played match (matchMode "play"), kept so a reload does not make me play it again. */
  played: PlayedMatch | null;
}

/** A saved hand-played match, or null when it is missing or malformed. */
function validPlayed(raw: unknown): PlayedMatch | null {
  if (!isRecord(raw) || !Array.isArray(raw.goals)) return null;
  const goals: PlayedMatch["goals"] = [];
  for (const g of raw.goals) {
    if (!isRecord(g) || (g.side !== "A" && g.side !== "B") || typeof g.minute !== "number" || typeof g.scorerId !== "string") return null;
    goals.push({ side: g.side, minute: g.minute, scorerId: g.scorerId, assistId: typeof g.assistId === "string" ? g.assistId : null });
  }
  const st = raw.stats;
  const stats =
    isRecord(st) &&
    [st.possessionA, st.shotsA, st.shotsB, st.onTargetA, st.onTargetB].every((n) => typeof n === "number")
      ? (st as unknown as NonNullable<PlayedMatch["stats"]>)
      : undefined;
  return { goals, stats };
}

function loadProgress(roomId: string): BattleProgress {
  const fresh: BattleProgress = { roomId, revealed: false, liveDone: false, pick: null, played: null };
  const raw = readSaved(PROGRESS_KEY);
  if (!isRecord(raw) || raw.roomId !== roomId) return fresh;
  const pick = raw.pick;
  let validPick: PenaltyPick | null = null;
  if (isRecord(pick) && typeof pick.kick === "number" && typeof pick.salt === "string") {
    const dir = pick.dir;
    if (dir === "L" || dir === "C" || dir === "R") validPick = { kick: pick.kick, dir, salt: pick.salt };
  }
  return { roomId, revealed: raw.revealed === true, liveDone: raw.liveDone === true, pick: validPick, played: validPlayed(raw.played) };
}

function saveProgress(roomId: string, patch: Partial<Omit<BattleProgress, "roomId">>): void {
  writeSaved(PROGRESS_KEY, { ...loadProgress(roomId), ...patch });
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
/** How long a player who is ready for the shootout waits for a slow opponent before starting without them. */
export const PENALTY_READY_GRACE_MS = 45_000;
/** Do not retry a failed `start` write more often than this. */
const PENALTY_START_RETRY_MS = 4_000;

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
  // Each player has their own formation; until the guest has joined, the guest's side mirrors the host's.
  const guestUid = Object.keys(room.players ?? {}).find((id) => id !== room.hostUid);
  const guestFormation = (guestUid && room.players[guestUid]?.formation) || hostFormation;

  // The auction (and its overall clock) starts when the guest joins. Rooms made before that was recorded
  // start from the room's creation and have no overall limit.
  const guestJoinedAt = guestUid ? room.players[guestUid]?.joinedAt : undefined;
  if (guestJoinedAt !== undefined && typeof guestJoinedAt !== "number") return null; // serverTimestamp() not resolved yet
  const startAt = guestJoinedAt ?? room.createdAt;
  const totalMs = guestJoinedAt !== undefined ? AUCTION_TOTAL_MS : undefined;

  const rng = mulberry32(room.seed);
  const initial = createAuction(rng, AUCTION_PLAYERS, PLAYERS_BY_ID, { A: hostFormation, B: guestFormation }, room.budgetM, startAt, totalMs);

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
  for (const slot of slotsOf(state, side)) {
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
  /** Both starting XIs (used by the live 2D view to place the players). */
  xi: Record<AuctionSide, XIEntry[]>;
  /**
   * Which side of `report` and `xi` is me. My own side after a simulated match (the report is the one shared
   * match); always "A" after a hand-played one, because there the report is my own match against the computer.
   */
  reportMine: AuctionSide;
}

/** My own hidden pick for a kick, kept only in memory until it is revealed (never written in the clear). */
interface PenaltyPick {
  kick: number;
  dir: PenaltyDir;
  salt: string;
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
  /** The penalty shootout, replayed from the shared event log (null until the auction is complete). */
  shootout: ShootoutState | null;
  penaltyPick: PenaltyPick | null;
  /** Why the shootout could not be started or marked ready (shown instead of an endless "waiting"). */
  penaltyError: "denied" | "failed" | null;
  /** The live broadcast of the match has been watched (or skipped); saved across a reload. */
  liveDone: boolean;
  /** I am in the middle of my hand-played match (the Battle page then hides the auction header). */
  matchPlaying: boolean;

  init: () => void;
  signUp: (email: string, password: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  hostRoom: (name: string, formation: FormationName, budgetM: number, matchMode?: MatchMode) => Promise<string>;
  joinRoom: (name: string, code: string, formation?: FormationName) => Promise<boolean>;
  leaveRoom: () => void;
  bid: (slotId: string, amount: number) => void;
  pass: () => void;
  tickIfExpired: () => void;
  checkForfeit: () => void;
  revealMatch: () => void;
  /** Simulated rooms: I pressed "Simulate"; the match starts for both once both players have. */
  requestReveal: () => void;
  /** Leaving a live match: the room is abandoned and the opponent wins by forfeit. */
  forfeitMatch: () => void;
  /** Hand-played rooms: my own match against the computer-controlled opponent XI is over. */
  submitPlayed: (played: PlayedMatch, canonical?: PlayedMatch) => void;
  /** Live rooms: the finished match as the host saw it; each player builds their own report from it. */
  submitLive: (canonical: PlayedMatch) => void;
  setMatchPlaying: (playing: boolean) => void;
  markPenaltyReady: () => void;
  pickPenalty: (dir: PenaltyDir) => void;
  penaltyTick: () => void;
  setLiveDone: () => void;
}

let unsubRoom: (() => void) | null = null;
let unsubEvents: (() => void) | null = null;
let unsubAuth: (() => void) | null = null;
let unsubPenalty: (() => void) | null = null;
let latestEvents: RoomAuctionEvent[] = [];
let latestPenaltyEvents: RoomPenaltyEvent[] = [];
let penaltyStartSubmitted = false;
/** When this client first saw its own "ready for the shootout" flag in the room (starts the wait for a slow opponent). */
let myReadyObservedAt: number | null = null;
let lastStartAttemptAt = 0;
let lastPenaltyTimeoutAt = 0;
const revealedKicks = new Set<number>();
let lastTickSubmittedAt = 0;
let finalTeamWritten = false;
/** After a reload: the match had already been simulated, so do it again as soon as both squads are known. */
let autoReveal = false;
/** After a reload: my hand-played match from the saved progress, rebuilt as soon as both squads are known. */
let savedPlayed: PlayedMatch | null = null;

function stopSubscriptions(): void {
  unsubRoom?.();
  unsubEvents?.();
  unsubRoom = null;
  unsubEvents = null;
  unsubPenalty?.();
  unsubPenalty = null;
  latestEvents = [];
  latestPenaltyEvents = [];
  penaltyStartSubmitted = false;
  myReadyObservedAt = null;
  lastStartAttemptAt = 0;
  lastPenaltyTimeoutAt = 0;
  revealedKicks.clear();
  lastTickSubmittedAt = 0;
  finalTeamWritten = false;
  autoReveal = false;
  savedPlayed = null;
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
  shootout: null,
  penaltyPick: null,
  penaltyError: null,
  matchPlaying: false,
  liveDone: false,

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

  hostRoom: async (name, formation, budgetM, matchMode = "sim") => {
    const uid = get().uid;
    if (!uid) throw new Error("Not signed in");
    const { roomId, code } = await createRoom(uid, name, formation, budgetM, matchMode);
    get().leaveRoom();
    attachRoom(roomId, set, get);
    return code;
  },

  joinRoom: async (name, code, formation) => {
    const uid = get().uid;
    if (!uid) throw new Error("Not signed in");
    const result = await joinRoomByCode(uid, name, code, formation);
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
    clearSaved(PROGRESS_KEY);
    set({
      liveDone: false,
      resuming: false,
      roomId: null,
      room: null,
      mySide: null,
      auctionState: null,
      finalState: null,
      myResult: null,
      shootout: null,
      penaltyPick: null,
      penaltyError: null,
      matchPlaying: false,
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
    // Once the match can be finished without the opponent, their leaving must not end the room: the forfeit screen
    // used to replace the finished report and its analysis 30 s after the other player closed the page.
    if (!matchNeedsOpponent(room, uid, Boolean(get().myResult))) return;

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
    const report = simulateDuel(room.seed, xiA, xiB, DUEL_1V1_OPTIONS);
    const myGoals = mySide === "A" ? report.goalsA : report.goalsB;
    const opponentGoals = mySide === "A" ? report.goalsB : report.goalsA;

    const hash = matchResultHash(room.seed, report.goalsA, report.goalsB);
    set({ myResult: { myGoals, opponentGoals, hash, report, xi: { A: xiA, B: xiB }, reportMine: mySide } });
    saveProgress(get().roomId!, { revealed: true });
    void writeResultHash(get().roomId!, uid, hash);
  },

  requestReveal: () => {
    const { roomId, uid, room, myResult, finalState } = get();
    if (!roomId || !uid || !room || !finalState || myResult) return;
    if (room.matchMode === "play" || room.players[uid]?.simReady) return;
    markSimReady(roomId, uid).catch((err: unknown) => {
      set({ penaltyError: errorKind(err) });
    });
  },

  forfeitMatch: () => {
    const { roomId, uid } = get();
    if (roomId && uid) void forfeitRoom(roomId, uid);
  },

  setLiveDone: () => {
    const { roomId } = get();
    set({ liveDone: true });
    if (roomId) saveProgress(roomId, { liveDone: true });
  },

  setMatchPlaying: (playing) => set({ matchPlaying: playing }),

  submitPlayed: (played, canonical) => {
    const { roomId, uid } = get();
    if (!roomId || !uid || get().myResult) return;
    const result = applyPlayed(played, get, set);
    if (!result) return;
    saveProgress(roomId, { played });
    // live room, host: the whole match goes to the room too, so the guest can build the same report even if the direct link broke
    writePlayedResult(roomId, uid, { goalsFor: result.myGoals, goalsAgainst: result.opponentGoals }, canonical).catch((err: unknown) => {
      set({ penaltyError: errorKind(err) });
    });
  },
  submitLive: (canonical) => {
    // `canonical` is the match as the host saw it (host = side A of it); the guest reads it turned around
    const { room, uid } = get();
    if (!room || !uid || get().myResult) return;
    const host = uid === room.hostUid;
    get().submitPlayed(host ? canonical : flipPlayed(canonical), host ? canonical : undefined);
  },

  markPenaltyReady: () => {
    const { roomId, uid } = get();
    if (!roomId || !uid || !isTie(get())) return;
    markPenaltyReady(roomId, uid).catch((err: unknown) => {
      set({ penaltyError: errorKind(err) });
    });
  },

  pickPenalty: (dir) => {
    const { roomId, uid, mySide, room, shootout, penaltyPick } = get();
    const current = shootout?.current;
    if (!roomId || !uid || !mySide || !room || !current || current.phase !== "commit") return;
    if (current.committed.includes(mySide) || penaltyPick?.kick === current.index) return;
    const salt = randomSalt();
    const pick: PenaltyPick = { kick: current.index, dir, salt };
    set({ penaltyPick: pick });
    saveProgress(roomId, { pick });
    submitPenaltyEvent(roomId, {
      uid,
      side: mySide,
      type: "commit",
      kick: current.index,
      commit: penaltyCommit(room.seed, current.index, mySide, dir, salt),
    }).catch(() => {
      // The commit never reached the room: forget the pick so the player can choose again.
      if (get().penaltyPick?.kick === current.index) {
        set({ penaltyPick: null });
        saveProgress(roomId, { pick: null });
      }
    });
  },

  penaltyTick: () => {
    const { roomId, uid, mySide, shootout, room } = get();
    // Still waiting for the other side: the clock below may now allow starting without them.
    if (roomId && room && shootout?.status === "waiting") maybeStartShootout(roomId, room, shootout, set, get);
    const current = shootout?.current;
    if (!roomId || !uid || !mySide || !current) return;
    const now = Date.now();
    if (now < current.deadline) return;
    if (now - lastPenaltyTimeoutAt < 2500) return; // debounce: one timeout attempt per couple of seconds
    lastPenaltyTimeoutAt = now;
    submitPenaltyEvent(roomId, { uid, side: mySide, type: "timeout", kick: current.index, phase: current.phase }).catch(() => {});
  },
}));

/** 16 random bytes as hex: the salt that hides a committed penalty pick. */
function randomSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The verdict of a hand-played room, or null until both players' own matches are over. */
export function playedVerdict(room: Room | null, uid: string | null): PlayVerdict | null {
  const pair = playedPair(room, uid);
  return pair ? playVerdict(pair.mine, pair.opponent) : null;
}

/** Is the final match decided on the pitch by a person (against the computer or live against the other player)? */
export const isHandPlayed = (room: Room | null | undefined): boolean => room?.matchMode === "play" || room?.matchMode === "live";
export const isSimulated = (room: Room | null | undefined): boolean => !room?.matchMode || room.matchMode === "sim";

/**
 * Can this room still not be decided without the other player? Only then does the 30 s disconnect rule (section 6)
 * apply. After the auction both squads are fixed, and everything the match needs is already in the room or can be
 * computed here: a simulated match is deterministic from the seed and the two squads (a shootout settles unanswered
 * kicks by time limit), a live match is over once the host's full record is in the room, and a hand-played one only
 * waits for the opponent's own result. A player who has left after that point has nothing left to forfeit.
 */
export function matchNeedsOpponent(room: Room, uid: string, hasResult: boolean): boolean {
  if (room.matchMode === "live") return !hasResult && !room.players?.[room.hostUid]?.playedFull;
  if (room.matchMode === "play") {
    const opponent = Object.entries(room.players ?? {}).find(([id]) => id !== uid)?.[1];
    return !opponent?.played;
  }
  return !hasResult;
}

/**
 * Both players' results of a hand-played room, each from its own point of view (null until known). In a live room there
 * is one match: the host's record is the truth and the guest's is its mirror image; in a "play" room each player's
 * own match against the computer counts.
 */
export function playedPair(
  room: Room | null,
  uid: string | null,
): { mine: { goalsFor: number; goalsAgainst: number }; opponent: { goalsFor: number; goalsAgainst: number } } | null {
  if (!room || !uid || !isHandPlayed(room)) return null;
  if (room.matchMode === "live") {
    const host = room.players?.[room.hostUid]?.played;
    if (!host) return null;
    const mine = uid === room.hostUid ? host : { goalsFor: host.goalsAgainst, goalsAgainst: host.goalsFor };
    return { mine, opponent: { goalsFor: mine.goalsAgainst, goalsAgainst: mine.goalsFor } };
  }
  const mine = room.players?.[uid]?.played;
  const opponent = Object.entries(room.players ?? {}).find(([id]) => id !== uid)?.[1]?.played;
  if (!mine || !opponent) return null;
  return { mine, opponent };
}

/** Is the match level, so that a penalty shootout decides it? (A simulated match: equal goals. A hand-played one: equal verdict.) */
function isTie(state: BattleState): boolean {
  const { room, myResult, uid } = state;
  if (!room || !myResult) return false;
  if (isHandPlayed(room)) return playedVerdict(room, uid)?.winner === "tie";
  return myResult.report.goalsA === myResult.report.goalsB;
}

/** Builds my own report from a hand-played match (I am side A of it, the opponent's XI is played by the computer). */
function applyPlayed(
  played: PlayedMatch,
  get: () => BattleState,
  set: (partial: Partial<BattleState>) => void,
): BattleMatchResult | null {
  const { room, finalState, uid } = get();
  if (!room || !finalState || !uid) return null;
  const mySide = sideForUid(room, uid);
  if (!mySide) return null;
  const mine = buildXI(finalState, mySide);
  const theirs = buildXI(finalState, mySide === "A" ? "B" : "A");
  if (mine.length === 0 || theirs.length === 0) return null;
  const report = simulateDuel(hashSeed(`${room.seed}#played${mySide}`), mine, theirs, { ...DUEL_1V1_OPTIONS, played });
  const result: BattleMatchResult = {
    myGoals: report.goalsA,
    opponentGoals: report.goalsB,
    hash: "",
    report,
    xi: { A: mine, B: theirs },
    reportMine: "A",
  };
  set({ myResult: result, matchPlaying: false });
  return result;
}

/** "denied" when the Realtime Database refused the write (rules not published), otherwise "failed". */
function errorKind(err: unknown): "denied" | "failed" {
  const text = String((err as { code?: unknown; message?: unknown } | null)?.code ?? "") + String((err as { message?: unknown } | null)?.message ?? "");
  return /permission[_ -]?denied/i.test(text) ? "denied" : "failed";
}

/**
 * Writes the shootout's `start` event once both players have finished watching, or once this player has been
 * ready for `PENALTY_READY_GRACE_MS` and the other one still has not (a background tab or a stuck client must not
 * block the shootout forever; a kick nobody answers is settled automatically by its own time limit).
 */
function maybeStartShootout(
  roomId: string,
  room: RoomWithId,
  shootout: ShootoutState,
  set: (partial: Partial<BattleState>) => void,
  get: () => BattleState,
): void {
  const { uid, mySide } = get();
  if (!uid || !mySide || shootout.status !== "waiting" || penaltyStartSubmitted) return;
  const entries = Object.entries(room.players ?? {});
  if (entries.length !== 2) return;
  if (!room.players[uid]?.penaltyReady) {
    myReadyObservedAt = null;
    return;
  }
  const now = Date.now();
  if (myReadyObservedAt === null) myReadyObservedAt = now;
  const bothReady = entries.every(([, p]) => p.penaltyReady);
  if (!bothReady && now - myReadyObservedAt < PENALTY_READY_GRACE_MS) return;
  if (now - lastStartAttemptAt < PENALTY_START_RETRY_MS) return;
  lastStartAttemptAt = now;
  penaltyStartSubmitted = true;
  submitPenaltyEvent(roomId, { uid, side: mySide, type: "start" })
    .then(() => {
      if (get().penaltyError) set({ penaltyError: null });
    })
    .catch((err: unknown) => {
      penaltyStartSubmitted = false; // try again a little later
      set({ penaltyError: errorKind(err) });
    });
}

/** Replays the shootout from the shared log, then starts it, reveals my pick or both as needed. */
function syncShootout(
  roomId: string,
  room: RoomWithId,
  set: (partial: Partial<BattleState>) => void,
  get: () => BattleState,
): void {
  const { finalState, uid, mySide } = get();
  if (!finalState || !uid || !mySide) return;
  const events: PenaltyEvent[] = [];
  for (const e of latestPenaltyEvents) {
    const side = sideForUid(room, e.uid);
    if (!side || typeof e.at !== "number") continue;
    events.push({ side, type: e.type, kick: e.kick, commit: e.commit, dir: e.dir, salt: e.salt, phase: e.phase, at: e.at });
  }
  const shootout = replayShootout(room.seed, buildXI(finalState, "A"), buildXI(finalState, "B"), events);
  set({ shootout });

  maybeStartShootout(roomId, room, shootout, set, get);

  const current = shootout.current;
  const pick = get().penaltyPick;
  if (
    current &&
    current.phase === "reveal" &&
    pick &&
    pick.kick === current.index &&
    current.committed.includes(mySide) &&
    !current.revealed.includes(mySide) &&
    !revealedKicks.has(pick.kick)
  ) {
    revealedKicks.add(pick.kick);
    submitPenaltyEvent(roomId, { uid, side: mySide, type: "reveal", kick: pick.kick, dir: pick.dir, salt: pick.salt }).catch(() => {
      revealedKicks.delete(pick.kick); // try again on the next update
    });
  }
}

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

    if (autoReveal && !get().myResult) {
      autoReveal = false;
      get().revealMatch();
    }
    // The simulated match starts for both at once: only when both players have pressed "Simulate".
    if (!get().myResult && isSimulated(room)) {
      const players = Object.values(room.players ?? {});
      if (players.length === 2 && players.every((p) => p.simReady)) get().revealMatch();
    }
    if (room.matchMode === "live" && !get().myResult) {
      // the host's finished match is in the room: build my report from it (also covers a broken direct link and a reload)
      const full = room.players?.[room.hostUid]?.playedFull;
      if (full && typeof full === "object") get().submitLive({ ...full, goals: full.goals ?? [] });
    }
    if (isHandPlayed(room) && savedPlayed && !get().myResult) {
      const played = savedPlayed;
      savedPlayed = null;
      applyPlayed(played, get, set);
    }

    if (!finalTeamWritten && mySide && uid) {
      finalTeamWritten = true;
      void writeFinalTeam(roomId, uid, finalState.sides[mySide].assignments);
      void setRoomStatus(roomId, "playing");
    }
  }

  syncShootout(roomId, room, set, get);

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
  const progress = loadProgress(roomId);
  autoReveal = progress.revealed;
  savedPlayed = progress.played;
  set({ roomId, liveDone: progress.liveDone, penaltyPick: progress.pick });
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

  unsubPenalty = subscribeToPenaltyEvents(roomId, (events) => {
    latestPenaltyEvents = events;
    const room = get().room;
    if (!room) return;
    syncShootout(roomId, room, set, get);
  });
}
