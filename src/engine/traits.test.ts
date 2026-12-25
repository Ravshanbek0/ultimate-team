import { describe, expect, it } from "vitest";
import playersData from "../data/players.json";
import squadsData from "../data/squads.json";
import type { Player, Squad } from "./types";
import { FORMATIONS } from "./formations";
import { rearrange } from "./lineup";
import { computeTeamStrength, type XIEntry } from "./strength";
import { aerialAttack, aerialDefense, headerWeight, traitAdjustment, traitsOf } from "./traits";
import { createRng } from "./rng";
import { generateGoalEvents, allocateShots } from "./matchEvents";
import { generateDiscipline, redCardFactor } from "./discipline";

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const byName = (name: string) => PLAYERS.find((p) => p.name === name)!;
const xiOf = (i: number): XIEntry[] =>
  rearrange(SQUADS[i].playerIds.map((id) => PLAYERS.find((p) => p.id === id)!), "4-3-3");

describe("player traits", () => {
  it("a player without an entry changes nothing (zero deviation, position-norm height)", () => {
    const nobody: Player = { ...byName("Harry Kane"), name: "Nobody Atall", id: "nobody" };
    const t = traitsOf(nobody);
    expect(t.aerial).toBe(0);
    expect(t.pace).toBe(0);
    expect(t.finishing).toBe(0);
    expect(t.stopper).toBe(0);
  });

  it("known players carry the qualities they are known for", () => {
    expect(traitsOf(byName("Kylian Mbappé")).pace).toBeGreaterThan(0);
    expect(traitsOf(byName("Kylian Mbappé")).finishing).toBeGreaterThan(0);
    expect(traitsOf(byName("Virgil van Dijk")).aerial).toBeGreaterThan(traitsOf(byName("Lionel Messi")).aerial);
    expect(traitsOf(byName("Thibaut Courtois")).saveRate).toBeGreaterThan(traitsOf(byName("Mike Maignan")).saveRate);
  });

  it("keeper save rate stays inside a realistic band", () => {
    for (const p of PLAYERS.filter((x) => x.positions.includes("GK"))) {
      const r = traitsOf(p).saveRate;
      expect(r).toBeGreaterThanOrEqual(0.55);
      expect(r).toBeLessThanOrEqual(0.78);
    }
  });

  it("the team adjustment is small and capped", () => {
    for (let i = 0; i < SQUADS.length; i++) {
      const adj = traitAdjustment(xiOf(i));
      expect(Math.abs(adj.attack)).toBeLessThanOrEqual(2.5);
      expect(Math.abs(adj.defense)).toBeLessThanOrEqual(2.5);
    }
  });

  it("taller headers are likelier to score a header, and tall defenders raise a team's aerial defence", () => {
    const xi = xiOf(0);
    const st = xi.find((e) => e.slot.position === "ST")!;
    const tall: XIEntry = { slot: st.slot, player: byName("Erling Haaland") };
    const small: XIEntry = { slot: st.slot, player: byName("Lionel Messi") };
    expect(headerWeight(tall)).toBeGreaterThan(headerWeight(small));
    const swapCb = (name: string) => xi.map((e) => (e.slot.id === "CB1" ? { slot: e.slot, player: byName(name) } : e));
    expect(aerialDefense(swapCb("Virgil van Dijk"))).toBeGreaterThan(aerialDefense(swapCb("Lionel Messi")));
    expect(Number.isFinite(aerialAttack(xi))).toBe(true);
    expect(computeTeamStrength(xi).attack).toBeGreaterThan(40);
  });
});

