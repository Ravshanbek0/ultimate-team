import type { Player, Position } from "./types";
import { FORMATIONS, type FormationName, type FormationSlot } from "./formations";
import { positionPenalty } from "./strength";
import { priceFor, PRICE_MIN_M } from "./pricing";
import { shuffleInPlace, type RNG } from "./rng";
import {
  AUCTION_ANTI_SNIPE_EXTENSION_MS,
  AUCTION_ANTI_SNIPE_WINDOW_MS,
  AUCTION_BID_INCREMENT_M,
  AUCTION_LOT_DURATION_MS,
  AUCTION_MIN_LOT_RATING,
  POSITION_PENALTY,
} from "./config";

/**
 * 1v1 Auction (budget duel) engine: two sides, A and B, bid for players one lot at a time to
 * fill their own XI within a shared budget. Pure and deterministic given a seed (no Math.random,
 * no Date.now/real-clock reads -- callers always pass `now` explicitly), so it can be replayed
 * identically on both clients, per section 5.1's seeded-RNG rule. JSON-serializable state only
 * (no Map/Set), so it can be synced over Realtime Database as-is once Step 3 wires it up there.
 */

export type AuctionSide = "A" | "B";

export interface AuctionSideState {
  budgetRemaining: number;
  assignments: Record<string, string | null>;
}

export interface AuctionLotState {
  playerId: string;
  basePrice: number;
  /** 0 means no bid has been placed yet; the next bid must be at least `basePrice`. */
  highestBid: number;
  highestBidder: AuctionSide | null;
  /** The slot the current highest bidder intends to fill if the lot closes in their favor. */
  highestBidderSlotId: string | null;
  passedBy: AuctionSide[];
  deadlineMs: number;
}

export type AuctionStatus = "bidding" | "complete";

export interface AuctionState {
  /** Side A's formation and slots (kept under these names for older callers; see `formationOf`/`slotsOf`). */
  formation: FormationName;
  slots: FormationSlot[];
  /**
   * Each side's own formation and slots, when they differ. Absent means both sides use
   * `formation`/`slots`. Always read them through `formationOf`/`slotsOf`.
   */
  sideFormations?: Record<AuctionSide, FormationName>;
  sideSlots?: Record<AuctionSide, FormationSlot[]>;
  sides: Record<AuctionSide, AuctionSideState>;
  lotQueue: string[];
  currentLot: AuctionLotState | null;
  status: AuctionStatus;
  /**
   * Cheapest price any lot in this auction's pool can have. Every other open slot of a bidder must
   * keep this much budget, so a bid can never leave a side unable to complete its XI. Absent in
   * states built before this field existed (then `PRICE_MIN_M` applies).
   */
  reservePerSlotM?: number;
  /**
   * Per exact slot position: a safe price to keep back for that slot (a low-but-not-the-lowest
   * price among the players eligible for it, since the very cheapest get taken). Absent in older states.
   */
  reserveByPosition?: Partial<Record<Position, number>>;
  /**
   * When the whole auction ends (ms, same clock as every `now`). At this moment the current lot is
   * settled and the auction completes, whatever is still open (the caller then auto-fills it).
   * Absent = no overall limit.
   */
  endsAtMs?: number;
  /**
   * Players who came up as a lot and found no buyer, in the order they went unsold. With an overall time
   * limit they come back when the queue runs out, so the auction lasts as long as the clock instead of
   * ending (and auto-filling the open slots) while there is still time. Only kept when `endsAtMs` is set.
   */
  unsold?: string[];
  /** Slot ids that `autoFillRemaining` filled, per side: not picked by the player, so the UI can say so. */
  autoFilled?: Record<AuctionSide, string[]>;
}

/** The slots `side` is filling (its own formation's). */
export function slotsOf(state: AuctionState, side: AuctionSide): FormationSlot[] {
  return state.sideSlots?.[side] ?? state.slots;
}

