import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { get, ref, set } from "firebase/database";
import { readFileSync } from "node:fs";

// Section 6: "Rules are tested with the Emulator Suite in tests/rules/." Run via `npm run test:rules`
// (wraps this in `firebase emulators:exec`), never by the main `npm test` -- see this folder's
// vitest.config.ts. Requires Java; see CLAUDE.md's Step 4 section for how that's provided locally.

const PROJECT_ID = "demo-ultimate-xi-draft";
const HOST_UID = "host-uid";
const GUEST_UID = "guest-uid";
const STRANGER_UID = "stranger-uid";

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    database: {
      rules: readFileSync("database.rules.json", "utf8"),
      host: "127.0.0.1",
      port: 9000,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearDatabase();
});

function player(name: string) {
  return { name, formation: "4-3-3", team: {}, ready: false, online: true };
}

function baseRoom(overrides: Record<string, unknown> = {}) {
  return {
    code: "ABCDE",
    mode: "budget",
    status: "waiting",
    seed: 1,
    budgetM: 500,
    hostUid: HOST_UID,
    createdAt: 1000,
    players: { [HOST_UID]: player("Host") },
    ...overrides,
  };
}

async function seedRoom(roomId: string, room: Record<string, unknown>): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await set(ref(ctx.database(), `rooms/${roomId}`), room);
  });
}

describe("rooms/{roomId} creation", () => {
  it("lets a signed-in user create a room naming themself as hostUid", async () => {
    const host = testEnv.authenticatedContext(HOST_UID);
    await assertSucceeds(set(ref(host.database(), "rooms/room-1"), baseRoom()));
  });

  it("rejects creating a room with someone else named as hostUid", async () => {
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertFails(set(ref(guest.database(), "rooms/room-1"), baseRoom({ hostUid: HOST_UID })));
  });

  it("rejects an unauthenticated client", async () => {
    const anon = testEnv.unauthenticatedContext();
    await assertFails(set(ref(anon.database(), "rooms/room-1"), baseRoom()));
  });

  it("rejects overwriting a room that already exists", async () => {
    await seedRoom("room-1", baseRoom());
    const host = testEnv.authenticatedContext(HOST_UID);
    await assertFails(set(ref(host.database(), "rooms/room-1"), baseRoom({ code: "ZZZZZ" })));
  });
});

describe("rooms/{roomId}/players/{uid}", () => {
  beforeEach(() => seedRoom("room-1", baseRoom()));

  it("lets a new player write their own entry to join", async () => {
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertSucceeds(set(ref(guest.database(), `rooms/room-1/players/${GUEST_UID}`), player("Guest")));
  });

  it("rejects a user writing another participant's player entry", async () => {
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertFails(set(ref(guest.database(), `rooms/room-1/players/${HOST_UID}`), player("Hacked")));
  });

  it("rejects an unauthenticated client writing a player entry", async () => {
    const anon = testEnv.unauthenticatedContext();
    await assertFails(set(ref(anon.database(), `rooms/room-1/players/${GUEST_UID}`), player("Guest")));
  });
});

describe("rooms/{roomId}/status and /forfeitedBy", () => {
  beforeEach(() =>
    seedRoom("room-1", baseRoom({ players: { [HOST_UID]: player("Host"), [GUEST_UID]: player("Guest") } })),
  );

  it("lets a participant update status", async () => {
    const host = testEnv.authenticatedContext(HOST_UID);
    await assertSucceeds(set(ref(host.database(), "rooms/room-1/status"), "building"));
  });

  it("rejects a non-participant updating status", async () => {
    const stranger = testEnv.authenticatedContext(STRANGER_UID);
    await assertFails(set(ref(stranger.database(), "rooms/room-1/status"), "abandoned"));
  });

  it("lets the still-connected participant write forfeitedBy, naming either uid", async () => {
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertSucceeds(set(ref(guest.database(), "rooms/room-1/forfeitedBy"), HOST_UID));
  });

  it("rejects a non-participant writing forfeitedBy", async () => {
    const stranger = testEnv.authenticatedContext(STRANGER_UID);
    await assertFails(set(ref(stranger.database(), "rooms/room-1/forfeitedBy"), HOST_UID));
  });
});

