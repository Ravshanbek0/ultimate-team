import { describe, expect, it } from "vitest";
import type { Player } from "./types";
import { FORMATIONS } from "./formations";
import { computeTeamStrength, effectiveRating, pickScorer, positionPenalty, type XIEntry } from "./strength";
import { createRng } from "./rng";

function makePlayer(overrides: Partial<Player> & Pick<Player, "id" | "positions" | "rating" | "attack" | "defense">): Player {
  return { name: overrides.id, nation: "XXX", ...overrides };
}

describe("positionPenalty", () => {
  it("is 1.0 for a natural position", () => {
    expect(positionPenalty("CB", ["CB", "LB"])).toBe(1.0);
  });

  it("is 0.95 for the same line", () => {
    expect(positionPenalty("RB", ["CB"])).toBe(0.95);
  });

  it("is 0.8 for a different outfield line", () => {
    expect(positionPenalty("CB", ["ST"])).toBe(0.8);
  });

  it("is 0.4 when a GK plays outfield or vice versa", () => {
    expect(positionPenalty("CB", ["GK"])).toBe(0.4);
    expect(positionPenalty("GK", ["ST"])).toBe(0.4);
  });
});

describe("effectiveRating", () => {
  it("scales rating by the position penalty", () => {
    const player = makePlayer({ id: "p1", positions: ["ST"], rating: 90, attack: 90, defense: 20 });
    expect(effectiveRating(player, "ST")).toBe(90);
    expect(effectiveRating(player, "CB")).toBeCloseTo(90 * 0.8);
  });
});

function buildXI(): XIEntry[] {
  const slots = FORMATIONS["4-3-3"];
  const byId: Record<string, Player> = {
    GK: makePlayer({ id: "GK", positions: ["GK"], rating: 80, attack: 10, defense: 50, gk: 80 }),
    RB: makePlayer({ id: "RB", positions: ["RB"], rating: 75, attack: 60, defense: 75 }),
    CB1: makePlayer({ id: "CB1", positions: ["CB"], rating: 78, attack: 35, defense: 80 }),
    CB2: makePlayer({ id: "CB2", positions: ["CB"], rating: 76, attack: 33, defense: 78 }),
    LB: makePlayer({ id: "LB", positions: ["LB"], rating: 75, attack: 60, defense: 75 }),
    CDM: makePlayer({ id: "CDM", positions: ["CDM"], rating: 80, attack: 55, defense: 78 }),
    CM1: makePlayer({ id: "CM1", positions: ["CM"], rating: 82, attack: 75, defense: 65 }),
    CM2: makePlayer({ id: "CM2", positions: ["CM"], rating: 80, attack: 73, defense: 62 }),
    RW: makePlayer({ id: "RW", positions: ["RW"], rating: 85, attack: 88, defense: 35 }),
    ST: makePlayer({ id: "ST", positions: ["ST"], rating: 90, attack: 92, defense: 30 }),
    LW: makePlayer({ id: "LW", positions: ["LW"], rating: 84, attack: 86, defense: 34 }),
  };
  return slots.map((slot) => ({ slot, player: byId[slot.id] }));
}

describe("computeTeamStrength", () => {
  it("returns higher attack for a more attacking XI", () => {
    const xi = buildXI();
    const strength = computeTeamStrength(xi);
    expect(strength.attack).toBeGreaterThan(50);
    expect(strength.defense).toBeGreaterThan(50);
    expect(strength.gk).toBe(80);
  });

  it("drops attack when a forward is replaced by a weak-attack defender", () => {
    const xi = buildXI();
    const withStrongStriker = computeTeamStrength(xi);
    const weakened = xi.map((entry) =>
      entry.slot.id === "ST" ? { ...entry, player: { ...entry.player, attack: 20 } } : entry,
    );
    const withWeakStriker = computeTeamStrength(weakened);
    expect(withWeakStriker.attack).toBeLessThan(withStrongStriker.attack);
  });

  it("returns zeros for an empty XI", () => {
    expect(computeTeamStrength([])).toEqual({ attack: 0, defense: 0, gk: 0 });
  });
});

describe("pickScorer", () => {
  it("never picks the goalkeeper (zero attack weight)", () => {
    const xi = buildXI();
    const rng = createRng("scorer-test");
    for (let i = 0; i < 200; i++) {
      expect(pickScorer(rng, xi)).not.toBe("GK");
    }
  });

  it("favors the highest-attack forward over many picks", () => {
    const xi = buildXI();
    const rng = createRng("scorer-distribution");
    const counts = new Map<string, number>();
    for (let i = 0; i < 5000; i++) {
      const id = pickScorer(rng, xi);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    expect(counts.get("ST")!).toBeGreaterThan(counts.get("CB1") ?? 0);
  });
});
