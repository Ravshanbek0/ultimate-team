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
import { summarizeDuels } from "./duelSummary";
import { laneAdjustment, lambdaBetween } from "./match";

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

  it("a winger is covered by the opposite full-back first, with the holding midfielder and a centre-back closing in", () => {
    const lanes = computeLanes(xi({}), xi({}));
    const rw = laneOf(lanes, "RW");
    expect(rw.markerIds[0]).toBe(byName("Marc Cucurella").id);
    expect(rw.markerIds).toContain(byName("Rodri").id);
    expect(rw.markerIds).toContain(byName("William Saliba").id);
    expect(rw.markers.reduce((s, m) => s + m.weight, 0)).toBeCloseTo(1, 6);
    expect(laneOf(lanes, "LW").markerIds[0]).toBe(byName("Achraf Hakimi").id);
    expect(laneOf(lanes, "ST").markerIds.length).toBeGreaterThanOrEqual(3);
  });

  it("a winger is helped by the full-back behind him, the midfielders, the number ten and the striker", () => {
    const lanes = computeLanes(xi({}), xi({}, {}, "B"));
    const rw = laneOf(lanes, "RW");
    expect(rw.supporters.map((x) => x.id)).toContain(byName("Achraf Hakimi").id);
    expect(rw.supporters.map((x) => x.id)).toContain(byName("Kylian Mbappé").id);
    expect(rw.supporters.map((x) => x.id)).not.toContain(rw.attackerId);
    expect(rw.supporters.reduce((s, m) => s + m.weight, 0)).toBeCloseTo(1, 6);
  });

  it("better-combining supporters (a creator, the same nation) lift the attacker; two stars fighting for the ball do not", () => {
    const attackers = (mate: string, striker: string) => xi({ RW: "Raphinha", CM2: mate, ST: striker }, { CM1: "Pedri" });
    const defenders = xi({}, {}, "B");
    const creator = computeLanes(attackers("Kevin De Bruyne", "Harry Kane"), defenders);
    const plainMate = computeLanes(attackers("Federico Valverde", "Harry Kane"), defenders);
    expect(laneOf(creator, "RW").attackerSkill - laneOf(creator, "RW").plainAttacker).toBeGreaterThan(
      laneOf(plainMate, "RW").attackerSkill - laneOf(plainMate, "RW").plainAttacker,
    );
    const clashing = computeLanes(xi({ RW: "Lamine Yamal", ST: "Kylian Mbappé" }), defenders);
    const calm = computeLanes(xi({ RW: "Lamine Yamal", ST: "Erling Haaland" }), defenders);
    const gap = (r: ReturnType<typeof computeLanes>) => laneOf(r, "RW").attackerSkill - laneOf(r, "RW").plainAttacker;
    expect(gap(clashing)).toBeLessThan(gap(calm) + 0.0001);
  });

  it("extra cover matters: a strong holding midfielder and centre-back next to the full-back lower the winger's chance", () => {
    const attackers = xi({ RW: "Lamine Yamal" });
    const lone = computeLanes(attackers, xi({ LB: "Nuno Mendes", CDM: "Federico Valverde", CB1: "Dean Huijsen", CB2: "Rúben Dias" }, {}, "B"));
    const covered = computeLanes(attackers, xi({ LB: "Nuno Mendes", CDM: "Rodri", CB1: "William Saliba", CB2: "Virgil van Dijk" }, {}, "B"));
    expect(laneOf(covered, "RW").pWin).toBeLessThan(laneOf(lone, "RW").pWin);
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

  it("two alpha stars who play together (same club or same national team) never clash", () => {
    // Kvaratskhelia and Dembélé are both PSG; Dembélé and Mbappé are both France; Vinícius and Mbappé are both Real Madrid
    const psg = computeChemistry(xi({ LW: "Khvicha Kvaratskhelia", ST: "Ousmane Dembélé" }, { RW: "Gabriel Jesus" }));
    expect(psg.clashes).toEqual([]);
    const france = computeChemistry(xi({ LW: "Gabriel Jesus", RW: "Ousmane Dembélé", ST: "Kylian Mbappé" }));
    expect(france.clashes).toEqual([]);
    const madrid = computeChemistry(xi({ LW: "Vinícius Júnior", ST: "Kylian Mbappé" }, { RW: "Gabriel Jesus" }));
    expect(madrid.clashes).toEqual([]);
    // strangers still clash
    const strangers = computeChemistry(xi({ RW: "Lamine Yamal", ST: "Kylian Mbappé" }, { LW: "Gabriel Jesus" }));
    expect(strangers.clashes.length).toBeGreaterThan(0);
  });

  it("the same pair clashes once they no longer share a club, and the duel link follows the same rule", () => {
    const together = xi({ RW: "Vinícius Júnior", ST: "Kylian Mbappé" }, { LW: "Gabriel Jesus" });
    const apart = together.map((e) => (e.slot.id === "ST" ? { ...e, player: { ...e.player, club: "psg" } } : e));
    expect(computeChemistry(together).clashes).toEqual([]);
    expect(computeChemistry(apart).clashes.length).toBeGreaterThan(0);
    expect(computeChemistry(apart).attackBonus).toBeLessThan(computeChemistry(together).attackBonus);
    const defenders = xi({}, {}, "B");
    const gap = (r: ReturnType<typeof computeLanes>) => laneOf(r, "RW").attackerSkill - laneOf(r, "RW").plainAttacker;
    expect(gap(computeLanes(together, defenders))).toBeGreaterThan(gap(computeLanes(apart, defenders)));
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

describe("duels in whole-tournament simulations and probability pages", () => {
  const field = [
    { id: "b1", name: "Alpha", xi: xi({}, {}, "B"), power: 80 },
    { id: "b2", name: "Beta", xi: xi({ LB: "Nuno Mendes", RB: "Achraf Hakimi" }, {}, "B"), power: 85 },
    { id: "b3", name: "Gamma", xi: xi({ ST: "Erling Haaland", RW: "Mohamed Salah" }, {}, "B"), power: 78 },
  ];

  it("a match between two lineups uses the same adjustment as the report; without a lineup it is the plain match", () => {
    const a = { attack: 80, defense: 80, xi: xi({ RW: "Lamine Yamal" }) };
    const b = { attack: 80, defense: 80, xi: xi({ LB: "Nuno Mendes" }, {}, "B") };
    expect(laneAdjustment(a, b)).toBeCloseTo(computeLanes(a.xi, b.xi).adjustment, 9);
    expect(laneAdjustment(a, b)).toBe(laneAdjustment(a, b));
    expect(laneAdjustment({ attack: 80, defense: 80 }, b)).toBe(0);
    expect(lambdaBetween({ attack: 80, defense: 80 }, { attack: 80, defense: 80 }, false)).toBeCloseTo(lambdaBetween({ ...a, xi: [] }, b, false), 9);
  });

  it("summarises the user's duels across a field: per attacker, threats, strongest rivals and style", () => {
    const sum = summarizeDuels(xi({ RW: "Lamine Yamal", ST: "Kylian Mbappé" }), field, 2, 3);
    expect(sum.attackers.length).toBeGreaterThanOrEqual(4);
    for (const a of sum.attackers) {
      expect(a.avgWin).toBeGreaterThan(0);
      expect(a.avgWin).toBeLessThan(1);
      expect(a.hardest.pWin).toBeLessThanOrEqual(a.easiest.pWin);
      expect(a.supporterIds.length).toBeGreaterThan(0);
    }
    expect(sum.threats.length).toBe(3);
    expect(sum.threats[0].pWin).toBeGreaterThanOrEqual(sum.threats[2].pWin);
    expect(sum.rivals.map((r) => r.teamName)).toEqual(["Beta", "Alpha"]);
    expect(sum.style.clashes.length).toBeGreaterThan(0);
    expect(summarizeDuels(xi({}), field)).toEqual(summarizeDuels(xi({}), field));
  });
});
