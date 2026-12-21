import { describe, expect, it, vi } from "vitest";
import { createRng } from "../engine/rng";
import { generateRoomCode, sideForUid, joinRoomByCode, type Room } from "./rooms";

const mockGet = vi.fn();
const mockUpdate = vi.fn();

vi.mock("./app", () => ({
  getFirebaseDb: () => ({}),
}));

vi.mock("firebase/database", () => ({
  ref: (_db: unknown, path: string) => ({ path }),
  push: vi.fn(),
  set: vi.fn(),
  update: (...args: unknown[]) => mockUpdate(...args),
  get: (...args: unknown[]) => mockGet(...args),
  onValue: vi.fn(),
  query: (ref: unknown) => ref,
  orderByChild: vi.fn(),
  equalTo: vi.fn(),
  onDisconnect: vi.fn(() => ({ set: vi.fn(), update: vi.fn() })),
  serverTimestamp: vi.fn(() => ({ ".sv": "timestamp" })),
}));

describe("generateRoomCode", () => {
  it("produces a 5-character code using only the allowed alphabet", () => {
    const rng = createRng("room-code");
    for (let i = 0; i < 100; i++) {
      const code = generateRoomCode(rng);
      expect(code).toHaveLength(5);
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/);
    }
  });

  it("is deterministic for a given rng stream", () => {
    expect(generateRoomCode(createRng("fixed-seed"))).toBe(generateRoomCode(createRng("fixed-seed")));
  });
});

function makeRoom(overrides: Partial<Room> = {}): Room {
  return {
    code: "ABCDE",
    mode: "budget",
    status: "building",
    seed: 1,
    budgetM: 500,
    hostUid: "host-uid",
    createdAt: 0,
    players: {
      "host-uid": { name: "Host", formation: "4-3-3", team: {}, ready: false, online: true },
      "guest-uid": { name: "Guest", formation: "4-3-3", team: {}, ready: false, online: true },
    },
    ...overrides,
  };
}

describe("sideForUid", () => {
  it("resolves the host to side A and the other joined uid to side B", () => {
    const room = makeRoom();
    expect(sideForUid(room, "host-uid")).toBe("A");
    expect(sideForUid(room, "guest-uid")).toBe("B");
  });

  it("returns null for a uid that hasn't joined the room", () => {
    const room = makeRoom();
    expect(sideForUid(room, "stranger-uid")).toBeNull();
  });

  it("returns null for the guest slot before anyone has joined it", () => {
    const room = makeRoom({ players: { "host-uid": { name: "Host", formation: "4-3-3", team: {}, ready: false, online: true } } });
    expect(sideForUid(room, "host-uid")).toBe("A");
    expect(sideForUid(room, "anyone-else")).toBeNull();
  });
});

function mockRoomLookup(roomId: string, room: Room): void {
  mockGet.mockResolvedValueOnce({
    exists: () => true,
    forEach: (callback: (child: { key: string; val: () => Room }) => boolean | void) => {
      callback({ key: roomId, val: () => room });
    },
  });
}

describe("joinRoomByCode", () => {
  it("lets a returning participant rejoin a room that has already moved past 'waiting'", async () => {
    // This is the "user refreshes mid-lot" edge case: their uid is already in `players`, but the
    // room's auction is already underway. They must be let back in regardless of room status --
    // only a brand-new player should ever see ALREADY_STARTED/FULL below.
    const room = makeRoom({ status: "playing" });
    mockRoomLookup("room-1", room);

    const result = await joinRoomByCode("guest-uid", "Guest", "ABCDE");
    expect(result).toEqual({ roomId: "room-1" });
  });

  it("rejects a brand-new player trying to join a room that already started", async () => {
    const room = makeRoom({ status: "playing" });
    mockRoomLookup("room-1", room);

    const result = await joinRoomByCode("stranger-uid", "Stranger", "ABCDE");
    expect(result).toEqual({ error: "ALREADY_STARTED" });
  });

  it("rejects a brand-new player trying to join a room that is already full", () => {
    const room = makeRoom({ status: "waiting" });
    mockRoomLookup("room-1", room);

    return joinRoomByCode("stranger-uid", "Stranger", "ABCDE").then((result) => {
      expect(result).toEqual({ error: "FULL" });
    });
  });

  it("lets a new second player join a genuinely open room", async () => {
    const room = makeRoom({
      status: "waiting",
      players: { "host-uid": { name: "Host", formation: "4-3-3", team: {}, ready: false, online: true } },
    });
    mockRoomLookup("room-1", room);

    const result = await joinRoomByCode("guest-uid", "Guest", "ABCDE");
    expect(result).toEqual({ roomId: "room-1" });
    expect(mockUpdate).toHaveBeenCalledWith(
      { path: "rooms/room-1" },
      expect.objectContaining({ status: "building", "players/guest-uid": expect.objectContaining({ name: "Guest" }) }),
    );
  });
});