/** The formation `side` plays. */
export function formationOf(state: AuctionState, side: AuctionSide): FormationName {
  return state.sideFormations?.[side] ?? state.formation;
}

/** The players that may come up as lots: well-known, high-rated players only (see `AUCTION_MIN_LOT_RATING`). */
export function auctionPool(players: Player[]): Player[] {
  return players.filter((p) => p.rating >= AUCTION_MIN_LOT_RATING);
}

/** Reserve for one open slot: its position-specific figure, else the pool-wide floor. */
function reserveFor(state: AuctionState, slot: FormationSlot): number {
  return state.reserveByPosition?.[slot.position] ?? state.reservePerSlotM ?? PRICE_MIN_M;
}

/** Budget a side must keep for every open slot except `exceptSlotId`. */
function reserveForOthers(
  state: AuctionState,
  slots: FormationSlot[],
  assignments: Record<string, string | null>,
  exceptSlotId: string | null,
): number {
  return openSlots(slots, assignments)
    .filter((s) => s.id !== exceptSlotId)
    .reduce((sum, s) => sum + reserveFor(state, s), 0);
}

const POSITIONS_IN_FORMATIONS: Position[] = [...new Set(Object.values(FORMATIONS).flatMap((slots) => slots.map((s) => s.position)))];

/** How many of the cheapest eligible players to skip when sizing a slot's reserve (they get taken first). */
const RESERVE_RANK = 3;

function buildReserveByPosition(pool: Player[]): Partial<Record<Position, number>> {
  const result: Partial<Record<Position, number>> = {};
  for (const position of new Set(POSITIONS_IN_FORMATIONS)) {
    const prices = pool
      .filter((p) => positionPenalty(position, p.positions) >= POSITION_PENALTY.SAME_LINE)
      .map(priceFor)
      .sort((a, b) => a - b);
    if (prices.length > 0) result[position] = prices[Math.min(RESERVE_RANK, prices.length - 1)];
  }
  return result;
}

export type AuctionErrorCode =
  | "AUCTION_COMPLETE"
  | "NO_ACTIVE_LOT"
  | "ALREADY_HIGHEST_BIDDER"
  | "BID_TOO_LOW"
  | "INSUFFICIENT_BUDGET"
  | "INSUFFICIENT_RESERVE"
  | "INVALID_SLOT"
  | "SLOT_ALREADY_FILLED"
  | "PLAYER_NOT_ELIGIBLE_FOR_SLOT"
  | "ALREADY_PASSED";

export type AuctionResult = { ok: true; state: AuctionState } | { ok: false; error: AuctionErrorCode };

const SIDES: AuctionSide[] = ["A", "B"];

function otherSide(side: AuctionSide): AuctionSide {
  return side === "A" ? "B" : "A";
}

function emptyAssignments(slots: FormationSlot[]): Record<string, string | null> {
  return Object.fromEntries(slots.map((s) => [s.id, null]));
}

function openSlots(slots: FormationSlot[], assignments: Record<string, string | null>): FormationSlot[] {
  return slots.filter((s) => !assignments[s.id]);
}

/** True if `side` has at least one open slot this player is eligible to fill (natural or same line). */
function hasEligibleOpenSlot(player: Player, slots: FormationSlot[], sideState: AuctionSideState): boolean {
  return openSlots(slots, sideState.assignments).some(
    (slot) => positionPenalty(slot.position, player.positions) >= POSITION_PENALTY.SAME_LINE,
  );
}

function lotHasAnyBidder(state: AuctionState, player: Player): boolean {
  return SIDES.some((side) => hasEligibleOpenSlot(player, slotsOf(state, side), state.sides[side]));
}

/**
 * Pops lots off the queue, skipping any neither side can use (e.g. both GK slots already
 * filled), and opens the next usable one. Marks the auction "complete" once the queue runs out
 * or both sides' XIs are already full.
 */
