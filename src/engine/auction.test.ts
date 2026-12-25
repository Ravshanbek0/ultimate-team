import { describe, expect, it } from "vitest";
import { DUEL_PLAYERS } from "./duelPool";
import { FORMATIONS, type FormationName, type FormationSlot } from "./formations";
import type { Player } from "./types";
import { createRng } from "./rng";
import { priceFor } from "./pricing";
import { positionPenalty } from "./strength";
import { AUCTION_MIN_LOT_RATING, POSITION_LINES, POSITION_PENALTY } from "./config";
import {
  auctionPool,
  autoFillRemaining,
  createAuction,
  formationOf,
  passLot,
  placeBid,
  replayAuctionEvents,
  slotsOf,
  tick,
  type AuctionEvent,
  type AuctionLotState,
  type AuctionResult,
  type AuctionSideState,
  type AuctionState,
} from "./auction";

function makePlayer(
  id: string,
  rating: number,
  positions: Player["positions"] = ["CM"],
  overrides: Partial<Player> = {},
): Player {
  return { id, name: id, nation: "XXX", positions, rating, attack: rating, defense: rating, ...overrides };
}

const SLOTS: FormationSlot[] = [
  { id: "GK", position: "GK" },
  { id: "CB1", position: "CB" },
  { id: "CB2", position: "CB" },
  { id: "ST", position: "ST" },
];

function emptySide(budget: number): AuctionSideState {
  return { budgetRemaining: budget, assignments: { GK: null, CB1: null, CB2: null, ST: null } };
}

function makeState(overrides: Partial<AuctionState> = {}): AuctionState {
  return {
    formation: "4-3-3",
    slots: SLOTS,
    sides: { A: emptySide(500), B: emptySide(500) },
    lotQueue: [],
    currentLot: null,
    status: "bidding",
    ...overrides,
  };
}

describe("createAuction", () => {
  it("gives both sides the full budget and an empty XI, and opens the first lot", () => {
    const players = [makePlayer("p1", 80, ["ST"]), makePlayer("p2", 70, ["CB"])];
    const byId = new Map(players.map((p) => [p.id, p]));
    const rng = createRng("auction-init");
    const state = createAuction(rng, players, byId, "4-3-3", 500, 1000);

    expect(state.sides.A.budgetRemaining).toBe(500);
    expect(state.sides.B.budgetRemaining).toBe(500);
    expect(Object.values(state.sides.A.assignments).every((v) => v === null)).toBe(true);
    expect(state.status).toBe("bidding");
    expect(state.currentLot).not.toBeNull();
    expect(state.currentLot!.deadlineMs).toBe(1000 + 20_000);
    expect(state.currentLot!.basePrice).toBe(priceFor(byId.get(state.currentLot!.playerId)!));
  });

  it("is deterministic: the same seed produces the same lot order", () => {
    const players = Array.from({ length: 10 }, (_, i) => makePlayer(`p${i}`, 60 + i, ["CM"]));
    const byId = new Map(players.map((p) => [p.id, p]));
    const stateA = createAuction(createRng("same-seed"), players, byId, "4-3-3", 500, 0);
    const stateB = createAuction(createRng("same-seed"), players, byId, "4-3-3", 500, 0);
    expect(stateA.lotQueue).toEqual(stateB.lotQueue);
    expect(stateA.currentLot!.playerId).toBe(stateB.currentLot!.playerId);
  });
});

