import { describe, expect, it } from "vitest";
import type { Player, Position } from "./types";
import type { XIEntry } from "./strength";
import { applyChemistry, computeChemistry } from "./chemistry";
import { CHEMISTRY_MODEL } from "./config";

function entry(id: string, position: Position, rating: number, nation: string, club?: string): XIEntry {
  const player: Player = { id, name: id, nation, positions: [position], rating, attack: rating, defense: rating, ...(position === "GK" ? { gk: rating } : {}), ...(club ? { club } : {}) };
  return { slot: { id: `${position}-${id}`, position, x: 0, y: 0 } as XIEntry["slot"], player };
}

describe("computeChemistry", () => {
  it("rewards same-nation players in the same unit, separately for defence and attack", () => {
    const xi = [
      entry("gk", "GK", 80, "ESP"),
      entry("cb1", "CB", 80, "ESP"),
      entry("cb2", "CB", 80, "FRA"),
      entry("st1", "ST", 80, "BRA"),
      entry("st2", "ST", 80, "BRA"),
    ];
    const c = computeChemistry(xi);
    expect(c.nationLinks.map((l) => [l.nation, l.unit])).toEqual(
      expect.arrayContaining([
        ["ESP", "defense"],
        ["BRA", "attack"],
      ]),
    );
    expect(c.defenseBonus).toBeGreaterThan(0);
    expect(c.attackBonus).toBeGreaterThan(0);
  });

  it("does not link a defender with a forward of the same nation (different units)", () => {
    const xi = [entry("cb", "CB", 80, "ESP"), entry("st", "ST", 80, "ESP"), entry("gk", "GK", 80, "FRA")];
    expect(computeChemistry(xi).nationLinks).toHaveLength(0);
  });

  it("rewards an even line and penalises a lopsided one", () => {
    const even = [entry("a", "CB", 80, "A"), entry("b", "CB", 81, "B"), entry("c", "RB", 82, "C"), entry("d", "LB", 80, "D")];
    const lopsided = [entry("a", "CB", 90, "A"), entry("b", "CB", 70, "B"), entry("c", "RB", 82, "C"), entry("d", "LB", 80, "D")];
    expect(computeChemistry(even).cohesion[0]).toMatchObject({ line: "DEF", kind: "cohesive" });
    expect(computeChemistry(even).defenseBonus).toBeGreaterThan(0);
    expect(computeChemistry(lopsided).cohesion[0]).toMatchObject({ line: "DEF", kind: "uneven" });
    expect(computeChemistry(lopsided).defenseBonus).toBeLessThan(0);
  });

  it("never moves attack or defense by more than the cap", () => {
    const xi = Array.from({ length: 10 }, (_, i) => entry(`p${i}`, i < 5 ? "CB" : "ST", 80, "ESP"));
    const c = computeChemistry(xi);
    expect(Math.abs(c.attackBonus)).toBeLessThanOrEqual(CHEMISTRY_MODEL.TOTAL_CAP);
    expect(Math.abs(c.defenseBonus)).toBeLessThanOrEqual(CHEMISTRY_MODEL.TOTAL_CAP);
  });

  it("rewards clubmates in the same unit even when their nations differ, and more than a nation link", () => {
    const clubmates = [entry("gk", "GK", 80, "BEL", "rma"), entry("cb", "CB", 80, "BRA", "rma"), entry("x", "ST", 80, "FRA", "other"), entry("y", "CM", 80, "ENG", "other2")];
    const c = computeChemistry(clubmates);
    expect(c.clubLinks).toEqual([{ club: "rma", unit: "defense", names: ["gk", "cb"] }]);
    expect(c.nationLinks).toHaveLength(0);
    const compatriots = [entry("gk", "GK", 80, "ESP"), entry("cb", "CB", 80, "ESP"), entry("x", "ST", 80, "FRA"), entry("y", "CM", 80, "ENG")];
    expect(c.defenseBonus).toBeGreaterThan(computeChemistry(compatriots).defenseBonus);
  });

  it("does not link clubmates in different units, or players with no club", () => {
    const xi = [entry("cb", "CB", 80, "A", "rma"), entry("st", "ST", 80, "B", "rma"), entry("p", "CM", 80, "C"), entry("q", "CAM", 80, "D")];
    expect(computeChemistry(xi).clubLinks).toHaveLength(0);
  });

  it("a pair from the same club and the same nation gets both links, within the unit cap", () => {
    const both = [entry("a", "CB", 80, "ESP", "fcb"), entry("b", "CB", 80, "ESP", "fcb")];
    const c = computeChemistry(both);
    expect(c.nationLinks).toHaveLength(1);
    expect(c.clubLinks).toHaveLength(1);
    const nationOnly = computeChemistry([entry("a", "CB", 80, "ESP"), entry("b", "CB", 80, "ESP")]);
    expect(c.defenseBonus).toBeGreaterThan(nationOnly.defenseBonus);
    const many = Array.from({ length: 6 }, (_, i) => entry(`m${i}`, "CM", 80, "ESP", "fcb"));
    expect(computeChemistry(many).attackBonus).toBeLessThanOrEqual(CHEMISTRY_MODEL.LINK_UNIT_CAP + 0.5);
  });

  it("applyChemistry adds the bonuses and leaves the keeper rating alone", () => {
    const chem = { attackBonus: 1, defenseBonus: -0.5, nationLinks: [], clubLinks: [], cohesion: [], clashes: [], synergies: [], leaders: [], leaderBonus: 0 };
    expect(applyChemistry({ attack: 70, defense: 72, gk: 80 }, chem)).toEqual({ attack: 71, defense: 71.5, gk: 80 });
  });
});
