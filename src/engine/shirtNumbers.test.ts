import { describe, expect, it } from "vitest";
import playersJson from "../data/players.json";
import squadsJson from "../data/squads.json";
import { assignShirtNumbers, preferredNumber } from "./shirtNumbers";
import type { Player } from "./types";

const players = playersJson as unknown as Player[];
const byId = new Map(players.map((p) => [p.id, p]));
const get = (id: string) => byId.get(id)!;

describe("shirt numbers", () => {
  it("every player has a real number between 1 and 99", () => {
    for (const p of players) {
      const n = preferredNumber(p);
      expect(n, p.id).toBeGreaterThanOrEqual(1);
      expect(n, p.id).toBeLessThanOrEqual(99);
    }
  });

  it("numbers are unique inside every national squad", () => {
    for (const squad of squadsJson) {
      const nums = squad.playerIds.map((id) => preferredNumber({ id }));
      expect(new Set(nums).size, squad.id).toBe(nums.length);
    }
  });

  it("known stars keep their real numbers", () => {
    expect(preferredNumber(get("cristiano-ronaldo-26"))).toBe(7);
    expect(preferredNumber(get("lionel-messi-26"))).toBe(10);
    expect(preferredNumber(get("kylian-mbappe-26"))).toBe(10);
  });

  it("two players wanting 7: the icon keeps it, the other gets 17", () => {
    const out = assignShirtNumbers([get("vinicius-junior-26"), get("cristiano-ronaldo-26")]);
    expect(out["cristiano-ronaldo-26"]).toBe(7);
    expect(out["vinicius-junior-26"]).toBe(17);
  });

  it("without an icon the higher rating keeps the number", () => {
    const out = assignShirtNumbers([get("son-heung-min-26"), get("vinicius-junior-26")]);
    expect(out["vinicius-junior-26"]).toBe(7);
    expect(out["son-heung-min-26"]).toBe(17);
  });

  it("an alternative number never takes another player's own real number", () => {
    // Dembele and Vinicius both want 7 (Ronaldo keeps it); Saliba really wears 17, so neither of them may take it.
    const out = assignShirtNumbers(["cristiano-ronaldo-26", "ousmane-dembele-26", "vinicius-junior-26", "william-saliba-26"].map(get));
    expect(out["william-saliba-26"]).toBe(preferredNumber(get("william-saliba-26")));
    expect(out["cristiano-ronaldo-26"]).toBe(7);
    expect(new Set(Object.values(out)).size).toBe(4);
  });

  it("an XI never has two equal numbers, whatever the mix", () => {
    for (let i = 0; i < 40; i++) {
      const xi = Array.from({ length: 11 }, (_, k) => players[(i * 37 + k * 53) % players.length]);
      const unique = [...new Map(xi.map((p) => [p.id, p])).values()];
      const out = assignShirtNumbers(unique);
      expect(new Set(Object.values(out)).size).toBe(unique.length);
    }
  });

  it("is deterministic regardless of input order", () => {
    const xi = ["cristiano-ronaldo-26", "vinicius-junior-26", "kylian-mbappe-26", "lionel-messi-26"].map(get);
    expect(assignShirtNumbers(xi)).toEqual(assignShirtNumbers([...xi].reverse()));
  });
});