function openNextLot(state: AuctionState, playersById: Map<string, Player>, now: number): AuctionState {
  if (state.endsAtMs !== undefined && now >= state.endsAtMs) {
    return { ...state, currentLot: null, status: "complete" };
  }
  const bothFull = SIDES.every((side) => openSlots(slotsOf(state, side), state.sides[side].assignments).length === 0);
  if (bothFull) {
    return { ...state, currentLot: null, status: "complete" };
  }

  let queue = state.lotQueue;
  while (queue.length > 0) {
    const player = playersById.get(queue[0]);
    if (player && lotHasAnyBidder(state, player)) break;
    queue = queue.slice(1);
  }
  if (queue.length === 0 && state.endsAtMs !== undefined && (state.unsold?.length ?? 0) > 0) {
    // the queue is used up but the clock is not: the players nobody bought come up again (in the order they went
    // unsold), so a side that passed on many lots can still fill its XI itself instead of getting auto-filled
    const again = (state.unsold ?? []).filter((id) => {
      const player = playersById.get(id);
      return player !== undefined && lotHasAnyBidder(state, player);
    });
    state = { ...state, unsold: [] };
    queue = again;
  }
  if (queue.length === 0) {
    return { ...state, lotQueue: queue, currentLot: null, status: "complete" };
  }

  const playerId = queue[0];
  const player = playersById.get(playerId)!;
  const lot: AuctionLotState = {
    playerId,
    basePrice: priceFor(player),
    highestBid: 0,
    highestBidder: null,
    highestBidderSlotId: null,
    passedBy: [],
    deadlineMs: cappedDeadline(state, now + AUCTION_LOT_DURATION_MS),
  };
  return { ...state, lotQueue: queue.slice(1), currentLot: lot, status: "bidding" };
}

/** Builds a fresh auction: both sides start with the full budget and an empty XI. */
export function createAuction(
  rng: RNG,
  pool: Player[],
  playersById: Map<string, Player>,
  formation: FormationName | Record<AuctionSide, FormationName>,
  budgetM: number,
  now: number,
  /** Overall length of the auction; omit for no limit. */
  totalMs?: number,
): AuctionState {
  const formations: Record<AuctionSide, FormationName> =
    typeof formation === "string" ? { A: formation, B: formation } : formation;
  const slotsA = FORMATIONS[formations.A];
  const slotsB = FORMATIONS[formations.B];
  const lotQueue = shuffleInPlace(
    rng,
    pool.map((p) => p.id),
  );
  const initial: AuctionState = {
    formation: formations.A,
    slots: slotsA,
    sideFormations: formations,
    sideSlots: { A: slotsA, B: slotsB },
    sides: {
      A: { budgetRemaining: budgetM, assignments: emptyAssignments(slotsA) },
      B: { budgetRemaining: budgetM, assignments: emptyAssignments(slotsB) },
    },
    lotQueue,
    currentLot: null,
    status: "bidding",
    reservePerSlotM: pool.length > 0 ? Math.min(...pool.map(priceFor)) : PRICE_MIN_M,
    reserveByPosition: buildReserveByPosition(pool),
    ...(totalMs !== undefined ? { endsAtMs: now + totalMs } : {}),
  };
  return openNextLot(initial, playersById, now);
}

/** A lot's deadline never runs past the end of the whole auction. */
function cappedDeadline(state: AuctionState, deadlineMs: number): number {
  return state.endsAtMs !== undefined ? Math.min(deadlineMs, state.endsAtMs) : deadlineMs;
}

function minimumBid(lot: AuctionLotState): number {
  return lot.highestBid > 0 ? lot.highestBid + AUCTION_BID_INCREMENT_M : lot.basePrice;
}

/**
 * True if `side` could still place a legal bid on the current lot: it has not passed, is not
 * already the highest bidder, has an open slot the player fits, and can afford the next minimum
 * bid there while keeping the reserve for its other open slots. When neither side can, the lot
 * has nothing left to wait for and closes at once instead of running out the clock.
 */