describe("placeBid", () => {
  it("accepts a valid first bid at the base price", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({ currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 } });

    const result = placeBid(state, byId, "A", "ST", 10, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.currentLot!.highestBid).toBe(10);
      expect(result.state.currentLot!.highestBidder).toBe("A");
      expect(result.state.currentLot!.highestBidderSlotId).toBe("ST");
    }
  });

  it("rejects a bid below the minimum (base price, then increment above the current high)", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({ currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 } });

    expect(placeBid(state, byId, "A", "ST", 9, 0)).toEqual({ ok: false, error: "BID_TOO_LOW" });

    const afterFirstBid = placeBid(state, byId, "A", "ST", 10, 0);
    if (!afterFirstBid.ok) throw new Error("expected first bid to succeed");
    expect(placeBid(afterFirstBid.state, byId, "B", "ST", 10, 0)).toEqual({ ok: false, error: "BID_TOO_LOW" });
    expect(placeBid(afterFirstBid.state, byId, "B", "ST", 11, 0).ok).toBe(true);
  });

  it("rejects a bid over budget", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({
      sides: { A: emptySide(5), B: emptySide(500) },
      currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 },
    });
    expect(placeBid(state, byId, "A", "ST", 10, 0)).toEqual({ ok: false, error: "INSUFFICIENT_BUDGET" });
  });

  it("rejects a bid that would leave less than $0.5M for each other open slot", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({
      sides: { A: emptySide(10), B: emptySide(500) },
      currentLot: { playerId: "striker", basePrice: 5, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 },
    });
    // 4 open slots: bidding for one must leave 3 x 0.5 = 1.5 for the other three.
    expect(placeBid(state, byId, "A", "ST", 9, 0)).toEqual({ ok: false, error: "INSUFFICIENT_RESERVE" });
    expect(placeBid(state, byId, "A", "ST", 8.5, 0).ok).toBe(true);
  });

  it("rejects a bid on a slot the lot's player is not eligible for", () => {
    const keeper = makePlayer("keeper", 80, ["GK"]);
    const byId = new Map([["keeper", keeper]]);
    const state = makeState({ currentLot: { playerId: "keeper", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 } });
    expect(placeBid(state, byId, "A", "ST", 10, 0)).toEqual({ ok: false, error: "PLAYER_NOT_ELIGIBLE_FOR_SLOT" });
  });

  it("rejects a bid on an already-filled slot", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({
      sides: { A: { budgetRemaining: 500, assignments: { GK: null, CB1: null, CB2: null, ST: "someone-else" } }, B: emptySide(500) },
      currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 },
    });
    expect(placeBid(state, byId, "A", "ST", 10, 0)).toEqual({ ok: false, error: "SLOT_ALREADY_FILLED" });
  });

  it("rejects the current highest bidder trying to outbid themselves", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({ currentLot: { playerId: "striker", basePrice: 10, highestBid: 10, highestBidder: "A", highestBidderSlotId: "ST", passedBy: [], deadlineMs: 20_000 } });
    expect(placeBid(state, byId, "A", "ST", 15, 0)).toEqual({ ok: false, error: "ALREADY_HIGHEST_BIDDER" });
  });

  it("rejects bidding once the auction is complete", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({ status: "complete", currentLot: null });
    expect(placeBid(state, byId, "A", "ST", 10, 0)).toEqual({ ok: false, error: "AUCTION_COMPLETE" });
  });

  it("extends the deadline (anti-snipe) only when the bid lands inside the window, by the extension amount, not a full reset", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({ currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 } });

    // Early bid (far from the 20_000 deadline): no extension.
    const early = placeBid(state, byId, "A", "ST", 10, 1000);
    if (!early.ok) throw new Error("expected bid to succeed");
    expect(early.state.currentLot!.deadlineMs).toBe(20_000);

    // Late bid inside the window (15s before the deadline): the other side gets a fresh 15s.
    const late = placeBid(early.state, byId, "B", "ST", 11, 16_000);
    if (!late.ok) throw new Error("expected bid to succeed");
    expect(late.state.currentLot!.deadlineMs).toBe(16_000 + 15_000);

    // A bid with exactly the window left also counts, so the answering side never has less than 15s.
    const edge = placeBid(early.state, byId, "B", "ST", 11, 5_000);
    if (!edge.ok) throw new Error("expected bid to succeed");
    expect(edge.state.currentLot!.deadlineMs).toBe(5_000 + 15_000);
  });
});

describe("passLot", () => {
  it("closes the lot immediately in the bidder's favor once the only other side passes", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const bid = placeBid(
      makeState({ currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 } }),
      byId,
      "A",
      "ST",
      10,
      0,
    );
    if (!bid.ok) throw new Error("expected bid to succeed");

    const result = passLot(bid.state, byId, "B", 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.sides.A.assignments.ST).toBe("striker");
      expect(result.state.sides.A.budgetRemaining).toBe(490);
      expect(result.state.status).toBe("complete"); // lot queue was empty, nothing left to open
    }
  });

  it("leaves the lot unsold when both sides pass with no bids", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({
      lotQueue: ["next-player"],
      currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 },
    });
    const afterFirstPass = passLot(state, byId, "A", 0);
    if (!afterFirstPass.ok) throw new Error("expected pass to succeed");
    expect(afterFirstPass.state.currentLot!.playerId).toBe("striker"); // still waiting on B

    const nextPlayer = makePlayer("next-player", 65, ["CB"]);
    byId.set("next-player", nextPlayer);
    const afterSecondPass = passLot(afterFirstPass.state, byId, "B", 0);
    if (!afterSecondPass.ok) throw new Error("expected pass to succeed");
    expect(afterSecondPass.state.sides.A.assignments.ST).toBeNull();
    expect(afterSecondPass.state.sides.B.assignments.ST).toBeNull();
    expect(afterSecondPass.state.currentLot!.playerId).toBe("next-player");
  });

  it("rejects passing twice on the same lot", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({ currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: ["A"], deadlineMs: 20_000 } });
    expect(passLot(state, byId, "A", 0)).toEqual({ ok: false, error: "ALREADY_PASSED" });
  });
});

