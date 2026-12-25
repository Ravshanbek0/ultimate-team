import { computeChemistry, type StyleClash, type StyleSynergy } from "./chemistry";
import { computeLanes } from "./lanes";
import type { XIEntry } from "./strength";

/**
 * What the individual duels (engine/lanes.ts) and style fit (chemistry.ts) mean for one lineup across a whole field of
 * opponents: the numbers behind the "Duels" card of the probability pages. Pure and deterministic.
 */

export interface DuelOpponent {
  id: string;
  name: string;
  xi: XIEntry[];
  /** Used only to pick which opponents to list individually (the strongest first). */
  power: number;
}

/** One of the user's attackers: how he fares against the cover he meets in the field. */
export interface DuelAttackerSummary {
  playerId: string;
  slot: string;
  /** Average chance of winning a duel over all opponents. */
  avgWin: number;
  /** The team-mates who help him (biggest share first). */
  supporterIds: string[];
  hardest: { teamName: string; pWin: number };
  easiest: { teamName: string; pWin: number };
}

/** An opposing attacker who is likely to get the better of the user's cover. */
export interface DuelThreat {
  playerId: string;
  teamName: string;
  slot: string;
  pWin: number;
  /** The user's players covering him, main marker first. */
  markerIds: string[];
}

export interface DuelRival {
  teamName: string;
  /** Points added to the user's attack / to the rival's attack by the duels between the two lineups. */
  userAttack: number;
  rivalAttack: number;
}

export interface DuelSummary {
  /** Average over the whole field: what the duels add to the user's attack, and to the opponent's attack against him. */
  avgAttack: number;
  avgConceded: number;
  attackers: DuelAttackerSummary[];
  threats: DuelThreat[];
  rivals: DuelRival[];
  style: { clashes: StyleClash[]; synergies: StyleSynergy[]; leaders: string[]; leaderBonus: number };
}

const mean = (values: number[]) => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);
const round2 = (n: number) => Math.round(n * 100) / 100;

export function summarizeDuels(userXi: XIEntry[], opponents: DuelOpponent[], rivalCount = 5, threatCount = 4): DuelSummary {
  const field = opponents.filter((o) => o.xi.length > 0);
  const mine = field.map((o) => ({ o, lanes: computeLanes(userXi, o.xi), theirs: computeLanes(o.xi, userXi) }));

  const attackers: DuelAttackerSummary[] = [];
  const slots = mine[0]?.lanes.lanes ?? [];
  for (const base of slots) {
    const perOpp = mine
      .map(({ o, lanes }) => ({ name: o.name, lane: lanes.lanes.find((l) => l.attackerId === base.attackerId) }))
      .filter((x): x is { name: string; lane: NonNullable<typeof x.lane> } => x.lane !== undefined);
    if (perOpp.length === 0) continue;
    const sorted = [...perOpp].sort((a, b) => a.lane.pWin - b.lane.pWin);
    attackers.push({
      playerId: base.attackerId,
      slot: base.attackerSlot,
      avgWin: round2(mean(perOpp.map((x) => x.lane.pWin))),
      supporterIds: base.supporters.map((s) => s.id),
      hardest: { teamName: sorted[0].name, pWin: round2(sorted[0].lane.pWin) },
      easiest: { teamName: sorted[sorted.length - 1].name, pWin: round2(sorted[sorted.length - 1].lane.pWin) },
    });
  }
  attackers.sort((a, b) => b.avgWin - a.avgWin);

  const threats: DuelThreat[] = mine
    .flatMap(({ o, theirs }) => theirs.lanes.map((l) => ({ playerId: l.attackerId, teamName: o.name, slot: l.attackerSlot, pWin: round2(l.pWin), markerIds: l.markerIds })))
    .sort((a, b) => b.pWin - a.pWin)
    .slice(0, threatCount);

  const rivals: DuelRival[] = [...mine]
    .sort((a, b) => b.o.power - a.o.power)
    .slice(0, rivalCount)
    .map(({ o, lanes, theirs }) => ({ teamName: o.name, userAttack: round2(lanes.adjustment), rivalAttack: round2(theirs.adjustment) }));

  const chem = computeChemistry(userXi);
  return {
    avgAttack: round2(mean(mine.map((m) => m.lanes.adjustment))),
    avgConceded: round2(mean(mine.map((m) => m.theirs.adjustment))),
    attackers,
    threats,
    rivals,
    style: { clashes: chem.clashes, synergies: chem.synergies, leaders: chem.leaders, leaderBonus: chem.leaderBonus },
  };
}
