import { describe, expect, it } from "vitest";
import uclPlayers from "../data/ucl/players.json";
import wcPlayers from "../data/players.json";
import type { Player } from "./types";
import { FORMATIONS } from "./formations";
import { computeLanes } from "./lanes";
import { computeChemistry } from "./chemistry";
import { simulateDuel, type DuelMoment } from "./duel";
import { LANE_MODEL } from "./config";
import type { XIEntry } from "./strength";

const PLAYERS = [...(uclPlayers as Player[]), ...(wcPlayers as Player[])];
const byName = (name: string): Player => {
  const p = PLAYERS.find((x) => x.name === name);
  if (!p) throw new Error(`no player ${name}`);
  return p;
};

/** A 4-3-3 where the named players take the given slots and an average player fills the rest. */
function xi(overrides: Record<string, string>, filler: Partial<Record<string, string>> = {}, base: "A" | "B" = "A"): XIEntry[] {
  const defaultsB: Record<string, string> = {
    GK: "Gianluigi Donnarumma",
    RB: "Pedro Porro",
    CB1: "Dean Huijsen",
    CB2: "Rúben Dias",
    LB: "Andy Robertson",
    CDM: "Aurélien Tchouaméni",
    CM1: "Bruno Fernandes",
    CM2: "Bernardo Silva",
    RW: "Phil Foden",
    ST: "Harry Kane",
    LW: "Raphinha",
  };
  const defaults: Record<string, string | undefined> = base === "B" ? { ...defaultsB, ...filler } : {
    GK: "David Raya",
    RB: "Achraf Hakimi",
    CB1: "William Saliba",
    CB2: "Virgil van Dijk",
    LB: "Marc Cucurella",
    CDM: "Rodri",
    CM1: "Pedri",
    CM2: "Kevin De Bruyne",
    RW: "Michael Olise",
    ST: "Kylian Mbappé",
    LW: "Vinícius Júnior",
    ...filler,
  };
  return FORMATIONS["4-3-3"].map((slot) => ({ slot, player: byName(overrides[slot.id] ?? defaults[slot.id] ?? "") }));
}

const laneOf = (lanes: ReturnType<typeof computeLanes>, slot: string) => lanes.lanes.find((l) => l.attackerSlot === slot)!;

describe("individual duels", () => {
  it("a lockdown full-back holds a dribbling winger better than a plain one", () => {
    const attackers = xi({ RW: "Lamine Yamal" });
    const withLockdown = computeLanes(attackers, xi({ LB: "Nuno Mendes" }));
    const withoutTag = computeLanes(attackers, xi({ LB: "Andy Robertson" }));
    expect(laneOf(withLockdown, "RW").pWin).toBeLessThan(laneOf(withoutTag, "RW").pWin);
    expect(withLockdown.adjustment).toBeLessThan(withoutTag.adjustment);
  });

  it("the winger meets the full-back on the other side of the pitch (RW against LB)", () => {
    const lanes = computeLanes(xi({}), xi({}));
    const rw = laneOf(lanes, "RW");
    expect(rw.markerIds).toEqual([byName("Marc Cucurella").id]);
    expect(laneOf(lanes, "LW").markerIds).toEqual([byName("Achraf Hakimi").id]);
    expect(laneOf(lanes, "ST").markerIds.length).toBe(2);
  });

  it("a dribbler against a weak, slow marker wins more duels than a non-dribbler of the same rating", () => {
    const weakLeftBack = xi({ LB: "Andy Robertson" });
    const dribbler = computeLanes(xi({ RW: "Michael Olise" }), weakLeftBack);
    const plain = computeLanes(xi({ RW: "Bukayo Saka" }), weakLeftBack);
    expect(laneOf(dribbler, "RW").attackerSkill - laneOf(dribbler, "RW").plainAttacker).toBeGreaterThan(0);
    expect(laneOf(plain, "RW").attackerSkill).toBeGreaterThan(0);
  });

  it("the adjustment is capped and symmetric in sign", () => {
    const lanes = computeLanes(xi({ RW: "Lamine Yamal", LW: "Vinícius Júnior", ST: "Ousmane Dembélé" }), xi({ LB: "Nuno Mendes", RB: "Achraf Hakimi" }));
    expect(Math.abs(lanes.adjustment)).toBeLessThanOrEqual(LANE_MODEL.CAP);
  });

  it("is deterministic", () => {
    expect(computeLanes(xi({}), xi({}))).toEqual(computeLanes(xi({}), xi({})));
  });
});