describe("tick", () => {
  it("is a no-op before the deadline", () => {
    const state = makeState({ currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 } });
    const byId = new Map([["striker", makePlayer("striker", 80, ["ST"])]]);
    expect(tick(state, byId, 19_999)).toBe(state);
  });

  it("resolves the lot once the deadline has passed", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const bid = placeBid(
      makeState({ currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 } }),
      byId,
      "A",
      "ST",
      10,
      0,
    );
    if (!bid.ok) throw new Error("expected bid to succeed");
    const resolved = tick(bid.state, byId, 20_000);
    expect(resolved.sides.A.assignments.ST).toBe("striker");
    expect(resolved.status).toBe("complete");
  });
});

describe("lot skipping", () => {
  it("skips a queued lot neither side can use (e.g. a goalkeeper once both GK slots are filled)", () => {
    const keeper = makePlayer("extra-keeper", 70, ["GK"]);
    const striker = makePlayer("striker", 75, ["ST"]);
    const nextCb = makePlayer("next-cb", 65, ["CB"]);
    const byId = new Map([
      ["extra-keeper", keeper],
      ["striker", striker],
      ["next-cb", nextCb],
    ]);
    const state = makeState({
      sides: {
        A: { budgetRemaining: 500, assignments: { GK: "already-here", CB1: null, CB2: null, ST: null } },
        B: { budgetRemaining: 500, assignments: { GK: "already-here-2", CB1: null, CB2: null, ST: null } },
      },
      // "extra-keeper" is next in the queue, but neither side has an open GK slot any more.
      lotQueue: ["extra-keeper", "next-cb"],
      currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 0 },
    });
    // Both sides pass on "striker" with no bids; resolving it should open the next lot,
    // skipping "extra-keeper" (un-bidable) straight through to "next-cb".
    const afterA = passLot(state, byId, "A", 0);
    if (!afterA.ok) throw new Error("expected pass to succeed");
    const afterB = passLot(afterA.state, byId, "B", 0);
    if (!afterB.ok) throw new Error("expected pass to succeed");
    expect(afterB.state.currentLot!.playerId).toBe("next-cb");
    expect(afterB.state.lotQueue).toEqual([]);
  });
});

describe("replayAuctionEvents", () => {
  it("reaches the same final state as applying the actions directly", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const initial = makeState({
      lotQueue: [],
      currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 },
    });

    const events: AuctionEvent[] = [
      { uid: "uid-a", side: "A", type: "bid", slotId: "ST", amount: 10, at: 0 },
      { uid: "uid-b", side: "B", type: "bid", slotId: "ST", amount: 11, at: 1000 },
      { uid: "uid-a", side: "A", type: "pass", at: 2000 },
    ];
    const replayed = replayAuctionEvents(initial, byId, events);
    expect(replayed.sides.B.assignments.ST).toBe("striker");
    expect(replayed.sides.B.budgetRemaining).toBe(489);
  });

  it("silently ignores an event that is no longer valid when replayed (a lost race)", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const initial = makeState({
      lotQueue: [],
      currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 },
    });

    // Both sides raced to place the opening bid; "A"'s event sorts first in the log, so "B"'s
    // identical bid is now below the minimum and must be a no-op, not a crash.
    const events: AuctionEvent[] = [
      { uid: "uid-a", side: "A", type: "bid", slotId: "ST", amount: 10, at: 0 },
      { uid: "uid-b", side: "B", type: "bid", slotId: "ST", amount: 10, at: 0 },
    ];
    const replayed = replayAuctionEvents(initial, byId, events);
    expect(replayed.currentLot!.highestBidder).toBe("A");
    expect(replayed.currentLot!.highestBid).toBe(10);
  });

  it("resolves an expired lot via a replayed tick event", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const initial = makeState({
      lotQueue: [],
      currentLot: { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 },
    });
    const events: AuctionEvent[] = [
      { uid: "uid-a", side: "A", type: "bid", slotId: "ST", amount: 10, at: 0 },
      { uid: "uid-a", side: "A", type: "tick", at: 20_000 },
    ];
    const replayed = replayAuctionEvents(initial, byId, events);
    expect(replayed.sides.A.assignments.ST).toBe("striker");
    expect(replayed.status).toBe("complete");
  });
});

