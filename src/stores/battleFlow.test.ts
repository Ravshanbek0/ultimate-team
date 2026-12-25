import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DUEL_PLAYERS } from "../engine/duelPool";
import { priceFor } from "../engine/pricing";
import { positionPenalty } from "../engine/strength";
import { POSITION_PENALTY } from "../engine/config";
import type { Room, RoomAuctionEvent, RoomPenaltyEvent, RoomWithId } from "../firebase/rooms";
import type { PenaltyDir } from "../engine/penalty";
import { formationOf, slotsOf } from "../engine/auction";
import type { FormationName } from "../engine/formations";
import type { PlayedMatch } from "../engine/duel";
import { createArcade, stepArcade, playedMatch, NO_INPUT } from "../engine/arcade";

/**
 * Two real `battleStore` instances (one per player, each with its own module graph) talking
 * through a shared in-memory stand-in for the Realtime Database, so the whole 1v1 flow -- host,
 * join, bidding, passing, reload, auto-fill and the final match -- runs end to end without Firebase.
 */

const PLAYERS = DUEL_PLAYERS;
type Listener<T> = (value: T) => void;

class FakeDatabase {
  rooms = new Map<string, Room>();
  events = new Map<string, RoomAuctionEvent[]>();
  roomListeners = new Map<string, Set<Listener<RoomWithId | null>>>();
  eventListeners = new Map<string, Set<Listener<RoomAuctionEvent[]>>>();
  penaltyEvents = new Map<string, RoomPenaltyEvent[]>();
  penaltyListeners = new Map<string, Set<Listener<RoomPenaltyEvent[]>>>();
  nextId = 1;
  /** When set, writing a penalty event fails like a Realtime Database rule rejection. */
  denyPenaltyEvents = false;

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
      createRoom: async (hostUid: string, name: string, formation: string, budgetM: number, matchMode = "sim") => {
        const roomId = `room${db.nextId++}`;
        db.rooms.set(roomId, {
          code: "ABCDE",
          mode: "budget",
          status: "waiting",
          seed: 424242,
          budgetM,
          matchMode,
          hostUid,
          createdAt: Date.now(),
          players: { [hostUid]: { name, formation, team: {}, ready: false, online: true } },
        } as unknown as Room);
        db.events.set(roomId, []);
        return { roomId, code: "ABCDE" };
      },
      joinRoomByCode: async (joinUid: string, name: string, code: string, formation?: string) => {
        const found = [...db.rooms.entries()].find(([, r]) => r.code === code);
        if (!found) return { error: "NOT_FOUND" };
        const [roomId, room] = found;
        if (!room.players[joinUid]) {
          room.players[joinUid] = { name, formation: (formation as FormationName | undefined) ?? room.players[room.hostUid].formation, team: {}, ready: false, online: true, joinedAt: Date.now() };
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
        if (db.denyPenaltyEvents) throw Object.assign(new Error("PERMISSION_DENIED: Permission denied"), { code: "PERMISSION_DENIED" });
        const list = db.penaltyEvents.get(roomId) ?? [];
        db.penaltyEvents.set(roomId, list);
        list.push({ ...event, at: Date.now() } as RoomPenaltyEvent);
        db.notifyPenalty(roomId);
      },
      markPenaltyReady: async (roomId: string, writerUid: string) =>
        db.patchPlayer(roomId, writerUid, { penaltyReady: true }),
      markSimReady: async (roomId: string, writerUid: string) =>
        db.patchPlayer(roomId, writerUid, { simReady: true }),
      writePlayedResult: async (roomId: string, writerUid: string, played: { goalsFor: number; goalsAgainst: number }, full?: PlayedMatch) =>
        db.patchPlayer(roomId, writerUid, full ? { played, playedFull: full } : { played }),
      writeFinalTeam: async (roomId: string, writerUid: string, team: Record<string, string | null>) =>
        db.patchPlayer(roomId, writerUid, { team, ready: true }),
      setRoomStatus: async (roomId: string, status: Room["status"]) => {
        db.rooms.get(roomId)!.status = status;
        db.notifyRoom(roomId);
      },
      forfeitRoom: async (roomId: string, forfeitedByUid: string) => {
        const room = db.rooms.get(roomId)!;
        room.status = "abandoned";
        room.forfeitedBy = forfeitedByUid;
        db.notifyRoom(roomId);
      },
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

/** Mirrors PENALTY_READY_GRACE_MS in battleStore.ts (not imported: each client loads its own copy of the store). */
const GRACE_MS = 45_000;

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
  const slot = slotsOf(auctionState, mySide).find(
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

async function startRoom(
  db: FakeDatabase,
  matchMode: "sim" | "play" = "sim",
  formations: { host: FormationName; guest?: FormationName } = { host: "4-3-3" },
) {
  const host = await makeClient(db, "host-uid");
  await host.useBattleStore.getState().hostRoom("Host", formations.host, 250, matchMode);
  const guest = await makeClient(db, "guest-uid");
  expect(await guest.useBattleStore.getState().joinRoom("Guest", "ABCDE", formations.guest)).toBe(true);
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

  it("the simulated match starts only once both players have pressed the button, and then for both at once", async () => {
    const { host, guest } = await startRoom(new FakeDatabase());
    await playWholeAuction(host, guest);
    await flush();

    host.useBattleStore.getState().requestReveal();
    await flush();
    expect(host.useBattleStore.getState().myResult).toBeNull();
    expect(guest.useBattleStore.getState().myResult).toBeNull();
    // pressing twice changes nothing
    host.useBattleStore.getState().requestReveal();
    await flush();
    expect(host.useBattleStore.getState().myResult).toBeNull();

    guest.useBattleStore.getState().requestReveal();
    await flush();
    const h = host.useBattleStore.getState();
    const g = guest.useBattleStore.getState();
    expect(h.myResult).not.toBeNull();
    expect(g.myResult).not.toBeNull();
    expect(h.myResult!.hash).toBe(g.myResult!.hash);
    expect(h.opponentHashMismatch).toBe(false);
  });

  it("each player can use a different formation: both XIs fill their own formation and the final match still agrees", async () => {
    const { host, guest } = await startRoom(new FakeDatabase(), "sim", { host: "4-4-2", guest: "3-5-2" });
    expect(formationOf(host.useBattleStore.getState().auctionState!, "B")).toBe("3-5-2");
    await playWholeAuction(host, guest);
    await flush();

    const hostFinal = host.useBattleStore.getState().finalState!;
    const guestFinal = guest.useBattleStore.getState().finalState!;
    expect(guestFinal.sides).toEqual(hostFinal.sides);
    expect(formationOf(hostFinal, "A")).toBe("4-4-2");
    expect(formationOf(guestFinal, "B")).toBe("3-5-2");
    for (const side of ["A", "B"] as const) {
      for (const slot of slotsOf(hostFinal, side)) expect(hostFinal.sides[side].assignments[slot.id]).toBeTruthy();
    }

    host.useBattleStore.getState().revealMatch();
    guest.useBattleStore.getState().revealMatch();
    await flush();
    const h = host.useBattleStore.getState();
    const g = guest.useBattleStore.getState();
    expect(h.myResult!.hash).toBe(g.myResult!.hash);
    expect(h.opponentHashMismatch).toBe(false);
    expect(g.opponentHashMismatch).toBe(false);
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

  it("the other player closing the page after the match does not wipe the report: no forfeit, same result 2 minutes later", async () => {
    const db = new FakeDatabase();
    const { host, guest } = await startRoom(db);
    await playWholeAuction(host, guest);
    await flush();
    host.useBattleStore.getState().requestReveal();
    guest.useBattleStore.getState().requestReveal();
    await flush();
    const before = host.useBattleStore.getState().myResult!;
    expect(before).not.toBeNull();

    // the guest closes the page: the database marks them offline, and stays that way
    const roomId = host.useBattleStore.getState().roomId!;
    db.patchPlayer(roomId, "guest-uid", { online: false, offlineSince: Date.now() });
    await flush();
    for (let i = 0; i < 120; i++) {
      await step(1000);
      host.useBattleStore.getState().checkForfeit();
    }
    await flush();

    const room = db.rooms.get(roomId)!;
    expect(room.status).toBe("playing");
    expect(room.forfeitedBy).toBeUndefined();
    const after = host.useBattleStore.getState();
    expect(after.room?.status).toBe("playing");
    expect(after.myResult).toBe(before);
    expect(after.finalState).not.toBeNull();
  });

  it("an opponent who left before the match could be played still forfeits after 30 s", async () => {
    const db = new FakeDatabase();
    const { host, guest } = await startRoom(db);
    await playWholeAuction(host, guest);
    await flush();
    const roomId = host.useBattleStore.getState().roomId!;
    db.patchPlayer(roomId, "guest-uid", { online: false, offlineSince: Date.now() });
    await flush();
    await step(31_000);
    host.useBattleStore.getState().checkForfeit();
    await flush();
    expect(db.rooms.get(roomId)!.status).toBe("abandoned");
    expect(db.rooms.get(roomId)!.forfeitedBy).toBe("guest-uid");
  });

  describe("a room where each player plays the final match by hand against the computer", () => {
    /** The match a player "plays": the engine's own computer plays both sides (the same code a person's inputs feed). */
    function handPlayed(client: Client, seed: string): PlayedMatch {
      const fin = client.useBattleStore.getState().finalState!;
      const mySide = client.useBattleStore.getState().mySide!;
      const other = mySide === "A" ? "B" : "A";
      const xi = (side: "A" | "B") =>
        slotsOf(fin, side).flatMap((slot) => {
          const player = PLAYERS.find((p) => p.id === fin.sides[side].assignments[slot.id]);
          return player ? [{ slot, player }] : [];
        });
      const g = createArcade({ seed, xiA: xi(mySide), xiB: xi(other), autopilot: true });
      for (let i = 0; i < 100_000 && g.phase !== "ended"; i++) stepArcade(g, NO_INPUT);
      return playedMatch(g);
    }

    it("each player's own result is written to the room, and both clients reach the same verdict", async () => {
      const db = new FakeDatabase();
      const { host, guest } = await startRoom(db, "play");
      await playWholeAuction(host, guest);
      await flush();

      const hostPlayed = handPlayed(host, "h");
      host.useBattleStore.getState().submitPlayed(hostPlayed);
      await flush();
      const hostResult = host.useBattleStore.getState().myResult!;
      expect(hostResult.reportMine).toBe("A");
      expect(hostResult.myGoals).toBe(hostPlayed.goals.filter((g) => g.side === "A").length);
      expect(db.rooms.get("room1")!.players["host-uid"].played).toEqual({ goalsFor: hostResult.myGoals, goalsAgainst: hostResult.opponentGoals });
      expect(host.playedVerdict(host.useBattleStore.getState().room, "host-uid")).toBeNull(); // the guest has not played yet

      guest.useBattleStore.getState().submitPlayed(handPlayed(guest, "g"));
      await flush();
      await flush();
      const hv = host.playedVerdict(host.useBattleStore.getState().room, "host-uid")!;
      const gv = guest.playedVerdict(guest.useBattleStore.getState().room, "guest-uid")!;
      expect(hv).toBeTruthy();
      expect(hv.gd).toEqual({ me: gv.gd.opponent, opponent: gv.gd.me });
      const flip = { me: "opponent", opponent: "me", tie: "tie" } as const;
      expect(gv.winner).toBe(flip[hv.winner]);
    });

    it("a level result goes to the penalty shootout, which the two players then play as usual", async () => {
      const db = new FakeDatabase();
      const { host, guest } = await startRoom(db, "play");
      await playWholeAuction(host, guest);
      await flush();
      for (const c of [host, guest]) c.useBattleStore.getState().submitPlayed({ goals: [] }); // 0-0 for both
      await flush();
      await flush();
      expect(host.playedVerdict(host.useBattleStore.getState().room, "host-uid")?.winner).toBe("tie");
      for (const c of [host, guest]) c.useBattleStore.getState().markPenaltyReady();
      await flush();
      await flush();
      expect(host.useBattleStore.getState().shootout?.status).toBe("running");
      expect(guest.useBattleStore.getState().shootout?.status).toBe("running");
    });

    it("a result that is not level does not start a shootout", async () => {
      const db = new FakeDatabase();
      const { host, guest } = await startRoom(db, "play");
      await playWholeAuction(host, guest);
      await flush();
      const scorer = (c: Client) => {
        const fin = c.useBattleStore.getState().finalState!;
        const side = c.useBattleStore.getState().mySide!;
        return fin.sides[side].assignments[slotsOf(fin, side).find((sl) => sl.position === "ST")!.id]!;
      };
      host.useBattleStore.getState().submitPlayed({ goals: [{ side: "A", minute: 10, scorerId: scorer(host), assistId: null }] }); // 1-0
      guest.useBattleStore.getState().submitPlayed({ goals: [] }); // 0-0
      await flush();
      await flush();
      expect(host.playedVerdict(host.useBattleStore.getState().room, "host-uid")?.winner).toBe("me");
      host.useBattleStore.getState().markPenaltyReady();
      guest.useBattleStore.getState().markPenaltyReady();
      await flush();
      expect(db.rooms.get("room1")!.players["host-uid"].penaltyReady).toBeUndefined();
    });

    it("a reload after the match brings the same report back instead of asking to play again", async () => {
      const db = new FakeDatabase();
      const { host, guest } = await startRoom(db, "play");
      await playWholeAuction(host, guest);
      await flush();
      host.useBattleStore.getState().submitPlayed(handPlayed(host, "h"));
      await flush();
      const before = host.useBattleStore.getState().myResult!;

      const reloaded = await makeClient(db, "host-uid");
      reloaded.useBattleStore.getState().init();
      await flush();
      await flush();
      const after = reloaded.useBattleStore.getState().myResult;
      expect(after).toBeTruthy();
      expect(after!.report).toEqual(before.report);
      expect(after!.myGoals).toBe(before.myGoals);
    });
  });

  it("a slow opponent cannot block the shootout forever: it starts after the grace period without them", async () => {
    const db = new FakeDatabase();
    const { host, guest } = await startRoom(db);
    await playWholeAuction(host, guest);
    await flush();
    host.useBattleStore.getState().revealMatch();
    guest.useBattleStore.getState().revealMatch();
    await flush();
    for (const c of [host, guest]) {
      const r = c.useBattleStore.getState().myResult!;
      c.useBattleStore.setState({ myResult: { ...r, report: { ...r.report, goalsA: 2, goalsB: 2 } } });
    }
    host.useBattleStore.getState().markPenaltyReady(); // the guest is still watching (or in a background tab)
    await flush();
    host.useBattleStore.getState().penaltyTick();
    await flush();
    expect(host.useBattleStore.getState().shootout?.status).toBe("waiting");

    await step(GRACE_MS - 5_000);
    host.useBattleStore.getState().penaltyTick();
    await flush();
    expect(host.useBattleStore.getState().shootout?.status).toBe("waiting"); // not yet

    await step(6_000);
    host.useBattleStore.getState().penaltyTick();
    await flush();
    await flush();
    expect(host.useBattleStore.getState().shootout?.status).toBe("running");
    expect(guest.useBattleStore.getState().shootout?.status).toBe("running"); // the guest's screen jumps to it too
  });

  it("when the server refuses the shootout start, the player gets an error instead of an endless wait", async () => {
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
    }
    db.denyPenaltyEvents = true;
    host.useBattleStore.getState().markPenaltyReady();
    guest.useBattleStore.getState().markPenaltyReady();
    await flush();
    await flush();
    expect(host.useBattleStore.getState().shootout?.status).toBe("waiting");
    expect(host.useBattleStore.getState().penaltyError).toBe("denied");

    db.denyPenaltyEvents = false; // the rules were published: the next attempt works and clears the message
    await step(5_000);
    host.useBattleStore.getState().penaltyTick();
    await flush();
    await flush();
    expect(host.useBattleStore.getState().shootout?.status).toBe("running");
    expect(host.useBattleStore.getState().penaltyError).toBeNull();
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