function canStillBid(state: AuctionState, playersById: Map<string, Player>, side: AuctionSide): boolean {
  const lot = state.currentLot;
  if (!lot || lot.passedBy.includes(side) || lot.highestBidder === side) return false;
  const player = playersById.get(lot.playerId);
  if (!player) return false;
  const sideState = state.sides[side];
  const minBid = minimumBid(lot);
  const slots = slotsOf(state, side);
  return openSlots(slots, sideState.assignments).some((slot) => {
    if (positionPenalty(slot.position, player.positions) < POSITION_PENALTY.SAME_LINE) return false;
    const mostItCanBid = sideState.budgetRemaining - reserveForOthers(state, slots, sideState.assignments, slot.id);
    return mostItCanBid + 1e-9 >= minBid;
  });
}

/** Places a bid for `side` on the current lot, targeting `slotId` if they win it. */
export function placeBid(
  state: AuctionState,
  playersById: Map<string, Player>,
  side: AuctionSide,
  slotId: string,
  amount: number,
  now: number,
): AuctionResult {
  if (state.status === "complete" || !state.currentLot) {
    return { ok: false, error: state.status === "complete" ? "AUCTION_COMPLETE" : "NO_ACTIVE_LOT" };
  }
  const lot = state.currentLot;
  if (state.endsAtMs !== undefined && now >= state.endsAtMs) return { ok: false, error: "AUCTION_COMPLETE" };
  if (lot.highestBidder === side) return { ok: false, error: "ALREADY_HIGHEST_BIDDER" };

  const sideState = state.sides[side];
  const slots = slotsOf(state, side);
  const slot = slots.find((s) => s.id === slotId);
  if (!slot) return { ok: false, error: "INVALID_SLOT" };
  if (sideState.assignments[slot.id] !== null) return { ok: false, error: "SLOT_ALREADY_FILLED" };

  const player = playersById.get(lot.playerId);
  if (!player || positionPenalty(slot.position, player.positions) < POSITION_PENALTY.SAME_LINE) {
    return { ok: false, error: "PLAYER_NOT_ELIGIBLE_FOR_SLOT" };
  }
  if (amount > sideState.budgetRemaining) return { ok: false, error: "INSUFFICIENT_BUDGET" };
  // Reserve the cheapest price any lot can have for every OTHER open slot, so a winning bid
  // can never strand the bidder with budget too small to ever complete their XI.
  const reserve = reserveForOthers(state, slots, sideState.assignments, slot.id);
  if (amount > sideState.budgetRemaining - reserve + 1e-9) return { ok: false, error: "INSUFFICIENT_RESERVE" };
  if (amount < minimumBid(lot)) return { ok: false, error: "BID_TOO_LOW" };

  // Anti-snipe: a bid inside the window pushes the deadline forward from now, rather than
  // resetting the full duration, so a flurry of late bids can't stall the lot indefinitely.
  const deadlineMs = cappedDeadline(
    state,
    now >= lot.deadlineMs - AUCTION_ANTI_SNIPE_WINDOW_MS ? now + AUCTION_ANTI_SNIPE_EXTENSION_MS : lot.deadlineMs,
  );

  const nextLot: AuctionLotState = {
    ...lot,
    highestBid: amount,
    highestBidder: side,
    highestBidderSlotId: slot.id,
    passedBy: lot.passedBy.filter((s) => s !== side),
    deadlineMs,
  };
  const afterBid: AuctionState = { ...state, currentLot: nextLot };
  // If the other side has already passed (or cannot afford / fit a higher bid), nobody is left who
  // could outbid: this bid wins now and the next lot opens, instead of waiting for the deadline.
  if (!canStillBid(afterBid, playersById, otherSide(side))) {
    return { ok: true, state: resolveLot(afterBid, playersById, now) };
  }
  return { ok: true, state: afterBid };
}

