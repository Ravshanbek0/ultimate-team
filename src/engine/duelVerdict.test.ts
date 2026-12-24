import { describe, expect, it } from "vitest";
import { playVerdict } from "./duelVerdict";

describe("playVerdict", () => {
  it("the better goal difference wins, whatever the goals scored", () => {
    const v = playVerdict({ goalsFor: 2, goalsAgainst: 0 }, { goalsFor: 5, goalsAgainst: 4 });
    expect(v).toMatchObject({ winner: "me", reason: "goalDifference", gd: { me: 2, opponent: 1 } });
  });

  it("is the mirror image from the other player's point of view", () => {
    const a = { goalsFor: 1, goalsAgainst: 3 };
    const b = { goalsFor: 0, goalsAgainst: 0 };
    expect(playVerdict(a, b).winner).toBe("opponent");
    expect(playVerdict(b, a).winner).toBe("me");
  });

  it("with an equal goal difference the one who scored more wins", () => {
    const v = playVerdict({ goalsFor: 3, goalsAgainst: 2 }, { goalsFor: 1, goalsAgainst: 0 });
    expect(v).toMatchObject({ winner: "me", reason: "goalsScored" });
  });

  it("is a tie (penalty shootout) only when both goal difference and goals scored are level", () => {
    expect(playVerdict({ goalsFor: 2, goalsAgainst: 2 }, { goalsFor: 2, goalsAgainst: 2 })).toMatchObject({ winner: "tie", reason: "tie" });
    expect(playVerdict({ goalsFor: 0, goalsAgainst: 0 }, { goalsFor: 1, goalsAgainst: 1 }).winner).not.toBe("tie");
  });
});
