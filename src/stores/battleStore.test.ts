import { describe, expect, it, vi } from "vitest";
import playersData from "../data/players.json";
import type { Player } from "../engine/types";
import { positionPenalty } from "../engine/strength";
import { POSITION_PENALTY } from "../engine/config";
import type { Room, RoomAuctionEvent } from "../firebase/rooms";

const mockForfeitRoom = vi.fn();
vi.mock("../firebase/rooms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../firebase/rooms")>();
  return { ...actual, forfeitRoom: (...args: unknown[]) => mockForfeitRoom(...args) };
});

const { deriveAuctionState, useBattleStore } = await import("./battleStore");

const PLAYERS_BY_ID = new Map((playersData as Player[]).map((p) => [p.id, p]));

function makeRoom(overrides: Partial<Room> = {}): Room {
  return {
    code: "ABCDE",
    mode: "budget",
    status: "building",
    seed: 42,
    budgetM: 500,
    hostUid: "host-uid",
    createdAt: 1000,
    players: {
      "host-uid": { name: "Host", formation: "4-3-3", team: {}, ready: false, online: true },
      "guest-uid": { name: "Guest", formation: "4-3-3", team: {}, ready: false, online: true },
    },
    ...overrides,
  };
}

describe("deriveAuctionState", () => {
  it("derives side from uid + room membership rather than trusting the event's own side field", () => {
    const room = makeRoom();
    const freshState = deriveAuctionState(room, []);
    expect(freshState).not.toBeNull();
    const lotPlayer = PLAYERS_BY_ID.get(freshState!.currentLot!.playerId)!;
    const eligibleSlot = freshState!.slots.find(
      (slot) => positionPenalty(slot.position, lotPlayer.positions) >= POSITION_PENALTY.SAME_LINE,
    )!;

    // "guest-uid" is really side B (joined second, isn't the host), but forges a bid event
    // claiming to be side "A" -- the attack this guards against is bidding away the HOST's
    // budget, or filling the HOST's slots, using the guest's own uid (which would pass a naive
    // "uid === auth.uid" check) paired with a false `side`.
    const forged: RoomAuctionEvent[] = [
      {
        uid: "guest-uid",
        side: "A",
        type: "bid",
        slotId: eligibleSlot.id,
        amount: freshState!.currentLot!.basePrice,
        at: 1500,
      },
    ];
    const honest: RoomAuctionEvent[] = [
      {
        uid: "guest-uid",
        side: "B",
        type: "bid",
        slotId: eligibleSlot.id,
        amount: freshState!.currentLot!.basePrice,
        at: 1500,
      },
    ];

    const forgedResult = deriveAuctionState(room, forged);
    const honestResult = deriveAuctionState(room, honest);

    expect(forgedResult).toEqual(honestResult);
    expect(forgedResult!.currentLot!.highestBidder).toBe("B");
    expect(forgedResult!.sides.A.budgetRemaining).toBe(500); // the host's budget is untouched by the forged event
  });

  it("drops an event from a uid that is not a participant of the room", () => {
    const room = makeRoom();
    const withStranger = deriveAuctionState(room, [{ uid: "stranger-uid", side: "A", type: "pass", at: 1500 }]);
    const withNone = deriveAuctionState(room, []);
    expect(withStranger).toEqual(withNone);
  });
});

// Section 6: "If a player is offline > 30s during building/playing, the other player wins by forfeit."
describe("checkForfeit", () => {
  function primeStore(room: Room) {
    useBattleStore.setState({ uid: "host-uid", roomId: "room-1", room: { id: "room-1", ...room } });
  }

  it("does nothing while the opponent is still online", () => {
    primeStore(makeRoom());
    useBattleStore.getState().checkForfeit();
    expect(mockForfeitRoom).not.toHaveBeenCalled();
  });

  it("does nothing during a 20s disconnect -- short of the 30s forfeit window", () => {
    const now = Date.now();
    primeStore(
      makeRoom({
        players: {
          "host-uid": { name: "Host", formation: "4-3-3", team: {}, ready: false, online: true },
          "guest-uid": { name: "Guest", formation: "4-3-3", team: {}, ready: false, online: false, offlineSince: now - 20_000 },
        },
      }),
    );
    useBattleStore.getState().checkForfeit();
    expect(mockForfeitRoom).not.toHaveBeenCalled();
  });

  it("forfeits the opponent once they've been offline for over 30s", () => {
    const now = Date.now();
    primeStore(
      makeRoom({
        players: {
          "host-uid": { name: "Host", formation: "4-3-3", team: {}, ready: false, online: true },
          "guest-uid": { name: "Guest", formation: "4-3-3", team: {}, ready: false, online: false, offlineSince: now - 31_000 },
        },
      }),
    );
    useBattleStore.getState().checkForfeit();
    expect(mockForfeitRoom).toHaveBeenCalledWith("room-1", "guest-uid");
  });

  it("does nothing once the room is already abandoned", () => {
    const now = Date.now();
    primeStore(
      makeRoom({
        status: "abandoned",
        players: {
          "host-uid": { name: "Host", formation: "4-3-3", team: {}, ready: false, online: true },
          "guest-uid": { name: "Guest", formation: "4-3-3", team: {}, ready: false, online: false, offlineSince: now - 60_000 },
        },
      }),
    );
    useBattleStore.getState().checkForfeit();
    expect(mockForfeitRoom).not.toHaveBeenCalled();
  });
});