/** `side` passes on the current lot. If no one is left who could still outbid, the lot closes immediately. */
export function passLot(
  state: AuctionState,
  playersById: Map<string, Player>,
  side: AuctionSide,
  now: number,
): AuctionResult {
  if (state.status === "complete" || !state.currentLot) {
    return { ok: false, error: state.status === "complete" ? "AUCTION_COMPLETE" : "NO_ACTIVE_LOT" };
  }
  const lot = state.currentLot;
  if (lot.passedBy.includes(side)) return { ok: false, error: "ALREADY_PASSED" };

  const passedBy = [...lot.passedBy, side];
  const withPass: AuctionState = { ...state, currentLot: { ...lot, passedBy } };

  const other = otherSide(side);
  const noOneElseCanOutbid =
    lot.highestBidder === other || passedBy.includes(other) || !canStillBid(withPass, playersById, other);
  if (noOneElseCanOutbid) {
    return { ok: true, state: resolveLot(withPass, playersById, now) };
  }
  return { ok: true, state: withPass };
}

/** Called by the host/UI once real time passes the current lot's deadline with no further bids. */
export function tick(state: AuctionState, playersById: Map<string, Player>, now: number): AuctionState {
  if (state.status === "complete" || !state.currentLot) return state;
  if (now < state.currentLot.deadlineMs) return state;
  return resolveLot(state, playersById, now);
}

/** Awards the current lot to its highest bidder (if any), debits their budget, and opens the next lot. */
function resolveLot(state: AuctionState, playersById: Map<string, Player>, now: number): AuctionState {
  const lot = state.currentLot;
  if (!lot) return state;

  let sides = state.sides;
  if (lot.highestBidder && lot.highestBidderSlotId) {
    const side = lot.highestBidder;
    const sideState = sides[side];
    sides = {
      ...sides,
      [side]: {
        budgetRemaining: sideState.budgetRemaining - lot.highestBid,
        assignments: { ...sideState.assignments, [lot.highestBidderSlotId]: lot.playerId },
      },
    };
  }

  const unsold =
    !(lot.highestBidder && lot.highestBidderSlotId) && state.endsAtMs !== undefined
      ? [...(state.unsold ?? []), lot.playerId]
      : state.unsold;
  return openNextLot({ ...state, sides, currentLot: null, ...(unsold ? { unsold } : {}) }, playersById, now);
}

/**
 * One bid/pass/tick action in a room's append-only auction event log (Firebase-shaped: plain
 * JSON, a real `uid` plus the `side` it resolves to, and a server-resolved `at` timestamp so
 * replay is identical on every client). Produced by `src/firebase/rooms.ts`, consumed here --
 * this module still never imports Firebase itself.
 */
export interface AuctionEvent {
  uid: string;
  side: AuctionSide;
  type: "bid" | "pass" | "tick";
  slotId?: string;
  amount?: number;
  at: number;
}

/**
 * Replays an ordered event log over `initial` and returns the resulting state. Since there is no
 * server authority (no Cloud Functions, per section 2), both clients independently replay the
 * same event log through this pure reducer and are guaranteed to land on identical state -- the
 * same client-side-integrity approach section 6 already uses for match results. An event that is
 * no longer valid by the time it is replayed (e.g. two clients raced to bid and one lost) is
 * silently ignored rather than thrown, since the log itself is append-only and can't be edited
 * after the fact.
 */
export function replayAuctionEvents(
  initial: AuctionState,
  playersById: Map<string, Player>,
  events: AuctionEvent[],
): AuctionState {
  let state = initial;
  for (const event of events) {
    if (event.type === "bid" && event.slotId !== undefined && event.amount !== undefined) {
      const result = placeBid(state, playersById, event.side, event.slotId, event.amount, event.at);
      if (result.ok) state = result.state;
    } else if (event.type === "pass") {
      const result = passLot(state, playersById, event.side, event.at);
      if (result.ok) state = result.state;
    } else if (event.type === "tick") {
      state = tick(state, playersById, event.at);
    }
  }
  return state;
}

