import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playersData from "../data/players.json";
import type { Player } from "../engine/types";
import { priceFor } from "../engine/pricing";
import { positionPenalty } from "../engine/strength";
import { POSITION_PENALTY } from "../engine/config";
import type { Room, RoomAuctionEvent, RoomPenaltyEvent, RoomWithId } from "../firebase/rooms";
import type { PenaltyDir } from "../engine/penalty";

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
  penaltyEvents = new Map<string, RoomPenaltyEvent[]>();
  penaltyListeners = new Map<string, Set<Listener<RoomPenaltyEvent[]>>>();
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

  notifyPenalty(roomId: string): void {
    queueMicrotask(() =>
      this.penaltyListeners.get(roomId)?.forEach((cb) => cb(structuredClone(this.penaltyEvents.get(roomId) ?? []))),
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
      subscribeToPenaltyEvents: (roomId: string, cb: Listener<RoomPenaltyEvent[]>) => {
        const set = db.penaltyListeners.get(roomId) ?? new Set();
        db.penaltyListeners.set(roomId, set);
        set.add(cb);
        queueMicrotask(() => cb(structuredClone(db.penaltyEvents.get(roomId) ?? [])));
        return () => set.delete(cb);
      },
      submitPenaltyEvent: async (roomId: string, event: Omit<RoomPenaltyEvent, "at">) => {
        const list = db.penaltyEvents.get(roomId) ?? [];
        db.penaltyEvents.set(roomId, list);
        list.push({ ...event, at: Date.now() } as RoomPenaltyEvent);
        db.notifyPenalty(roomId);
      },
      markPenaltyReady: async (roomId: string, writerUid: string) =>
        db.patchPlayer(roomId, writerUid, { penaltyReady: true }),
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

  it("a drawn match goes to a penalty shootout both players play with hidden picks, and both agree on the winner", async () => {
    const db = new FakeDatabase();
    const { host, guest } = await startRoom(db);
    await playWholeAuction(host, guest);
    await flush();
    host.useBattleStore.getState().revealMatch();
    guest.useBattleStore.getState().revealMatch();
    await flush();
    // Force a drawn result on both clients (the shootout itself only depends on the seed and the two XIs).
    for (const c of [host, guest]) {
      const r = c.useBattleStore.getState().myResult!;
      c.useBattleStore.setState({ myResult: { ...r, report: { ...r.report, goalsA: 1, goalsB: 1 } } });
    }
    host.useBattleStore.getState().markPenaltyReady();
    await flush();
    expect(host.useBattleStore.getState().shootout?.status).toBe("waiting"); // only one side is ready
    guest.useBattleStore.getState().markPenaltyReady();
    await flush();
    await flush();
    expect(host.useBattleStore.getState().shootout?.status).toBe("running");
    expect(db.penaltyEvents.get("room1")!.filter((e) => e.type === "start")).toHaveLength(2); // both asked, only the first counts

    const dirs: PenaltyDir[] = ["L", "C", "R"];
    for (let i = 0; i < 80; i++) {
      const state = host.useBattleStore.getState().shootout!;
      if (state.status === "finished") break;
      for (const [n, client] of [host, guest].entries()) {
        const cur = client.useBattleStore.getState().shootout?.current;
        const side = client.useBattleStore.getState().mySide!;
        if (cur?.phase === "commit" && !cur.committed.includes(side)) {
          client.useBattleStore.getState().pickPenalty(dirs[(i + n) % 3]);
          await flush();
        }
      }
      await flush();
      await flush();
      // While picks are hidden, nothing in the shared log may contain a direction before the reveal phase.
      for (const e of db.penaltyEvents.get("room1")!) if (e.type === "commit") expect(e.dir).toBeUndefined();
    }

    const h = host.useBattleStore.getState().shootout!;
    const g = guest.useBattleStore.getState().shootout!;
    expect(h.status).toBe("finished");
    expect(g).toEqual(h);
    expect(h.winner).not.toBeNull();
    expect(h.kicks.every((k) => !k.shotAuto && !k.diveAuto)).toBe(true);
    expect(h.score[h.winner!]).toBeGreaterThan(h.score[h.winner === "A" ? "B" : "A"]);
  });

  it("a kick where one player never picks is settled by the timeout with an automatic pick", async () => {
    const db = new FakeDatabase();
    const { host, guest } = await startRoom(db);
    await playWholeAuction(host, guest);
    await flush();
    host.useBattleStore.getState().revealMatch();
    guest.useBattleStore.getState().revealMatch();
    await flush();
    for (const c of [host, guest]) {
      const r = c.useBattleStore.getState().myResult!;
      c.useBattleStore.setState({ myResult: { ...r, report: { ...r.report, goalsA: 0, goalsB: 0 } } });
      c.useBattleStore.getState().markPenaltyReady();
    }
    await flush();
    await flush();
    expect(host.useBattleStore.getState().shootout?.status).toBe("running");

    host.useBattleStore.getState().pickPenalty("L"); // the guest stays silent
    await flush();
    host.useBattleStore.getState().penaltyTick();
    await flush();
    expect(host.useBattleStore.getState().shootout?.kicks).toHaveLength(0); // too early: nothing happens

    await step(16_000);
    host.useBattleStore.getState().penaltyTick();
    await flush();
    await flush();
    const h = host.useBattleStore.getState().shootout!;
    // The host committed, so it still has to reveal; that happens automatically and settles the kick.
    await flush();
    const settled = host.useBattleStore.getState().shootout!;
    expect(settled.kicks.length).toBeGreaterThanOrEqual(1);
    const first = settled.kicks[0];
    const guestIsShooter = settled.firstSide === "B";
    expect(guestIsShooter ? first.shotAuto : first.diveAuto).toBe(true);
    expect(guest.useBattleStore.getState().shootout).toEqual(settled);
    expect(h.status).not.toBe("waiting");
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

  it("a reload after the match was simulated and watched shows the result again without replaying the broadcast", async () => {
    const db = new FakeDatabase();
    const { host, guest } = await startRoom(db);
    await playWholeAuction(host, guest);
    await flush();
    host.useBattleStore.getState().revealMatch();
    guest.useBattleStore.getState().revealMatch();
    host.useBattleStore.getState().setLiveDone();
    await flush();
    const before = host.useBattleStore.getState().myResult!;
    expect(host.useBattleStore.getState().liveDone).toBe(true);

    const reloaded = await makeClient(db, "host-uid");
    expect(reloaded.useBattleStore.getState().myResult).toBeNull(); // nothing in memory yet
    reloaded.useBattleStore.getState().init();
    await flush();
    await flush();

    const state = reloaded.useBattleStore.getState();
    expect(state.liveDone).toBe(true); // the broadcast is not played again
    expect(state.myResult?.report).toEqual(before.report); // same score, scorers and report
    expect(state.myResult?.hash).toBe(before.hash);
    expect(state.opponentHashMismatch).toBe(false);
  });

  it("a player who has not simulated the match yet is not forced to after a reload", async () => {
    const db = new FakeDatabase();
    const { host, guest } = await startRoom(db);
    await playWholeAuction(host, guest);
    await flush();
    const reloaded = await makeClient(db, "host-uid");
    reloaded.useBattleStore.getState().init();
    await flush();
    await flush();
    expect(reloaded.useBattleStore.getState().finalState).toBeTruthy();
    expect(reloaded.useBattleStore.getState().myResult).toBeNull();
    expect(reloaded.useBattleStore.getState().liveDone).toBe(false);
  });

  it("a penalty pick made before a reload is still revealed after it (the kick is not forfeited)", async () => {
    const db = new FakeDatabase();
    const { host, guest } = await startRoom(db);
    await playWholeAuction(host, guest);
    await flush();
    host.useBattleStore.getState().revealMatch();
    guest.useBattleStore.getState().revealMatch();
    await flush();
    for (const c of [host, guest]) {
      const r = c.useBattleStore.getState().myResult!;
      c.useBattleStore.setState({ myResult: { ...r, report: { ...r.report, goalsA: 1, goalsB: 1 } } });
      c.useBattleStore.getState().markPenaltyReady();
    }
    await flush();
    await flush();
    expect(host.useBattleStore.getState().shootout?.status).toBe("running");

    host.useBattleStore.getState().pickPenalty("L"); // the host commits; the guest has not picked yet
    await flush();
    expect(host.useBattleStore.getState().penaltyPick?.dir).toBe("L");

    // The host reloads between committing and revealing: the hidden pick must come back with the room.
    const reloaded = await makeClient(db, "host-uid");
    reloaded.useBattleStore.getState().init();
    await flush();
    await flush();
    expect(reloaded.useBattleStore.getState().penaltyPick?.dir).toBe("L");

    guest.useBattleStore.getState().pickPenalty("R");
    await flush();
    await flush();
    await flush();
    const settled = reloaded.useBattleStore.getState().shootout!;
    expect(settled.kicks.length).toBeGreaterThanOrEqual(1);
    const hostIsShooter = settled.firstSide === "A";
    expect(hostIsShooter ? settled.kicks[0].shotAuto : settled.kicks[0].diveAuto).toBe(false); // revealed, not auto-settled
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
