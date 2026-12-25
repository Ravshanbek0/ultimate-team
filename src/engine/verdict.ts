import type { Side } from "./match";
import type { OutcomeProbabilities } from "./poisson";
import { DUEL_MODEL } from "./config";
import type { DuelLane, DuelMoment, DuelPlayerRow, DuelReason } from "./duel";

/**
 * "Who decided the match": the goal margin of a duel split into exact, additive parts. Pure.
 *
 * With R the reference side (the winner; in a draw the pre-match favourite) and O the other, the identity
 *   goals(R) - goals(O) = [ xg0(R) - xg0(O) ]                       squad quality (ratings and traits)
 *                       + [ home ]                                  home advantage, if any
 *                       + [ chemistry ] + [ duels ] + [ tactic ]    each step of the expected-goals model, in goals
 *                       + [ red card ]                              what a sending-off changed
 *                       + (goals(R) - xg(R)) + (xg(O) - goals(O))   finishing: chances turned into goals, or not
 * holds exactly, so the numbers the report shows add up to the real score line. A step's value is how many expected
 * goals it moved the margin by when it was added to the model, in this order (so a later step is measured on top of the
 * earlier ones). Positive helps R, negative helps O.
 */

export type FactorCode = "squad" | "home" | "chemistry" | "duels" | "tactic" | "red_card" | "finish_own" | "finish_foe";

export interface VerdictFactor {
  code: FactorCode;
  /** Goals of margin this factor gave the reference side (negative: it favoured the other side). */
  value: number;
  /** For the two finishing factors: whose finishing it is and what it was. */
  side?: Side;
  goals?: number;
  xg?: number;
}

export type VerdictKind = "expected" | "upset" | "even" | "draw";

export interface DuelVerdict {
  kind: VerdictKind;
  /** The winner, or null for a draw. */
  winner: Side | null;
  /** The side the numbers are written for: the winner, or in a draw the side with more expected goals. */
  ref: Side;
  /** The pre-match favourite; null when the two win chances were within `VERDICT_FAVOURITE_GAP`. */
  favourite: Side | null;
  /** The reference side's win chance before kick-off. */
  refChance: number;
  /** Goal margin of the reference side (0 in a draw). */
  margin: number;
  /** What the model expected the margin to be before kick-off (the sum of the model steps, without luck). */
  expectedMargin: number;
  factors: VerdictFactor[];
  /** The factor that moved the margin the most (null when every factor is tiny). */
  dominant: FactorCode | null;
  /** The decisive players, most important first. Same shape as a reason: a code, the team and the values. */
  people: DuelReason[];
}

export interface VerdictInput {
  goals: Record<Side, number>;
  /** Expected goals before kick-off and after any red card. */
  xgPre: Record<Side, number>;
  xgFinal: Record<Side, number>;
  /** Cumulative expected goals after each model step: no home edge, +home, +chemistry, +duels, +tactic (= xgPre). */
  stages: Record<Side, [number, number, number, number, number]>;
  forecast: OutcomeProbabilities;
  moments: DuelMoment[];
  players: DuelPlayerRow[];
  duels: Record<Side, DuelLane[]>;
  playerName: (id: string) => string;
}

const other = (side: Side): Side => (side === "A" ? "B" : "A");
const round2 = (n: number) => Math.round(n * 100) / 100;

function factorsFor(input: VerdictInput, ref: Side): VerdictFactor[] {
  const o = other(ref);
  const step = (side: Side, i: number) => input.stages[side][i + 1] - input.stages[side][i];
  return [
    { code: "squad", value: input.stages[ref][0] - input.stages[o][0] },
    { code: "home", value: step(ref, 0) - step(o, 0) },
    { code: "chemistry", value: step(ref, 1) - step(o, 1) },
    { code: "duels", value: step(ref, 2) - step(o, 2) },
    { code: "tactic", value: step(ref, 3) - step(o, 3) },
    { code: "red_card", value: input.xgFinal[ref] - input.xgPre[ref] - (input.xgFinal[o] - input.xgPre[o]) },
    { code: "finish_own", value: input.goals[ref] - input.xgFinal[ref], side: ref, goals: input.goals[ref], xg: round2(input.xgFinal[ref]) },
    { code: "finish_foe", value: input.xgFinal[o] - input.goals[o], side: o, goals: input.goals[o], xg: round2(input.xgFinal[o]) },
  ];
}