describe("goal routes", () => {
  it("about 16% of goals are headers and about 9% come from corners, and a header from a corner has the taker as its assist", () => {
    const rng = createRng("routes");
    let goals = 0;
    let headers = 0;
    let corners = 0;
    for (let i = 0; i < 4000; i++) {
      const a = xiOf(i % SQUADS.length);
      const b = xiOf((i * 5 + 1) % SQUADS.length);
      for (const g of generateGoalEvents(rng, "A", a, 2, 0, b)) {
        goals++;
        if (g.how === "header" || g.how === "corner") headers++;
        if (g.how === "corner") {
          corners++;
          expect(g.assistId).not.toBeNull();
          expect(g.assistId).not.toBe(g.scorerId);
        }
      }
    }
    expect(headers / goals).toBeGreaterThan(0.1);
    expect(headers / goals).toBeLessThan(0.22);
    expect(corners / goals).toBeGreaterThan(0.05);
    expect(corners / goals).toBeLessThan(0.13);
  });

  it("an aerial striker scores more of the team's headers than a small one", () => {
    const base = xiOf(0);
    const st = base.find((e) => e.slot.position === "ST")!;
    const share = (name: string) => {
      const xi = base.map((e) => (e === st ? { slot: e.slot, player: byName(name) } : e));
      const rng = createRng(`h-${name}`);
      let headers = 0;
      let byStriker = 0;
      for (let i = 0; i < 3000; i++) {
        for (const g of generateGoalEvents(rng, "A", xi, 1, 0, xiOf(7))) {
          if (g.how === "header" || g.how === "corner") {
            headers++;
            if (g.scorerId === byName(name).id) byStriker++;
          }
        }
      }
      return byStriker / headers;
    };
    expect(share("Erling Haaland")).toBeGreaterThan(share("Lionel Messi") + 0.05);
  });

  it("shots are shared out so that the goals scored are never more than the shots on target", () => {
    const xi = xiOf(3);
    const scorers = [xi[8].player.id, xi[9].player.id];
    const lines = allocateShots(createRng("shots"), xi, 12, 5, scorers);
    let shots = 0;
    let on = 0;
    for (const l of lines.values()) {
      expect(l.onTarget).toBeLessThanOrEqual(l.shots);
      shots += l.shots;
      on += l.onTarget;
    }
    expect(shots).toBe(12);
    expect(on).toBe(5);
    for (const id of scorers) expect(lines.get(id)!.onTarget).toBeGreaterThanOrEqual(1);
  });
});

describe("discipline", () => {
  it("a red card for a second yellow follows the second yellow of the same player at the same minute", () => {
    const rng = createRng("cards");
    let reds = 0;
    for (let i = 0; i < 3000; i++) {
      const d = generateDiscipline(rng, { A: xiOf(i % 48), B: xiOf((i + 9) % 48) }, true);
      const yellowsOf = new Map<string, number>();
      for (const c of d.cards) {
        if (c.kind === "yellow") yellowsOf.set(c.playerId, (yellowsOf.get(c.playerId) ?? 0) + 1);
        if (c.kind === "red") {
          reds++;
          if (c.reason === "second_yellow") {
            expect(yellowsOf.get(c.playerId)).toBe(2);
            const second = d.cards.filter((x) => x.playerId === c.playerId && x.kind === "yellow")[1];
            expect(second.minute).toBe(c.minute);
          }
        }
        // nobody collects a card after leaving the pitch
        const redIdx = d.cards.findIndex((x) => x.kind === "red" && x.playerId === c.playerId);
        if (redIdx >= 0) expect(d.cards.indexOf(c)).toBeLessThanOrEqual(redIdx + 0);
      }
      for (const n of yellowsOf.values()) expect(n).toBeLessThanOrEqual(2);
    }
    expect(reds / 3000).toBeGreaterThan(0.05);
    expect(reds / 3000).toBeLessThan(0.35);
  });

  it("when a match is played by hand nobody is booked twice, so there is no red", () => {
    const rng = createRng("hand");
    for (let i = 0; i < 500; i++) {
      const d = generateDiscipline(rng, { A: xiOf(i % 48), B: xiOf((i + 3) % 48) }, false);
      expect(d.cards.some((c) => c.kind === "red")).toBe(false);
      const ids = d.cards.map((c) => c.playerId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("an early own red hurts more than a late one, and the opponent gains by the mirror amount", () => {
    const early = [{ minute: 10, side: "A" as const, playerId: "x", kind: "red" as const }];
    const late = [{ minute: 85, side: "A" as const, playerId: "x", kind: "red" as const }];
    expect(redCardFactor(early, "A")).toBeLessThan(redCardFactor(late, "A"));
    expect(redCardFactor(late, "A")).toBeLessThan(1);
    expect(redCardFactor(early, "B")).toBeGreaterThan(1);
    expect(redCardFactor([], "A")).toBe(1);
    expect(FORMATIONS["4-3-3"]).toHaveLength(11);
  });
});
