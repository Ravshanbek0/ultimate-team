import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playersData from "../data/players.json";
import type { Player } from "../engine/types";
import { priceFor } from "../engine/pricing";
import { positionPenalty } from "../engine/strength";
import { POSITION_PENALTY } from "../engine/config";
import type { Room, RoomAuctionEvent, RoomWithId } from "../firebase/rooms";

/**
 * Two real `battleStore` instances (one per player, each with its own module graph) talking
 * through a shared in-memory stand-in for the Realtime Database, so the whole 1v1 flow -- host,
 * join, bidding, passing, reload, auto-fill and the final match -- runs end to end without Firebase.
 */

const PLAYERS = playersData as Player[];
type Listener<T> = (value: T) => void;

class FakeDatabase {
  rooms = new Map<string, Room>();
  events = new Map<string, RoomAuctionEvent[]>();
  roomListeners = new Map<string, Set<Listener<RoomWithId | null>>>();
  eventListeners = new Map<string, Set<Listener<RoomAuctionEvent[]>>>();
  nextId = 1;

  snapshot(roomId: string): RoomWithId | null {
    const room = this.rooms.get(roomId);
    return room ? ({ id: roomId, ...structuredClone(room) } as RoomWithId) : null;
  }

  notifyRoom(roomId: string): void {
    queueMicrotask(() => this.roomListeners.get(roomId)?.forEach((cb) => cb(this.snapshot(roomId))));
  }

  notifyEvents(roomId: string): void {
    queueMicrotask(() =>
      this.eventListeners.get(roomId)?.forEach((cb) => cb(structuredClone(this.events.get(roomId) ?? []))),
    );
  }

  patchPlayer(roomId: string, uid: string, patch: Partial<Room["players"][string]>): void {
    const room = this.rooms.get(roomId)!;
    room.players[uid] = { ...room.players[uid], ...patch };
    this.notifyRoom(roomId);
  }
}

function rejects(): never {
  throw new Error("unexpected call");
}

async function makeClient(db: FakeDatabase, uid: string) {
  vi.resetModules();
  vi.doMock("../firebase/auth", () => ({
    getCurrentUser: () => ({ uid }),
    subscribeToAuthUser: (cb: Listener<{ uid: string } | null>) => {
      cb({ uid });
      return () => undefined;
    },
    signInWithEmail: rejects,
    signUpWithEmail: rejects,
  }));
  vi.doMock("../firebase/rooms", async () => {
    const actual = await vi.importActual<typeof import("../firebase/rooms")>("../firebase/rooms");
    return {
      ...actual,
      createRoom: async (hostUid: string, name: string, formation: string, budgetM: number) => {
        const roomId = `room${db.nextId++}`;
        db.rooms.set(roomId, {
          code: "ABCDE",
          mode: "budget",
          status: "waiting",
          seed: 424242,
          budgetM,
          hostUid,
          createdAt: Date.now(),
          players: { [hostUid]: { name, formation, team: {}, ready: false, online: true } },
        } as unknown as Room);
        db.events.set(roomId, []);
        return { roomId, code: "ABCDE" };
      },
      joinRoomByCode: async (joinUid: string, name: string, code: string) => {
        const found = [...db.rooms.entries()].find(([, r]) => r.code === code);
        if (!found) return { error: "NOT_FOUND" };
        const [roomId, room] = found;
        if (!room.players[joinUid]) {
          room.players[joinUid] = { name, formation: room.players[room.hostUid].formation, team: {}, ready: false, online: true };
          room.status = "building";
          db.notifyRoom(roomId);
        }
        return { roomId };
      },
      rejoinRoom: async (rejoinUid: string, roomId: string) => {
        const room = db.rooms.get(roomId);
        return Boolean(room?.players[rejoinUid]) && room!.status !== "abandoned";
      },
      subscribeToRoom: (roomId: string, cb: Listener<RoomWithId | null>) => {
        const set = db.roomListeners.get(roomId) ?? new Set();
        db.roomListeners.set(roomId, set);
        set.add(cb);
        queueMicrotask(() => cb(db.snapshot(roomId)));
        return () => set.delete(cb);
      },
      subscribeToAuctionEvents: (roomId: string, cb: Listener<RoomAuctionEvent[]>) => {
        const set = db.eventListeners.get(roomId) ?? new Set();
        db.eventListeners.set(roomId, set);
        set.add(cb);
        queueMicrotask(() => cb(structuredClone(db.events.get(roomId) ?? [])));
        return () => set.delete(cb);
      },
      submitAuctionEvent: async (roomId: string, event: Omit<RoomAuctionEvent, "at">) => {
        db.events.get(roomId)!.push({ ...event, at: Date.now() } as RoomAuctionEvent);
        db.notifyEvents(roomId);
      },
      writeFinalTeam: async (roomId: string, writerUid: string, team: Record<string, string | null>) =>
        db.patchPlayer(roomId, writerUid, { team, ready: true }),
      setRoomStatus: async (roomId: string, status: Room["status"]) => {
        db.rooms.get(roomId)!.status = status;
        db.notifyRoom(roomId);
      },
      forfeitRoom: async () => undefined,
      writeResultHash: async (roomId: string, writerUid: string, hash: string) =>
        db.patchPlayer(roomId, writerUid, { resultHash: hash }),
    };
  });
  const mod = await import("./battleStore");
  mod.useBattleStore.setState({ uid });
  return mod;
}