describe("autoFillRemaining", () => {
  it("fills every open slot, never assigns a player to both sides, and respects budgets", () => {
    const pool = [
      makePlayer("gk-1", 50, ["GK"]),
      makePlayer("gk-2", 50, ["GK"]),
      makePlayer("cb-1", 50, ["CB"]),
      makePlayer("cb-2", 50, ["CB"]),
      makePlayer("cb-3", 50, ["CB"]),
      makePlayer("cb-4", 50, ["CB"]),
      makePlayer("st-1", 50, ["ST"]),
      makePlayer("st-2", 50, ["ST"]),
    ];
    const state = makeState({
      sides: {
        A: { budgetRemaining: 3, assignments: { GK: null, CB1: null, CB2: null, ST: null } },
        B: { budgetRemaining: 500, assignments: { GK: null, CB1: null, CB2: null, ST: null } },
      },
      status: "complete",
      currentLot: null,
    });

    const result = autoFillRemaining(state, pool);
    expect(Object.values(result.sides.A.assignments).every((v) => v !== null)).toBe(true);
    expect(Object.values(result.sides.B.assignments).every((v) => v !== null)).toBe(true);
    const allAssigned = [...Object.values(result.sides.A.assignments), ...Object.values(result.sides.B.assignments)];
    expect(new Set(allAssigned).size).toBe(allAssigned.length);
    expect(result.sides.A.budgetRemaining).toBeGreaterThanOrEqual(0);
    expect(result.sides.A.budgetRemaining).toBeLessThanOrEqual(3);
  });

  it("prefers the best-rated affordable player over the cheapest", () => {
    const pool = [
      makePlayer("cheap-cb", 50, ["CB"]),
      makePlayer("good-cb", 80, ["CB"]),
      makePlayer("gk-1", 50, ["GK"]),
    ];
    const state = makeState({
      slots: [{ id: "CB1", position: "CB" }],
      sides: { A: { budgetRemaining: 500, assignments: { CB1: null } }, B: { budgetRemaining: 0, assignments: { CB1: "x" } } },
      status: "complete",
      currentLot: null,
    });
    const result = autoFillRemaining(state, pool);
    expect(result.sides.A.assignments.CB1).toBe("good-cb");
  });

  it("alternates which side gets first choice instead of always serving A first", () => {
    // Two identical CB slots per side, two equally strong top CBs and two weak ones. With "A first
    // every round" A would take both strong CBs; with snake order each side gets one.
    const pool = [
      makePlayer("top-1", 80, ["CB"]),
      makePlayer("top-2", 80, ["CB"]),
      makePlayer("weak-1", 50, ["CB"]),
      makePlayer("weak-2", 50, ["CB"]),
    ];
    const slots = [
      { id: "CB1", position: "CB" as const },
      { id: "CB2", position: "CB" as const },
    ];
    const state = makeState({
      slots,
      sides: {
        A: { budgetRemaining: 500, assignments: { CB1: null, CB2: null } },
        B: { budgetRemaining: 500, assignments: { CB1: null, CB2: null } },
      },
      status: "complete",
      currentLot: null,
    });
    const result = autoFillRemaining(state, pool);
    const strong = (ids: (string | null)[]) => ids.filter((id) => id?.startsWith("top")).length;
    expect(strong(Object.values(result.sides.A.assignments))).toBe(1);
    expect(strong(Object.values(result.sides.B.assignments))).toBe(1);
  });

  it("keeps a reserve so one expensive pick can't leave another open slot empty", () => {
    const pool = [
      makePlayer("star-cb", 94, ["CB"]),
      makePlayer("cheap-cb", 50, ["CB"]),
      makePlayer("cheap-st", 50, ["ST"]),
    ];
    const state = makeState({
      slots: [
        { id: "CB1", position: "CB" },
        { id: "ST", position: "ST" },
      ],
      sides: { A: { budgetRemaining: 500, assignments: { CB1: null, ST: null } }, B: { budgetRemaining: 0, assignments: { CB1: "x", ST: "y" } } },
      status: "complete",
      currentLot: null,
    });
    const result = autoFillRemaining(state, pool);
    expect(result.sides.A.assignments.CB1).toBe("star-cb");
    expect(result.sides.A.assignments.ST).toBe("cheap-st");
  });

  it("leaves a slot null rather than throwing when nothing affordable/eligible remains", () => {
    const pool = [makePlayer("pricey-cb", 94, ["CB"])];
    const state = makeState({
      sides: { A: { budgetRemaining: 0, assignments: { GK: null, CB1: null, CB2: null, ST: null } }, B: emptySide(500) },
      status: "complete",
      currentLot: null,
    });
    const result = autoFillRemaining(state, pool);
    expect(result.sides.A.assignments.CB1).toBeNull();
  });
});

