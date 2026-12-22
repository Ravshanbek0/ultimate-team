import { describe, expect, it } from "vitest";
import type { Player, Squad } from "./types";
import { createRng } from "./rng";
import {
  buildSquadTierPools,
  nextNoEliteStreak,
  buildOffer,
  pickSquadFromPool,
  pickSquadWithOffer,
  playerTier,
  rollSpinTier,
  squadStrength,
  type Tier,
} from "./draftTiers";

function makePlayer(id: string, rating: number): Player {
  return { id, name: id, nation: "XXX", positions: ["CM"], rating, attack: rating, defense: rating };
}

function makeSquad(id: string, playerIds: string[]): Squad {
  return { id, kind: "national", code: id, name: id, year: 2026, playerIds };
}

describe("playerTier", () => {
  it("classifies by the configured rating thresholds", () => {
    expect(playerTier(90)).toBe("ELITE");
    expect(playerTier(87)).toBe("ELITE");
    expect(playerTier(86)).toBe("GOLD");
    expect(playerTier(79)).toBe("GOLD");
    expect(playerTier(78)).toBe("SILVER");
    expect(playerTier(68)).toBe("SILVER");
    expect(playerTier(67)).toBe("BRONZE");
    expect(playerTier(40)).toBe("BRONZE");
  });
});

describe("squadStrength", () => {
  it("averages the 11 highest-rated players, ignoring the rest of the squad", () => {
    const byId = new Map<string, Player>();
    const ids: string[] = [];
    for (let i = 0; i < 14; i++) {
      const p = makePlayer(`p${i}`, 60 + i);
      byId.set(p.id, p);
      ids.push(p.id);
    }
    const squad = makeSquad("S", ids);
    // Top 11 ratings are 63..73 (indices 3..13), average = 68.
    expect(squadStrength(squad, byId)).toBeCloseTo(68, 5);
  });

  it("returns 0 for a squad with no resolvable players", () => {
    const squad = makeSquad("Empty", ["missing-1", "missing-2"]);
    expect(squadStrength(squad, new Map())).toBe(0);
  });
});

describe("buildSquadTierPools", () => {
  it("ranks squads strongest-first and splits them ELITE/GOLD/SILVER/BRONZE by the configured fractions", () => {
    const byId = new Map<string, Player>();
    const squads: Squad[] = [];
    for (let s = 0; s < 48; s++) {
      // Each squad's strength is just s, ascending, so squad "47" is strongest.
      const ids = Array.from({ length: 11 }, (_, i) => `s${s}-p${i}`);
      ids.forEach((id) => byId.set(id, makePlayer(id, s)));
      squads.push(makeSquad(`s${s}`, ids));
    }
    const pools = buildSquadTierPools(squads, byId);
    expect(pools.ELITE.length + pools.GOLD.length + pools.SILVER.length + pools.BRONZE.length).toBe(48);
    expect(pools.ELITE.length).toBe(2); // round(48 * 0.04)
    expect(pools.GOLD.length).toBe(6); // round(48 * 0.12)
    expect(pools.SILVER.length).toBe(14); // round(48 * 0.29)
    // The strongest squad (s47) must land in ELITE, the weakest (s0) in BRONZE.
    expect(pools.ELITE.some((s) => s.id === "s47")).toBe(true);
    expect(pools.BRONZE.some((s) => s.id === "s0")).toBe(true);
  });
});

describe("rollSpinTier", () => {
  it("rolls ELITE/GOLD/SILVER/BRONZE roughly matching the configured probabilities over many trials", () => {
    const rng = createRng("tier-distribution");
    const counts: Record<Tier, number> = { ELITE: 0, GOLD: 0, SILVER: 0, BRONZE: 0 };
    for (let i = 0; i < 10000; i++) {
      counts[rollSpinTier(rng, 0)]++;
    }
    expect(counts.ELITE / 10000).toBeCloseTo(0.1, 1);
    expect(counts.GOLD / 10000).toBeCloseTo(0.3, 1);
    expect(counts.SILVER / 10000).toBeCloseTo(0.4, 1);
    expect(counts.BRONZE / 10000).toBeCloseTo(0.2, 1);
  });

  it("forces ELITE once the no-ELITE streak reaches the pity threshold", () => {
    const rng = createRng("pity-test");
    expect(rollSpinTier(rng, 3)).toBe("ELITE");
    expect(rollSpinTier(rng, 5)).toBe("ELITE");
  });
});