describe("rooms/{roomId}/auctionEvents/{eventId}", () => {
  beforeEach(() =>
    seedRoom("room-1", baseRoom({ players: { [HOST_UID]: player("Host"), [GUEST_UID]: player("Guest") } })),
  );

  it("lets the host write a bid event labeled with their true side (A)", async () => {
    const host = testEnv.authenticatedContext(HOST_UID);
    await assertSucceeds(
      set(ref(host.database(), "rooms/room-1/auctionEvents/ev1"), {
        uid: HOST_UID,
        side: "A",
        type: "bid",
        slotId: "ST",
        amount: 10,
        at: 2000,
      }),
    );
  });

  it("rejects the guest forging a bid event labeled as the host's side (A) -- the attack this step fixes", async () => {
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertFails(
      set(ref(guest.database(), "rooms/room-1/auctionEvents/ev1"), {
        uid: GUEST_UID,
        side: "A",
        type: "bid",
        slotId: "ST",
        amount: 10,
        at: 2000,
      }),
    );
  });

  it("rejects an event whose uid field doesn't match the writer's own auth uid", async () => {
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertFails(
      set(ref(guest.database(), "rooms/room-1/auctionEvents/ev1"), {
        uid: HOST_UID,
        side: "A",
        type: "bid",
        slotId: "ST",
        amount: 10,
        at: 2000,
      }),
    );
  });

  it("rejects a non-participant writing any event", async () => {
    const stranger = testEnv.authenticatedContext(STRANGER_UID);
    await assertFails(
      set(ref(stranger.database(), "rooms/room-1/auctionEvents/ev1"), {
        uid: STRANGER_UID,
        side: "A",
        type: "pass",
        at: 2000,
      }),
    );
  });

  it("rejects overwriting an existing event -- the log is append-only", async () => {
    const host = testEnv.authenticatedContext(HOST_UID);
    await set(ref(host.database(), "rooms/room-1/auctionEvents/ev1"), {
      uid: HOST_UID,
      side: "A",
      type: "pass",
      at: 2000,
    });
    await assertFails(
      set(ref(host.database(), "rooms/room-1/auctionEvents/ev1"), {
        uid: HOST_UID,
        side: "A",
        type: "bid",
        slotId: "ST",
        amount: 999,
        at: 2001,
      }),
    );
  });

  it("lets a participant submit a tick event even if its side label doesn't match them", async () => {
    // Ticks are a side-independent "time has passed" signal (replayed without regard to uid/side --
    // see battleStore.ts's deriveAuctionState); either participant may submit one for either side.
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertSucceeds(
      set(ref(guest.database(), "rooms/room-1/auctionEvents/ev-tick"), {
        uid: GUEST_UID,
        side: "A",
        type: "tick",
        at: 2000,
      }),
    );
  });
});

describe("rooms .read", () => {
  beforeEach(() => seedRoom("room-1", baseRoom()));

  it("is readable by any signed-in user -- required for the join-by-code lookup query; see CLAUDE.md Step 4 for the residual privacy tradeoff this documents", async () => {
    const stranger = testEnv.authenticatedContext(STRANGER_UID);
    await assertSucceeds(get(ref(stranger.database(), "rooms/room-1")));
  });

  it("rejects an unauthenticated read", async () => {
    const anon = testEnv.unauthenticatedContext();
    await assertFails(get(ref(anon.database(), "rooms/room-1")));
  });
});

