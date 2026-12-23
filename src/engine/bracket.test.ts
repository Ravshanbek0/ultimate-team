import { describe, expect, it } from "vitest";
import { BRACKET, assignThirdPlaceSlots } from "./bracket";

const GROUPS = "ABCDEFGHIJKL".split("");

function combinations<T>(items: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (items.length < k) return [];
  const [head, ...rest] = items;
  return [...combinations(rest, k - 1).map((c) => [head, ...c]), ...combinations(rest, k)];
}

describe("BRACKET", () => {
  it("has the 32 official knockout matches, numbered 73-104 exactly once", () => {
    expect(BRACKET.map((m) => m.number)).toEqual(Array.from({ length: 32 }, (_, i) => 73 + i));
    const count = (round: string) => BRACKET.filter((m) => m.round === round).length;
    expect([count("r32"), count("r16"), count("qf"), count("sf"), count("thirdPlace"), count("final")]).toEqual([
      16, 8, 4, 2, 1, 1,
    ]);
  });

  it("uses every group's winner and runner-up exactly once in the round of 32, plus 8 third-place slots", () => {
    const refs = BRACKET.filter((m) => m.round === "r32").flatMap((m) => [m.a, m.b]);
    const seen = refs.filter((r) => r.type === "group").map((r) => (r.type === "group" ? `${r.position}${r.group}` : ""));
    expect(new Set(seen).size).toBe(24);
    expect([...seen].sort()).toEqual(GROUPS.flatMap((g) => [`1${g}`, `2${g}`]).sort());
    expect(refs.filter((r) => r.type === "third")).toHaveLength(8);
  });

  it("only feeds matches from earlier-numbered matches, and every winner advances once", () => {
    const feeders = new Map<number, number>();
    for (const m of BRACKET) {
      for (const ref of [m.a, m.b]) {
        if (ref.type === "winner" || ref.type === "loser") {
          expect(ref.match).toBeLessThan(m.number);
          const key = ref.type === "winner" ? ref.match : -ref.match;
          feeders.set(key, (feeders.get(key) ?? 0) + 1);
        }
      }
    }
    // Every round-of-32 .. semi-final winner is used exactly once; both semi-final losers go to the 3rd-place match.
    for (let n = 73; n <= 102; n++) expect(feeders.get(n)).toBe(1);
    expect(feeders.get(-101)).toBe(1);
    expect(feeders.get(-102)).toBe(1);
  });
});

describe("assignThirdPlaceSlots", () => {
  it("finds a legal assignment for every one of the 495 possible sets of qualifying groups", () => {
    const sets = combinations(GROUPS, 8);
    expect(sets).toHaveLength(495);
    const slots = BRACKET.filter((m) => m.thirdFrom);
    for (const qualified of sets) {
      const { byMatch, exact } = assignThirdPlaceSlots(qualified);
      expect(exact).toBe(true);
      expect(byMatch.size).toBe(8);
      expect(new Set(byMatch.values()).size).toBe(8);
      for (const slot of slots) {
        const group = byMatch.get(slot.number)!;
        expect(qualified).toContain(group);
        expect(slot.thirdFrom).toContain(group);
      }
    }
  });

  it("is deterministic and independent of input order", () => {
    const a = assignThirdPlaceSlots(["A", "C", "D", "F", "G", "H", "J", "L"]);
    const b = assignThirdPlaceSlots(["L", "J", "H", "G", "F", "D", "C", "A"]);
    expect([...a.byMatch.entries()]).toEqual([...b.byMatch.entries()]);
  });
});