type Client = Awaited<ReturnType<typeof makeClient>>;

const flush = () => vi.advanceTimersByTimeAsync(0);

async function step(ms = 1000) {
  await vi.advanceTimersByTimeAsync(ms);
}

/** A simple bidder: wants a player when the price is within a noisy multiple of its list price. */
async function playTurn(client: Client, salt: number): Promise<void> {
  const store = client.useBattleStore;
  const { auctionState, mySide } = store.getState();
  const lot = auctionState?.currentLot;
  if (!auctionState || !mySide || !lot || auctionState.status !== "bidding") return;
  if (lot.passedBy.includes(mySide) || lot.highestBidder === mySide) return;
  const player = PLAYERS.find((p) => p.id === lot.playerId)!;
  const minBid = lot.highestBid > 0 ? lot.highestBid + 1 : lot.basePrice;
  const slot = auctionState.slots.find(
    (s) => !auctionState.sides[mySide].assignments[s.id] && positionPenalty(s.position, player.positions) >= POSITION_PENALTY.SAME_LINE,
  );
  const want = priceFor(player) * (0.75 + ((salt * 37) % 100) / 100);
  if (slot && minBid <= want) store.getState().bid(slot.id, Math.ceil(minBid));
  else store.getState().pass();
  await flush();
}

async function playWholeAuction(host: Client, guest: Client): Promise<void> {
  for (let i = 0; i < 4000; i++) {
    const hostState = host.useBattleStore.getState().auctionState;
    if (hostState?.status === "complete") return;
    const before = hostState?.currentLot?.playerId;
    await playTurn(i % 2 === 0 ? host : guest, i);
    await playTurn(i % 2 === 0 ? guest : host, i + 1);
    await step(500);
    if (host.useBattleStore.getState().auctionState?.currentLot?.playerId === before) {
      // nobody moved the lot on: let its clock run out and tick, as the UI's 1-second poll does
      await step(21_000);
      host.useBattleStore.getState().tickIfExpired();
      guest.useBattleStore.getState().tickIfExpired();
      await flush();
    }
  }
  throw new Error("auction did not finish");
}

async function startRoom(db: FakeDatabase) {
  const host = await makeClient(db, "host-uid");
  await host.useBattleStore.getState().hostRoom("Host", "4-3-3", 250);
  const guest = await makeClient(db, "guest-uid");
  expect(await guest.useBattleStore.getState().joinRoom("Guest", "ABCDE")).toBe(true);
  await flush();
  return { host, guest };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../firebase/rooms");
  vi.doUnmock("../firebase/auth");
});