describe("nextNoEliteStreak", () => {
  it("increments on a non-ELITE tier and resets on ELITE", () => {
    expect(nextNoEliteStreak(0, "BRONZE")).toBe(1);
    expect(nextNoEliteStreak(1, "SILVER")).toBe(2);
    expect(nextNoEliteStreak(2, "GOLD")).toBe(3);
    expect(nextNoEliteStreak(3, "ELITE")).toBe(0);
  });
});

describe("pickSquadFromPool", () => {
  it("only ever returns a squad from the given pool", () => {
    const rng = createRng("pool-pick");
    const pool = [makeSquad("A", []), makeSquad("B", []), makeSquad("C", [])];
    const pools = { ELITE: pool, GOLD: [], SILVER: [], BRONZE: [] };
    for (let i = 0; i < 50; i++) {
      expect(pool).toContain(pickSquadFromPool(rng, pool, pools, "ELITE"));
    }
  });

  it("falls back to the next tier down when the rolled tier's pool is empty", () => {
    const rng = createRng("pool-fallback");
    const goldPool = [makeSquad("G", [])];
    const pools = { ELITE: [], GOLD: goldPool, SILVER: [], BRONZE: [] };
    expect(pickSquadFromPool(rng, pools.ELITE, pools, "ELITE")).toBe(goldPool[0]);
  });

  it("throws rather than looping forever if every pool is empty", () => {
    const rng = createRng("pool-empty");
    const pools = { ELITE: [], GOLD: [], SILVER: [], BRONZE: [] };
    expect(() => pickSquadFromPool(rng, pools.ELITE, pools, "ELITE")).toThrow();
  });
});

describe("pickSquadWithOffer", () => {
  it("skips squads that have no usable candidate and returns one that does", () => {
    const squads = [makeSquad("A", ["a"]), makeSquad("B", ["b"]), makeSquad("C", ["c"])];
    const pools = { ELITE: [], GOLD: [], SILVER: [], BRONZE: squads };
    const rng = createRng("pick-with-offer-a");
    for (let i = 0; i < 50; i++) {
      expect(pickSquadWithOffer(rng, pools, "BRONZE", (s) => s.id === "B").id).toBe("B");
    }
  });

  it("falls back to a squad from another tier when the rolled tier has none with an offer", () => {
    const pools = {
      ELITE: [makeSquad("E", ["e"])],
      GOLD: [],
      SILVER: [],
      BRONZE: [makeSquad("B", ["b"])],
    };
    expect(pickSquadWithOffer(createRng("pick-with-offer-b"), pools, "BRONZE", (s) => s.id === "E").id).toBe("E");
  });
});

describe("buildOffer", () => {
  const mk = (id: string, rating: number, pos: Player["positions"][number] = "CM"): Player => ({
    ...makePlayer(id, rating),
    positions: [pos],
  });

  it("never offers a player below the rating floor, even if that leaves the offer short", () => {
    const players = [mk("a", 90), mk("b", 69), mk("c", 64), mk("d", 70)];
    expect(buildOffer(players, "CM", new Set()).map((p) => p.id)).toEqual(["a", "d"]);
  });

  it("skips drafted players, sorts best-first, caps at the offer size and keeps to the slot line", () => {
    const players = [
      mk("m1", 80), mk("m2", 85), mk("m3", 75), mk("m4", 72), mk("m5", 71), mk("m6", 90),
      mk("d1", 95, "CB"),
    ];
    expect(buildOffer(players, "CM", new Set(["m6"])).map((p) => p.id)).toEqual(["m2", "m1", "m3", "m4"]);
  });

  it("returns an empty offer when nobody eligible clears the floor", () => {
    expect(buildOffer([mk("x", 60)], "CM", new Set())).toEqual([]);
  });
});