describe("rooms/{roomId}/penaltyEvents/{eventId}", () => {
  beforeEach(() =>
    seedRoom("room-1", baseRoom({ players: { [HOST_UID]: player("Host"), [GUEST_UID]: player("Guest") } })),
  );

  it("lets each participant commit a hidden pick labeled with their true side", async () => {
    const host = testEnv.authenticatedContext(HOST_UID);
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertSucceeds(
      set(ref(host.database(), "rooms/room-1/penaltyEvents/e1"), { uid: HOST_UID, side: "A", type: "commit", kick: 0, commit: "abc", at: 1 }),
    );
    await assertSucceeds(
      set(ref(guest.database(), "rooms/room-1/penaltyEvents/e2"), { uid: GUEST_UID, side: "B", type: "commit", kick: 0, commit: "def", at: 2 }),
    );
  });

  it("rejects the guest committing or revealing as the host's side (A)", async () => {
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertFails(
      set(ref(guest.database(), "rooms/room-1/penaltyEvents/e1"), { uid: GUEST_UID, side: "A", type: "commit", kick: 0, commit: "x", at: 1 }),
    );
    await assertFails(
      set(ref(guest.database(), "rooms/room-1/penaltyEvents/e2"), { uid: HOST_UID, side: "A", type: "reveal", kick: 0, dir: "L", salt: "s", at: 1 }),
    );
  });

  it("rejects a non-participant and an unknown event type", async () => {
    const stranger = testEnv.authenticatedContext(STRANGER_UID);
    await assertFails(
      set(ref(stranger.database(), "rooms/room-1/penaltyEvents/e1"), { uid: STRANGER_UID, side: "A", type: "commit", kick: 0, commit: "x", at: 1 }),
    );
    const host = testEnv.authenticatedContext(HOST_UID);
    await assertFails(
      set(ref(host.database(), "rooms/room-1/penaltyEvents/e2"), { uid: HOST_UID, side: "A", type: "win", kick: 0, at: 1 }),
    );
  });

  it("is append-only: an existing event cannot be overwritten", async () => {
    const host = testEnv.authenticatedContext(HOST_UID);
    await set(ref(host.database(), "rooms/room-1/penaltyEvents/e1"), { uid: HOST_UID, side: "A", type: "commit", kick: 0, commit: "first", at: 1 });
    await assertFails(
      set(ref(host.database(), "rooms/room-1/penaltyEvents/e1"), { uid: HOST_UID, side: "A", type: "commit", kick: 0, commit: "second", at: 2 }),
    );
  });

  it("lets either participant write start and timeout events (side-independent signals)", async () => {
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertSucceeds(set(ref(guest.database(), "rooms/room-1/penaltyEvents/e1"), { uid: GUEST_UID, side: "B", type: "start", at: 1 }));
    await assertSucceeds(
      set(ref(guest.database(), "rooms/room-1/penaltyEvents/e2"), { uid: GUEST_UID, side: "A", type: "timeout", kick: 0, phase: "commit", at: 2 }),
    );
  });
});

describe("rooms/{roomId}/rtc and a live match's results", () => {
  beforeEach(() =>
    seedRoom("room-1", baseRoom({ players: { [HOST_UID]: player("Host"), [GUEST_UID]: player("Guest") } })),
  );

  it("lets both participants write signalling (offer, answer, ICE) and clear it", async () => {
    const host = testEnv.authenticatedContext(HOST_UID);
    const guest = testEnv.authenticatedContext(GUEST_UID);
    await assertSucceeds(set(ref(host.database(), "rooms/room-1/rtc/offer"), { attempt: "a", sdp: "x", type: "offer" }));
    await assertSucceeds(set(ref(guest.database(), "rooms/room-1/rtc/answer"), { attempt: "a", sdp: "y", type: "answer" }));
    await assertSucceeds(set(ref(guest.database(), "rooms/room-1/rtc/ice/guest/k1"), { attempt: "a", candidate: "c" }));
    await assertSucceeds(set(ref(host.database(), "rooms/room-1/rtc"), null));
  });

  it("rejects a stranger and an unauthenticated client writing signalling", async () => {
    const stranger = testEnv.authenticatedContext(STRANGER_UID);
    const anon = testEnv.unauthenticatedContext();
    await assertFails(set(ref(stranger.database(), "rooms/room-1/rtc/offer"), { attempt: "a", sdp: "x", type: "offer" }));
    await assertFails(set(ref(anon.database(), "rooms/room-1/rtc/offer"), { attempt: "a", sdp: "x", type: "offer" }));
  });

  it("lets the host write the whole played match next to its score, but not the guest's node", async () => {
    const host = testEnv.authenticatedContext(HOST_UID);
    const full = { goals: [{ side: "A", minute: 12, scorerId: "p1", assistId: null }], stats: { possessionA: 55, shotsA: 8, shotsB: 4, onTargetA: 4, onTargetB: 2 } };
    await assertSucceeds(
      set(ref(host.database(), `rooms/room-1/players/${HOST_UID}/played`), { goalsFor: 1, goalsAgainst: 0 }),
    );
    await assertSucceeds(set(ref(host.database(), `rooms/room-1/players/${HOST_UID}/playedFull`), full));
    await assertFails(set(ref(host.database(), `rooms/room-1/players/${GUEST_UID}/playedFull`), full));
  });
});