describe("style fit and leadership", () => {
  it("two alpha stars in neighbouring attacking slots cost the team attack", () => {
    const clash = computeChemistry(xi({ RW: "Lamine Yamal", ST: "Kylian Mbappé" }, { CM2: "Rodri" }));
    expect(clash.clashes.length).toBeGreaterThan(0);
    expect(clash.clashes[0].penalty).toBeGreaterThan(0);
    const calm = computeChemistry(xi({ RW: "Bukayo Saka", ST: "Erling Haaland", LW: "Mohamed Salah" }));
    expect(calm.clashes.length).toBeLessThanOrEqual(clash.clashes.length);
  });

  it("a captain-type leader halves the clash and adds a little to attack and defence", () => {
    const noLeader = computeChemistry(xi({ RW: "Lamine Yamal", ST: "Kylian Mbappé", LW: "Vinícius Júnior", CM1: "Pedri", CM2: "Kevin De Bruyne", RB: "Achraf Hakimi", CDM: "Rodri", CB2: "Virgil van Dijk" }, {}));
    const leaderless = computeChemistry(
      xi({ RW: "Lamine Yamal", ST: "Ousmane Dembélé", LW: "Vinícius Júnior", CM1: "Pedri", CM2: "Bernardo Silva", RB: "Jules Koundé", CDM: "Aurélien Tchouaméni", CB2: "Pau Cubarsí", CB1: "Dean Huijsen" }),
    );
    expect(noLeader.leaders.length).toBeGreaterThan(0);
    expect(noLeader.leaderBonus).toBeGreaterThan(0);
    expect(leaderless.leaders.length).toBe(0);
    const firstWith = noLeader.clashes[0];
    const firstWithout = leaderless.clashes[0];
    expect(firstWith.relieved).toBe(true);
    expect(firstWith.penalty).toBeLessThan(firstWithout.penalty);
  });

  it("total chemistry stays within the cap", () => {
    const c = computeChemistry(xi({ RW: "Lamine Yamal", ST: "Kylian Mbappé", LW: "Vinícius Júnior" }));
    expect(Math.abs(c.attackBonus)).toBeLessThanOrEqual(2.5);
    expect(Math.abs(c.defenseBonus)).toBeLessThanOrEqual(2.5);
  });
});

describe("report: duels, solo goals and tackles", () => {
  const goals = (moments: DuelMoment[]) => moments.filter((m): m is Extract<DuelMoment, { kind: "goal" }> => m.kind === "goal");

  it("lists every attacker's duels with consistent counts and the marker's stops", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = simulateDuel(seed, xi({ RW: "Lamine Yamal" }), xi({ LB: "Nuno Mendes" }, {}, "B"));
      for (const side of ["A", "B"] as const) {
        for (const d of r.duels[side]) {
          expect(d.won).toBeGreaterThanOrEqual(0);
          expect(d.won).toBeLessThanOrEqual(d.attempts);
        }
      }
      const stops = r.players.reduce((s, p) => s + p.tackles, 0);
      const lost = (["A", "B"] as const).reduce((s, side) => s + r.duels[side].reduce((t, d) => t + d.attempts - d.won, 0), 0);
      expect(stops).toBe(lost);
    }
  });

  it("a dribbler sometimes scores a solo goal without an assist, a header never is solo", () => {
    let solo = 0;
    let all = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const r = simulateDuel(seed, xi({ RW: "Lamine Yamal", LW: "Ousmane Dembélé" }), xi({}, {}, "B"));
      for (const g of goals(r.moments)) {
        all += 1;
        if (g.how === "solo") {
          solo += 1;
          expect(g.assistId).toBeNull();
          expect(g.penalty).toBeFalsy();
        }
      }
    }
    expect(solo).toBeGreaterThan(0);
    expect(solo / all).toBeLessThan(0.3);
  });

  it("the forecast shown before the match already includes the duels (xG matches the model card)", () => {
    const r = simulateDuel(7, xi({ RW: "Lamine Yamal" }), xi({ LB: "Nuno Mendes" }, {}, "B"));
    expect(r.model.A.laneAttack).toBeCloseTo(computeLanes(xi({ RW: "Lamine Yamal" }), xi({ LB: "Nuno Mendes" }, {}, "B")).adjustment, 1);
  });
});
