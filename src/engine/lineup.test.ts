import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import type { Player, Squad } from "./types";
import { FORMATIONS, type FormationName } from "./formations";
import { canSwap, detectFormation, lineupPower, rearrange, swapSlots } from "./lineup";
import { effectiveRating, type XIEntry } from "./strength";

const PLAYERS = playersData as Player[];
const BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));
const SQUADS = squadsData as Squad[];
const squadPlayers = (i: number) => SQUADS[i].playerIds.map((id) => BY_ID.get(id)!);

describe("lineup", () => {
  it("rearranging places every player once, the goalkeeper in goal, and never worse than the order given", () => {
    for (let i = 0; i < SQUADS.length; i += 4) {
      const players = squadPlayers(i);
      for (const formation of Object.keys(FORMATIONS) as FormationName[]) {
        const xi = rearrange(players, formation);
        expect(xi).toHaveLength(11);
        expect(new Set(xi.map((e) => e.player.id)).size).toBe(11);
        expect(new Set(xi.map((e) => e.slot.id)).size).toBe(11);
        expect(xi.map((e) => e.slot)).toEqual(FORMATIONS[formation]);
        expect(xi.find((e) => e.slot.position === "GK")!.player.positions).toContain("GK");
        const sum = (list: XIEntry[]) => list.reduce((s, e) => s + effectiveRating(e.player, e.slot.position), 0);
        const naive = players.map((player, k) => ({ slot: FORMATIONS[formation][k], player }));
        expect(sum(xi)).toBeGreaterThanOrEqual(sum(naive) - 1e-9);
      }
    }
  });

  it("is deterministic and keeps an XI already in its best shape", () => {
    const players = squadPlayers(3);
    const a = rearrange(players, "4-3-3");
    expect(rearrange([...players].reverse(), "4-3-3")).toEqual(a);
    expect(rearrange(a.map((e) => e.player), "4-3-3")).toEqual(a);
  });

  it("only lets players of one line trade places, and swapping twice restores the XI", () => {
    const xi = rearrange(squadPlayers(0), "4-3-3");
    expect(canSwap(xi, "GK", "CB1")).toBe(false);
    expect(canSwap(xi, "CB1", "CB1")).toBe(false);
    expect(canSwap(xi, "CB1", "RB")).toBe(true);
    expect(swapSlots(xi, "GK", "ST")).toBe(xi);
    const swapped = swapSlots(xi, "CB1", "RB");
    expect(swapped.find((e) => e.slot.id === "RB")!.player.id).toBe(xi.find((e) => e.slot.id === "CB1")!.player.id);
    expect(swapSlots(swapped, "CB1", "RB")).toEqual(xi);
  });

  it("reports strength and the number of players out of position", () => {
    const xi = rearrange(squadPlayers(5), "4-4-2");
    const power = lineupPower(xi);
    expect(power.rating).toBeGreaterThan(50);
    expect(power.outOfPosition).toBeGreaterThanOrEqual(0);
    const wrong = swapSlots(xi, "CB1", "ST1");
    expect(wrong).toBe(xi); // different lines: refused
  });

  it("reads a formation from the slots (3-5-2 and 5-3-2 share their slot ids, so the first match wins)", () => {
    expect(detectFormation(rearrange(squadPlayers(2), "4-4-2"))).toBe("4-4-2");
    expect(detectFormation(rearrange(squadPlayers(2), "4-2-3-1"))).toBe("4-2-3-1");
  });

  it("does not detect a formation for a made-up XI", () => {
    const xi = rearrange(squadPlayers(1), "4-3-3").slice(0, 10);
    expect(detectFormation(xi)).toBeNull();
  });
});
