import { describe, expect, it } from "vitest";
import type { Player, Squad } from "./types";
import { createRng } from "./rng";
import {
  buildSquadTierPools,
  nextBronzeStreak,
  pickSquadFromPool,
  playerTier,
  rollSpinTier,
  squadStrength,
} from "./draftTiers";

function makePlayer(id: string, rating: number): Player {
  return { id, name: id, nation: "XXX", positions: ["CM"], rating, attack: rating, defense: rating };
}

function makeSquad(id: string, playerIds: string[]): Squad {
  return { id, kind: "national", code: id, name: id, year: 2026, playerIds };
}

describe("playerTier", () => {
  it("classifies by the configured rating thresholds", () => {
    expect(playerTier(90)).toBe("GOLD");
    expect(playerTier(84)).toBe("GOLD");
    expect(playerTier(83)).toBe("SILVER");
    expect(playerTier(70)).toBe("SILVER");
    expect(playerTier(69)).toBe("BRONZE");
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
  it("ranks squads strongest-first and splits them GOLD/SILVER/BRONZE by the configured fractions", () => {
    const byId = new Map<string, Player>();
    const squads: Squad[] = [];
    for (let s = 0; s < 48; s++) {
      // Each squad's strength is just s, ascending, so squad "47" is strongest.
      const ids = Array.from({ length: 11 }, (_, i) => `s${s}-p${i}`);
      ids.forEach((id) => byId.set(id, makePlayer(id, s)));
      squads.push(makeSquad(`s${s}`, ids));
    }
    const pools = buildSquadTierPools(squads, byId);
    expect(pools.GOLD.length + pools.SILVER.length + pools.BRONZE.length).toBe(48);
    expect(pools.GOLD.length).toBe(3); // round(48 * 0.06)
    expect(pools.SILVER.length).toBe(14); // round(48 * 0.30)
    // The strongest squad (s47) must land in GOLD, the weakest (s0) in BRONZE.
    expect(pools.GOLD.some((s) => s.id === "s47")).toBe(true);
    expect(pools.BRONZE.some((s) => s.id === "s0")).toBe(true);
  });
});

describe("rollSpinTier", () => {
  it("rolls GOLD/SILVER/BRONZE roughly matching the configured probabilities over many trials", () => {
    const rng = createRng("tier-distribution");
    const counts = { GOLD: 0, SILVER: 0, BRONZE: 0 };
    for (let i = 0; i < 10000; i++) {
      counts[rollSpinTier(rng, 0)]++;
    }
    expect(counts.GOLD / 10000).toBeCloseTo(0.3, 1);
    expect(counts.SILVER / 10000).toBeCloseTo(0.5, 1);
    expect(counts.BRONZE / 10000).toBeCloseTo(0.2, 1);
  });

  it("forces GOLD once the bronze streak reaches the pity threshold", () => {
    const rng = createRng("pity-test");
    expect(rollSpinTier(rng, 2)).toBe("GOLD");
    expect(rollSpinTier(rng, 5)).toBe("GOLD");
  });
});

describe("nextBronzeStreak", () => {
  it("increments on BRONZE and resets otherwise", () => {
    expect(nextBronzeStreak(0, "BRONZE")).toBe(1);
    expect(nextBronzeStreak(1, "BRONZE")).toBe(2);
    expect(nextBronzeStreak(1, "GOLD")).toBe(0);
    expect(nextBronzeStreak(2, "SILVER")).toBe(0);
  });
});

describe("pickSquadFromPool", () => {
  it("only ever returns a squad from the given pool", () => {
    const rng = createRng("pool-pick");
    const pool = [makeSquad("A", []), makeSquad("B", []), makeSquad("C", [])];
    for (let i = 0; i < 50; i++) {
      expect(pool).toContain(pickSquadFromPool(rng, pool));
    }
  });
});
