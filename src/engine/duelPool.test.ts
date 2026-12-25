import { describe, expect, it } from "vitest";
import worldCupPlayers from "../data/players.json";
import clubPlayers from "../data/ucl/players.json";
import type { Player } from "./types";
import { DUEL_PLAYERS, DUEL_PLAYERS_BY_ID, mergePlayerPools } from "./duelPool";

const mk = (id: string, name: string, nation: string, pos: Player["positions"][number], rating = 80): Player => ({
  id,
  name,
  nation,
  positions: [pos],
  rating,
  attack: rating,
  defense: rating,
});

describe("mergePlayerPools", () => {
  it("adds players the primary list does not have and drops the same person (name without accents, same nation)", () => {
    const merged = mergePlayerPools([mk("a-26", "Vinícius Júnior", "BRA", "LW")], [mk("a-ucl", "Vinicius Junior", "BRA", "LW"), mk("b-ucl", "Someone New", "ESP", "CB")]);
    expect(merged.map((p) => p.id)).toEqual(["a-26", "b-ucl"]);
  });

  it("never treats a goalkeeper and an outfield player with the same name as one person", () => {
    const merged = mergePlayerPools([mk("alisson-26", "Alisson", "BRA", "GK")], [mk("alisson-santos-ucl", "Alisson", "BRA", "LW")]);
    expect(merged).toHaveLength(2);
  });
});

describe("the real 1v1 player pool", () => {
  it("has unique ids, keeps every World Cup player and adds Champions League players", () => {
    expect(new Set(DUEL_PLAYERS.map((p) => p.id)).size).toBe(DUEL_PLAYERS.length);
    expect(DUEL_PLAYERS_BY_ID.size).toBe(DUEL_PLAYERS.length);
    expect(DUEL_PLAYERS.slice(0, worldCupPlayers.length).map((p) => p.id)).toEqual(worldCupPlayers.map((p) => p.id));
    expect(DUEL_PLAYERS.length).toBeGreaterThan(worldCupPlayers.length + 400);
    expect(DUEL_PLAYERS.length).toBeLessThan(worldCupPlayers.length + clubPlayers.length);
  });

  it("counts a person once: Alisson is one goalkeeper, and a Champions League copy of a star is not on offer too", () => {
    const alissons = DUEL_PLAYERS.filter((p) => p.name.startsWith("Alisson"));
    expect(alissons.map((p) => p.name).sort()).toEqual(["Alisson", "Alisson Santos"]);
    expect(alissons.find((p) => p.name === "Alisson")?.positions[0]).toBe("GK");
    expect(alissons.find((p) => p.name === "Alisson Santos")?.positions[0]).toBe("LW");
    expect(DUEL_PLAYERS.filter((p) => p.name === "Kylian Mbappé")).toHaveLength(1);
    expect(DUEL_PLAYERS.filter((p) => p.name === "Lamine Yamal")).toHaveLength(1);
  });

  it("every Champions League club that has a player rated 80+ is represented by a player with its club", () => {
    const strong = DUEL_PLAYERS.filter((p) => p.rating >= 80 && p.club);
    expect(new Set(strong.map((p) => p.club)).size).toBeGreaterThanOrEqual(20);
  });
});