describe("auctionPool and position-aware reserve", () => {
  it("keeps only players rated at least AUCTION_MIN_LOT_RATING", () => {
    const players = [
      makePlayer("low", AUCTION_MIN_LOT_RATING - 1),
      makePlayer("edge", AUCTION_MIN_LOT_RATING),
      makePlayer("high", 90),
    ];
    expect(auctionPool(players).map((p) => p.id)).toEqual(["edge", "high"]);
  });

  it("createAuction records a reserve per position from the pool's own prices", () => {
    const pool = [
      makePlayer("gk1", 76, ["GK"]),
      makePlayer("cb1", 76, ["CB"]),
      makePlayer("cb2", 90, ["CB"]),
      makePlayer("st1", 76, ["ST"]),
    ];
    const byId = new Map(pool.map((p) => [p.id, p]));
    const state = createAuction(createRng("reserve"), pool, byId, "4-3-3", 100, 0);
    expect(state.reservePerSlotM).toBeCloseTo(Math.min(...pool.map(priceFor)));
    // Only two eligible CBs: the reserve is the dearer of them, not the cheapest.
    expect(state.reserveByPosition?.CB).toBeCloseTo(priceFor(pool[2]));
    expect(state.reserveByPosition?.GK).toBeCloseTo(priceFor(pool[0]));
  });

  it("a bid must leave each other open slot its own position's reserve", () => {
    const striker = makePlayer("striker", 80, ["ST"]);
    const byId = new Map([["striker", striker]]);
    const state = makeState({
      sides: { A: emptySide(40), B: emptySide(500) },
      reserveByPosition: { GK: 10, CB: 10, ST: 1 },
      currentLot: { playerId: "striker", basePrice: 5, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 },
    });
    // The other three open slots (GK, CB, CB) need 30 between them.
    expect(placeBid(state, byId, "A", "ST", 11, 0)).toEqual({ ok: false, error: "INSUFFICIENT_RESERVE" });
    expect(placeBid(state, byId, "A", "ST", 10, 0).ok).toBe(true);
  });
});

describe("closing a lot as soon as nothing is left to wait for", () => {
  const striker = makePlayer("striker", 80, ["ST"]);
  const next = makePlayer("next", 78, ["CB"]);
  const byId = new Map([["striker", striker], ["next", next]]);
  const lot: AuctionLotState = { playerId: "striker", basePrice: 10, highestBid: 0, highestBidder: null, highestBidderSlotId: null, passedBy: [], deadlineMs: 20_000 };

  it("a bid wins at once when the other side has already passed", () => {
    const state = makeState({ lotQueue: ["next"], currentLot: { ...lot, passedBy: ["B"] } });
    const result = placeBid(state, byId, "A", "ST", 12, 1000);
    if (!result.ok) throw new Error("expected bid to succeed");
    expect(result.state.sides.A.assignments.ST).toBe("striker");
    expect(result.state.sides.A.budgetRemaining).toBe(500 - 12);
    expect(result.state.currentLot?.playerId).toBe("next"); // moved on without waiting for the deadline
  });

  it("order does not matter: bid first, other side passes afterwards, same result", () => {
    const state = makeState({ lotQueue: ["next"], currentLot: { ...lot } });
    const bid = placeBid(state, byId, "A", "ST", 12, 1000);
    if (!bid.ok) throw new Error("expected bid to succeed");
    const passed = passLot(bid.state, byId, "B", 2000);
    if (!passed.ok) throw new Error("expected pass to succeed");
    expect(passed.state.sides.A.assignments.ST).toBe("striker");
    expect(passed.state.currentLot?.playerId).toBe("next");
  });

  it("the lot stays open while the other side could still outbid", () => {
    const state = makeState({ lotQueue: ["next"], currentLot: { ...lot } });
    const result = placeBid(state, byId, "A", "ST", 12, 1000);
    if (!result.ok) throw new Error("expected bid to succeed");
    expect(result.state.currentLot?.playerId).toBe("striker");
    expect(result.state.sides.A.assignments.ST).toBeNull();
  });

  it("a bid wins at once when the other side cannot afford a higher bid", () => {
    const state = makeState({
      sides: { A: emptySide(500), B: emptySide(12) },
      lotQueue: ["next"],
      currentLot: { ...lot },
    });
    // B's reserve for its 3 other open slots is 1.5 (default floor), so it can bid at most 10.5, below 13.
    const result = placeBid(state, byId, "A", "ST", 12, 1000);
    if (!result.ok) throw new Error("expected bid to succeed");
    expect(result.state.sides.A.assignments.ST).toBe("striker");
  });

  it("a bid wins at once when the other side has no open slot the player fits", () => {
    const full: AuctionSideState = { budgetRemaining: 500, assignments: { GK: "x", CB1: "x", CB2: "x", ST: "y" } };
    const state = makeState({ sides: { A: emptySide(500), B: full }, lotQueue: ["next"], currentLot: { ...lot } });
    const result = placeBid(state, byId, "A", "ST", 10, 1000);
    if (!result.ok) throw new Error("expected bid to succeed");
    expect(result.state.sides.A.assignments.ST).toBe("striker");
  });
});