function peopleFor(input: VerdictInput, winner: Side | null, motmId: string | null): DuelReason[] {
  const m = DUEL_MODEL;
  const name = input.playerName;
  const people: DuelReason[] = [];
  const goals = input.moments.filter((x): x is Extract<DuelMoment, { kind: "goal" }> => x.kind === "goal");

  if (winner) {
    const loserGoals = input.goals[other(winner)];
    const decisive = goals.filter((g) => g.side === winner)[loserGoals];
    if (decisive && input.goals[winner] - loserGoals === 1) {
      people.push({
        side: winner,
        code: "winning_goal",
        params: { name: name(decisive.scorerId), minute: decisive.minute, assist: decisive.assistId ? name(decisive.assistId) : "" },
      });
    }
    const scored = new Map<string, number>();
    for (const g of goals.filter((x) => x.side === winner)) scored.set(g.scorerId, (scored.get(g.scorerId) ?? 0) + 1);
    const top = [...scored.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 2) people.push({ side: winner, code: "top_scorer", params: { name: name(top[0]), goals: top[1] } });
  }

  const motm = input.players.find((p) => p.playerId === motmId);
  if (motm) {
    people.push({
      side: motm.side,
      code: "motm",
      params: { name: name(motm.playerId), rating: motm.rating.toFixed(1), goals: motm.goals, assists: motm.assists, saves: motm.saves },
    });
  }

  for (const keeper of input.players.filter((p) => p.saves >= m.VERDICT_KEEPER_SAVES && p.playerId !== motmId)) {
    people.push({
      side: keeper.side,
      code: "keeper",
      params: { name: name(keeper.playerId), saves: keeper.saves, faced: keeper.faced, pct: keeper.faced > 0 ? Math.round((keeper.saves / keeper.faced) * 100) : 0 },
    });
  }

  for (const side of ["A", "B"] as Side[]) {
    const lanes = input.duels[side].filter((d) => d.attempts >= 3);
    const best = [...lanes].sort((a, b) => b.won / b.attempts - a.won / a.attempts)[0];
    if (winner === side && best && best.won / best.attempts >= 0.6) {
      people.push({ side, code: "duel_win", params: { name: name(best.attackerId), marker: name(best.markerIds[0] ?? ""), won: best.won, attempts: best.attempts } });
    }
    // the loser's most dangerous attacker (highest duel chance) who was kept quiet
    const star = [...lanes].sort((a, b) => b.pWin - a.pWin)[0];
    if (winner && side !== winner && star && star.won / star.attempts <= m.VERDICT_HELD_SHARE) {
      people.push({ side, code: "held", params: { name: name(star.attackerId), marker: name(star.markerIds[0] ?? ""), won: star.won, attempts: star.attempts } });
    }
  }

  for (const red of input.moments.filter((x): x is Extract<DuelMoment, { kind: "red" }> => x.kind === "red")) {
    people.push({ side: red.side, code: "red", params: { name: name(red.playerId), minute: red.minute } });
  }
  return people.slice(0, 5);
}

export function buildVerdict(input: VerdictInput, motmId: string | null): DuelVerdict {
  const m = DUEL_MODEL;
  const winner: Side | null = input.goals.A === input.goals.B ? null : input.goals.A > input.goals.B ? "A" : "B";
  const chance: Record<Side, number> = { A: input.forecast.winA, B: input.forecast.winB };
  const favourite: Side | null = Math.abs(chance.A - chance.B) >= m.VERDICT_FAVOURITE_GAP ? (chance.A > chance.B ? "A" : "B") : null;
  const ref: Side = winner ?? (input.xgPre.A >= input.xgPre.B ? "A" : "B");
  const factors = factorsFor(input, ref);
  const expectedMargin = factors.filter((f) => f.code !== "finish_own" && f.code !== "finish_foe").reduce((s, f) => s + f.value, 0);
  const biggest = [...factors].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0];
  const kind: VerdictKind = winner === null ? "draw" : favourite === null ? "even" : favourite === winner ? "expected" : "upset";
  return {
    kind,
    winner,
    ref,
    favourite,
    refChance: chance[ref],
    margin: input.goals[ref] - input.goals[other(ref)],
    expectedMargin,
    factors,
    dominant: biggest && Math.abs(biggest.value) >= m.VERDICT_FACTOR_MIN ? biggest.code : null,
    people: peopleFor(input, winner, motmId),
  };
}