/**
 * Fills every side's still-open slots from `pool` so both XIs end up complete for the match
 * simulation. Call once `state.status` is "complete".
 *
 * Fairness rules (this used to pick the *cheapest* player, side A first, which left auto-filled
 * slots at roughly 61-65 rating and gave side B whatever A left behind):
 * - each pick is the best-rated eligible, unclaimed player a side can afford for any of its open
 *   slots (rating after the position penalty; the cheaper one wins a tie);
 * - a side never spends more on one slot than an even share of its remaining budget across its
 *   open slots, and always keeps the pool's cheapest price for each of its other open slots, so one pick can't
 *   starve the rest;
 * - the two sides alternate one pick at a time, and the side that goes first flips every round
 *   (A,B then B,A then A,B ...), so neither side systematically gets first choice.
 *
 * A slot is left `null` only if no eligible, affordable, unclaimed player exists for it -- a rare,
 * non-fatal edge case the UI should surface, not throw.
 */
export function autoFillRemaining(state: AuctionState, pool: Player[]): AuctionState {
  const taken = new Set<string>();
  for (const side of SIDES) {
    for (const playerId of Object.values(state.sides[side].assignments)) {
      if (playerId) taken.add(playerId);
    }
  }

  let sides = state.sides;

  const pickFor = (side: AuctionSide): boolean => {
    const sideState = sides[side];
    const slots = slotsOf(state, side);
    const open = openSlots(slots, sideState.assignments);
    if (open.length === 0) return false;

    const floor = state.reservePerSlotM ?? PRICE_MIN_M;
    const maxPrice = (slot: FormationSlot): number => {
      const reserve = reserveForOthers(state, slots, sideState.assignments, slot.id);
      const hardCap = sideState.budgetRemaining - reserve >= floor ? sideState.budgetRemaining - reserve : sideState.budgetRemaining;
      return Math.min(hardCap, Math.max(sideState.budgetRemaining / open.length, floor));
    };

    let best: { slotId: string; player: Player; value: number; price: number } | null = null;
    for (const slot of open) {
      for (const p of pool) {
        if (taken.has(p.id)) continue;
        const penalty = positionPenalty(slot.position, p.positions);
        if (penalty < POSITION_PENALTY.SAME_LINE) continue;
        const price = priceFor(p);
        if (price > maxPrice(slot) + 1e-9) continue;
        const value = p.rating * penalty;
        if (!best || value > best.value || (value === best.value && price < best.price)) {
          best = { slotId: slot.id, player: p, value, price };
        }
      }
    }
    if (!best) return false;

    taken.add(best.player.id);
    sides = {
      ...sides,
      [side]: {
        budgetRemaining: sideState.budgetRemaining - best.price,
        assignments: { ...sideState.assignments, [best.slotId]: best.player.id },
      },
    };
    return true;
  };

  // A side that can't fill any slot (nothing eligible/affordable) is dropped so the loop ends.
  const stuck = new Set<AuctionSide>();
  for (let round = 0; stuck.size < SIDES.length; round++) {
    const order = round % 2 === 0 ? SIDES : [...SIDES].reverse();
    for (const side of order) {
      if (stuck.has(side)) continue;
      if (!pickFor(side)) stuck.add(side);
    }
  }

  const autoFilled: Record<AuctionSide, string[]> = { A: [...(state.autoFilled?.A ?? [])], B: [...(state.autoFilled?.B ?? [])] };
  for (const side of SIDES) {
    for (const [slotId, playerId] of Object.entries(sides[side].assignments)) {
      if (playerId && !state.sides[side].assignments[slotId]) autoFilled[side].push(slotId);
    }
  }
  return { ...state, sides, autoFilled };
}