describe("every formation can be auctioned on the real 80+ pool", () => {
  it("the 1v1 pool is 80+, spans the Champions League clubs, and has plenty of players in every line", () => {
    const pool = auctionPool(DUEL_PLAYERS);
    expect(AUCTION_MIN_LOT_RATING).toBe(80);
    expect(pool.every((p) => p.rating >= 80)).toBe(true);
    expect(pool.length).toBeGreaterThanOrEqual(150);
    const line = (p: Player) => POSITION_LINES[p.positions[0]];
    // the biggest need of any formation pair is 5 defenders and 5 midfielders per side
    expect(pool.filter((p) => line(p) === "GK").length).toBeGreaterThanOrEqual(15);
    expect(pool.filter((p) => line(p) === "DEF").length).toBeGreaterThanOrEqual(40);
    expect(pool.filter((p) => line(p) === "MID").length).toBeGreaterThanOrEqual(35);
    expect(pool.filter((p) => line(p) === "FWD").length).toBeGreaterThanOrEqual(35);
    // players of at least 20 different clubs are on offer (the club is on the player)
    expect(new Set(pool.map((p) => p.club).filter(Boolean)).size).toBeGreaterThanOrEqual(20);
  });

  const real = auctionPool(DUEL_PLAYERS);
  const realById = new Map(real.map((p) => [p.id, p]));
  const names = Object.keys(FORMATIONS) as FormationName[];

  // Side A plays each formation in turn; side B always plays a different one (the next in the list).
  names.forEach((formation, i) => {
    const other = names[(i + 1) % names.length];
    it(`${formation} vs ${other}: a simple bidding bot ends with two complete, distinct XIs`, () => {
      for (const seed of ["f1", "f2", "f3"]) {
        let state = createAuction(createRng(`${formation}-${seed}`), real, realById, { A: formation, B: other }, 280, 0);
        expect(formationOf(state, "A")).toBe(formation);
        expect(formationOf(state, "B")).toBe(other);
        let now = 0;
        for (let guard = 0; state.status !== "complete" && guard < 2000; guard++) {
          const lot = state.currentLot;
          if (!lot) break;
          now += 1000;
          const bidder = guard % 2 === 0 ? "A" : "B";
          // The bidder offers the base price on its first open slot the player fits; the other side then passes.
          let next: AuctionResult = { ok: false, error: "INVALID_SLOT" };
          for (const slot of slotsOf(state, bidder)) {
            next = placeBid(state, realById, bidder, slot.id, lot.basePrice, now);
            if (next.ok) break;
          }
          if (!next.ok) {
            next = passLot(state, realById, "A", now);
            if (next.ok) next = passLot(next.state, realById, "B", now);
          } else if (next.state.currentLot?.playerId === lot.playerId) {
            const passed = passLot(next.state, realById, bidder === "A" ? "B" : "A", now);
            if (passed.ok) next = passed;
          }
          state = next.ok ? next.state : tick(state, realById, now + 60_000);
        }
        const done = autoFillRemaining({ ...state, status: "complete", currentLot: null }, real);
        for (const side of ["A", "B"] as const) {
          for (const slot of slotsOf(done, side)) expect(done.sides[side].assignments[slot.id]).toBeTruthy();
        }
        const all = [...Object.values(done.sides.A.assignments), ...Object.values(done.sides.B.assignments)];
        expect(new Set(all).size).toBe(all.length);
        expect(all).toHaveLength(22);
      }
    });
  });

  it("a slot that exists only in the other side's formation is rejected", () => {
    const state = createAuction(createRng("mix"), real, realById, { A: "4-3-3", B: "5-3-2" }, 280, 0);
    const onlyB = slotsOf(state, "B").find((s) => !slotsOf(state, "A").some((a) => a.id === s.id));
    expect(onlyB).toBeDefined();
    const lot = state.currentLot!;
    expect(placeBid(state, realById, "A", onlyB!.id, lot.basePrice, 0)).toEqual({ ok: false, error: "INVALID_SLOT" });
  });

  it("without per-side data both sides share `slots` (older states keep working)", () => {
    const state = makeState();
    expect(slotsOf(state, "A")).toBe(state.slots);
    expect(slotsOf(state, "B")).toBe(state.slots);
    expect(formationOf(state, "B")).toBe("4-3-3");
  });
});