describe("1v1 flow with two clients", () => {
  it("both clients see the same room and an opening lot after the guest joins", async () => {
    const { host, guest } = await startRoom(new FakeDatabase());
    expect(host.useBattleStore.getState().mySide).toBe("A");
    expect(guest.useBattleStore.getState().mySide).toBe("B");
    const a = host.useBattleStore.getState().auctionState!;
    const b = guest.useBattleStore.getState().auctionState!;
    expect(a.currentLot?.playerId).toBeTruthy();
    expect(b).toEqual(a);
  });

  it("a bid after the other side passed wins at once, on both clients", async () => {
    const { host, guest } = await startRoom(new FakeDatabase());
    const firstLot = host.useBattleStore.getState().auctionState!.currentLot!.playerId;

    guest.useBattleStore.getState().pass();
    await flush();
    const afterPass = host.useBattleStore.getState().auctionState!;
    expect(afterPass.currentLot?.playerId).toBe(firstLot); // one pass alone does not end the lot
    expect(afterPass.currentLot?.passedBy).toEqual(["B"]); // ...and the host can see that B passed

    const player = PLAYERS.find((p) => p.id === firstLot)!;
    const slot = afterPass.slots.find((s) => positionPenalty(s.position, player.positions) >= POSITION_PENALTY.SAME_LINE)!;
    host.useBattleStore.getState().bid(slot.id, afterPass.currentLot!.basePrice);
    await flush();

    for (const client of [host, guest]) {
      const state = client.useBattleStore.getState().auctionState!;
      expect(state.sides.A.assignments[slot.id]).toBe(firstLot);
      expect(state.currentLot?.playerId).not.toBe(firstLot); // already on the next player
    }
  });

  it("plays a whole auction, completes both XIs identically, and the final match agrees on both sides", async () => {
    const { host, guest } = await startRoom(new FakeDatabase());
    await playWholeAuction(host, guest);
    await flush();

    const hostFinal = host.useBattleStore.getState().finalState!;
    const guestFinal = guest.useBattleStore.getState().finalState!;
    expect(hostFinal).toBeTruthy();
    expect(guestFinal.sides).toEqual(hostFinal.sides);
    for (const side of ["A", "B"] as const) {
      const ids = Object.values(hostFinal.sides[side].assignments);
      expect(ids.every(Boolean)).toBe(true); // a complete XI
      expect(hostFinal.sides[side].budgetRemaining).toBeGreaterThanOrEqual(0);
    }
    const everyone = [...Object.values(hostFinal.sides.A.assignments), ...Object.values(hostFinal.sides.B.assignments)];
    expect(new Set(everyone).size).toBe(everyone.length); // nobody owns the same player twice

    host.useBattleStore.getState().revealMatch();
    guest.useBattleStore.getState().revealMatch();
    await flush();

    const h = host.useBattleStore.getState();
    const g = guest.useBattleStore.getState();
    expect(h.myResult).toBeTruthy();
    expect(g.myResult).toBeTruthy();
    expect(h.myResult!.myGoals).toBe(g.myResult!.opponentGoals);
    expect(h.myResult!.opponentGoals).toBe(g.myResult!.myGoals);
    expect(h.myResult!.hash).toBe(g.myResult!.hash); // same hash from both points of view
    expect(h.opponentHashMismatch).toBe(false);
    expect(g.opponentHashMismatch).toBe(false);
    // The detailed report (scorers, assists, ratings, reasons) is identical on both clients and agrees with the score.
    expect(h.myResult!.report).toEqual(g.myResult!.report);
    expect(h.myResult!.report.goalsA).toBe(h.myResult!.myGoals);
    expect(h.myResult!.report.goalsB).toBe(h.myResult!.opponentGoals);
  });

  it("a player who reloads mid-auction is put back in the room with the same state", async () => {
    const db = new FakeDatabase();
    const { host, guest } = await startRoom(db);
    for (let i = 0; i < 6; i++) {
      await playTurn(i % 2 === 0 ? host : guest, i);
      await playTurn(i % 2 === 0 ? guest : host, i + 1);
      await step(500);
    }
    const before = guest.useBattleStore.getState().auctionState!;
    expect(localStorage.getItem("ultimate-xi.activeRoom")).toBeTruthy();

    // "Reload": a brand-new module graph (empty store) for the same user, same browser storage.
    const reloaded = await makeClient(db, "guest-uid");
    expect(reloaded.useBattleStore.getState().resuming).toBe(true);
    reloaded.useBattleStore.getState().init();
    await flush();

    const state = reloaded.useBattleStore.getState();
    expect(state.resuming).toBe(false);
    expect(state.room?.id).toBe("room1");
    expect(state.mySide).toBe("B");
    expect(state.auctionState).toEqual(before);
  });

  it("leaving a room forgets it, so a later reload does not bring it back", async () => {
    const db = new FakeDatabase();
    const { guest } = await startRoom(db);
    guest.useBattleStore.getState().leaveRoom();
    expect(localStorage.getItem("ultimate-xi.activeRoom")).toBeNull();
    const reloaded = await makeClient(db, "guest-uid");
    reloaded.useBattleStore.getState().init();
    await flush();
    expect(reloaded.useBattleStore.getState().room).toBeNull();
    expect(reloaded.useBattleStore.getState().resuming).toBe(false);
  });
});
