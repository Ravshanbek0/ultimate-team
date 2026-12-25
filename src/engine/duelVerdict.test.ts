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

describe("flipPlayed", () => {
  it("shows the same match from the other side and flipping twice gives it back", async () => {
    const { flipPlayed } = await import("./duelVerdict");
    const m = {
      goals: [
        { side: "A" as const, minute: 10, scorerId: "x", assistId: null },
        { side: "B" as const, minute: 50, scorerId: "y", assistId: "z" },
      ],
      stats: { possessionA: 60, shotsA: 9, shotsB: 3, onTargetA: 5, onTargetB: 1 },
    };
    const f = flipPlayed(m);
    expect(f.goals.map((g) => g.side)).toEqual(["B", "A"]);
    expect(f.stats).toEqual({ possessionA: 40, shotsA: 3, shotsB: 9, onTargetA: 1, onTargetB: 5 });
    expect(flipPlayed(f)).toEqual(m);
  });
});