describe("the overall auction clock", () => {
  const a = makePlayer("a", 80, ["ST"]);
  const b = makePlayer("b", 78, ["CB"]);
  const byId = new Map([["a", a], ["b", b]]);
  const pool = [a, b];

  it("caps every lot's deadline at the end of the whole auction", () => {
    const state = createAuction(createRng("clock"), pool, byId, "4-3-3", 100, 1000, 10_000);
    expect(state.endsAtMs).toBe(11_000);
    expect(state.currentLot!.deadlineMs).toBe(11_000); // 20 s lot, but only 10 s of auction left
  });

  it("a bid's anti-snipe extension cannot run past the end either", () => {
    const state = createAuction(createRng("clock2"), pool, byId, "4-3-3", 5000, 0, 25_000);
    const lot = state.currentLot!;
    const slot = slotsOf(state, "A").find((s) => positionPenalty(s.position, byId.get(lot.playerId)!.positions) >= POSITION_PENALTY.SAME_LINE)!;
    const r = placeBid(state, byId, "A", slot.id, lot.basePrice, 19_000);
    if (!r.ok) throw new Error("expected bid to succeed");
    expect(r.state.currentLot!.deadlineMs).toBeLessThanOrEqual(25_000);
  });

  it("at the end the current lot is settled and the auction completes, with open slots left for the auto-fill", () => {
    const state = createAuction(createRng("clock3"), pool, byId, "4-3-3", 5000, 0, 5_000);
    const lot = state.currentLot!;
    const slot = slotsOf(state, "A").find((s) => positionPenalty(s.position, byId.get(lot.playerId)!.positions) >= POSITION_PENALTY.SAME_LINE)!;
    const bid = placeBid(state, byId, "A", slot.id, lot.basePrice, 1_000);
    if (!bid.ok) throw new Error("expected bid to succeed");
    const ended = tick(bid.state, byId, 5_000);
    expect(ended.status).toBe("complete");
    expect(ended.currentLot).toBeNull();
    expect(ended.sides.A.assignments[slot.id]).toBe(lot.playerId); // the standing bid was honoured
    expect(Object.values(ended.sides.A.assignments).some((v) => v === null)).toBe(true);
  });

  it("rejects bids after the end", () => {
    const state = createAuction(createRng("clock4"), pool, byId, "4-3-3", 100, 0, 5_000);
    const lot = state.currentLot!;
    const slot = slotsOf(state, "A")[0];
    expect(placeBid(state, byId, "A", slot.id, lot.basePrice, 5_001)).toEqual({ ok: false, error: "AUCTION_COMPLETE" });
  });

  it("without a limit nothing changes (older rooms)", () => {
    const state = createAuction(createRng("clock5"), pool, byId, "4-3-3", 100, 0);
    expect(state.endsAtMs).toBeUndefined();
    expect(state.currentLot!.deadlineMs).toBe(20_000);
  });

  it("autoFillRemaining records which slots the computer filled", () => {
    const real = auctionPool(DUEL_PLAYERS);
    const byRealId = new Map(real.map((p) => [p.id, p]));
    const start = createAuction(createRng("af"), real, byRealId, "4-4-2", 280, 0, 1_000);
    const done = autoFillRemaining(tick(start, byRealId, 1_000), real);
    expect(done.autoFilled!.A).toHaveLength(11);
    expect(done.autoFilled!.B).toHaveLength(11);
    expect(done.autoFilled!.A.every((id) => done.sides.A.assignments[id])).toBe(true);
  });
});

