import { describe, expect, it } from "vitest";
import { createRng } from "../engine/rng";
import { generateRoomCode, sideForUid, type Room } from "./rooms";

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