describe("an auction with a clock lasts as long as the clock", () => {
  const players = [
    makePlayer("st1", 80, ["ST"]),
    makePlayer("st2", 78, ["ST"]),
    makePlayer("cb1", 77, ["CB"]),
    makePlayer("gk1", 76, ["GK"], { gk: 76 }),
  ];
  const byId = new Map(players.map((p) => [p.id, p]));
  const lot = (playerId: string, deadlineMs: number): AuctionLotState => ({
    playerId,
    basePrice: 10,
    highestBid: 0,
    highestBidder: null,
    highestBidderSlotId: null,
    passedBy: [],
    deadlineMs,
  });
  /** Both sides pass on the current lot, `gapMs` of real time after each other. */
  function bothPass(state: AuctionState, at: number): AuctionState {
    const a = passLot(state, byId, "A", at);
    if (!a.ok) throw new Error(a.error);
    const b = passLot(a.state, byId, "B", at + 1000);
    if (!b.ok) throw new Error(b.error);
    return b.state;
  }

  it("brings unsold players back when the queue runs out and there is still time", () => {
    let state = makeState({ endsAtMs: 600_000, lotQueue: ["st2"], currentLot: lot("st1", 20_000) });
    state = bothPass(state, 1000); // st1 unsold, st2 comes up
    expect(state.currentLot!.playerId).toBe("st2");
    state = bothPass(state, 5000); // st2 unsold too: the queue is empty, but the clock is not
    expect(state.status).toBe("bidding");
    expect(state.currentLot!.playerId).toBe("st1"); // the first unsold player comes back first
    expect(state.lotQueue).toEqual(["st2"]);
  });

  it("never offers a player again once somebody bought him", () => {
    let state = makeState({ endsAtMs: 600_000, lotQueue: ["st2"], currentLot: lot("st1", 20_000) });
    const bid = placeBid(state, byId, "A", "ST", 12, 1000);
    if (!bid.ok) throw new Error(bid.error);
    const passed = passLot(bid.state, byId, "B", 2000); // the other side lets him go: st1 is sold to A
    if (!passed.ok) throw new Error(passed.error);
    state = passed.state;
    expect(state.sides.A.assignments.ST).toBe("st1");
    expect(state.currentLot!.playerId).toBe("st2");
    state = bothPass(state, 5000); // st2 unsold: the only one to come back
    expect(state.currentLot!.playerId).toBe("st2");
    expect(state.lotQueue).toEqual([]);
  });

  it("only brings back players somebody could still use", () => {
    // side A has its ST filled and B too: st1 and st2 are of no use to anyone any more, cb1 is
    const full = { budgetRemaining: 400, assignments: { GK: null, CB1: null, CB2: null, ST: "someone" } };
    let state = makeState({ endsAtMs: 600_000, sides: { A: full, B: { ...full } }, unsold: ["st1", "st2"], lotQueue: [], currentLot: lot("cb1", 20_000) });
    const bid = placeBid(state, byId, "A", "CB1", 12, 1000);
    if (!bid.ok) throw new Error(bid.error);
    const sold = passLot(bid.state, byId, "B", 2000); // cb1 is sold to A
    if (!sold.ok) throw new Error(sold.error);
    expect(sold.state.sides.A.assignments.CB1).toBe("cb1");
    expect(sold.state.status).toBe("complete"); // st1 and st2 are unsold but nobody has a slot for them
  });

  it("ends at the clock, not before: a whole stream of passes keeps the auction going", () => {
    const pool = Array.from({ length: 40 }, (_, i) => makePlayer(`p${i}`, 76 + (i % 10), i % 5 === 0 ? ["GK"] : i % 2 ? ["CB"] : ["ST"], i % 5 === 0 ? { gk: 80 } : {}));
    const poolById = new Map(pool.map((p) => [p.id, p]));
    let state = createAuction(createRng("clock-run"), pool, poolById, "4-3-3", 500, 0, 600_000);
    let now = 0;
    let lots = 0;
    while (state.status === "bidding" && lots < 400 && now < 590_000) {
      const a = passLot(state, poolById, "A", now);
      if (!a.ok) throw new Error(a.error);
      const b = passLot(a.state, poolById, "B", now + 1500);
      if (!b.ok) throw new Error(b.error);
      state = b.state;
      now += 4000;
      lots += 1;
    }
    // 40 players, 4 seconds each: the queue is gone after 160 s, yet the auction is still open at 590 s
    expect(lots).toBeGreaterThan(100);
    expect(state.status).toBe("bidding");
    expect(state.currentLot).not.toBeNull();
    const done = tick(state, poolById, 600_000);
    expect(done.status).toBe("complete");
  });

  it("keeps the old behaviour without a clock: the auction ends when the queue runs out", () => {
    let state = makeState({ lotQueue: ["st2"], currentLot: lot("st1", 20_000) });
    state = bothPass(state, 1000);
    state = bothPass(state, 5000);
    expect(state.status).toBe("complete");
    expect(state.unsold).toBeUndefined();
  });
});
