import { type RNG, shuffleInPlace } from "./rng";
import { computeLambda } from "./match";
import { poissonRandom } from "./poisson";
import { EXTRA_TIME_FACTOR } from "./config";
import type { XIEntry } from "./strength";

/**
 * UEFA Champions League, current format (CLAUDE.md section 5.4): a 36-team league phase where every
 * team plays 8 different opponents, 2 from each of the 4 pots (4 home, 4 away); positions 1-8 go to the
 * round of 16, 9-24 play a two-legged knockout play-off, 25-36 are out. Then two-legged round of 16,
 * quarter-finals and semi-finals, and a single final on neutral ground.
 * Pure and deterministic: everything is drawn from the rng that is passed in.
 */

export type UclRound = "playoff" | "r16" | "qf" | "sf" | "final";
/** Where a team's season ends. "league" = out in the league phase, the rest = lost in that round. */
export type UclFinish = "league" | "playoff" | "r16" | "qf" | "sf" | "final" | "champion";
export const UCL_FINISH_ORDER: UclFinish[] = ["league", "playoff", "r16", "qf", "sf", "final", "champion"];

export const UCL_TEAMS = 36;
export const UCL_POTS = 4;
export const UCL_POT_SIZE = 9;
export const UCL_DIRECT_R16 = 8;
export const UCL_PLAYOFF_LAST = 24;

export interface UclTeam {
  id: string;
  name: string;
  pot: 1 | 2 | 3 | 4;
  attack: number;
  defense: number;
  gk: number;
  isUser: boolean;
  xi: XIEntry[];
}

export interface UclFixture {
  homeId: string;
  awayId: string;
}

export interface UclTableRow {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

export interface UclLeagueMatch {
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
}

export interface UclLeg {
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
}

export interface UclTie {
  round: UclRound;
  /** Hosts the first leg (the final's single match is "A"). */
  teamA: string;
  teamB: string;
  legs: UclLeg[];
  /** Goals over both legs, extra time included. */
  aggregateA: number;
  aggregateB: number;
  extraTime: boolean;
  penalties: boolean;
  winnerId: string;
}

export interface UclRunResult {
  /** League phase, best first. */
  table: UclTableRow[];
  matches: UclLeagueMatch[];
  ties: UclTie[];
  finishOf: Record<string, UclFinish>;
  championId: string;
}

/**
 * League-phase fixtures. Inside each pot the teams form one ring (each plays the next and the previous),
 * and between two pots they form one ring of 18 (each plays two of the other pot); every pairing is
 * oriented along the ring, so each team gets exactly one home and one away game against each pot:
 * 8 opponents, 4 home, 4 away, no repeat. (UEFA's draw also keeps clubs of one country apart; this does not.)
 */
export function drawLeaguePhase(rng: RNG, teams: UclTeam[]): UclFixture[] {
  const pots: string[][] = [];
  for (let p = 1; p <= UCL_POTS; p++) pots.push(shuffleInPlace(rng, teams.filter((t) => t.pot === p).map((t) => t.id)));
  const fixtures: UclFixture[] = [];
  for (let p = 0; p < UCL_POTS; p++) {
    const a = pots[p];
    for (let i = 0; i < a.length; i++) fixtures.push({ homeId: a[i], awayId: a[(i + 1) % a.length] });
    for (let q = p + 1; q < UCL_POTS; q++) {
      const b = shuffleInPlace(rng, [...pots[q]]);
      for (let i = 0; i < a.length; i++) {
        fixtures.push({ homeId: a[i], awayId: b[i] });
        fixtures.push({ homeId: b[i], awayId: a[(i + 1) % a.length] });
      }
    }
  }
  return fixtures;
}

const emptyRow = (teamId: string): UclTableRow => ({
  teamId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0,
});

/** Points, goal difference, goals scored, then a random draw (standing in for UEFA's further tiebreakers). */
export function rankTable(rng: RNG, matches: UclLeagueMatch[], teamIds: string[]): UclTableRow[] {
  const rows = new Map(teamIds.map((id) => [id, emptyRow(id)]));
  for (const m of matches) {
    const h = rows.get(m.homeId)!;
    const a = rows.get(m.awayId)!;
    h.played++; a.played++;
    h.goalsFor += m.homeGoals; h.goalsAgainst += m.awayGoals;
    a.goalsFor += m.awayGoals; a.goalsAgainst += m.homeGoals;
    if (m.homeGoals > m.awayGoals) { h.won++; a.lost++; h.points += 3; }
    else if (m.homeGoals < m.awayGoals) { a.won++; h.lost++; a.points += 3; }
    else { h.drawn++; a.drawn++; h.points++; a.points++; }
  }
  const luck = new Map(teamIds.map((id) => [id, rng()]));
  return [...rows.values()].sort(
    (x, y) =>
      y.points - x.points ||
      y.goalsFor - y.goalsAgainst - (x.goalsFor - x.goalsAgainst) ||
      y.goalsFor - x.goalsFor ||
      luck.get(y.teamId)! - luck.get(x.teamId)!,
  );
}

type Strengths = Pick<UclTeam, "attack" | "defense" | "gk">;

/** One 90-minute match: [home goals, away goals]. */
export function playLegGoals(rng: RNG, home: Strengths, away: Strengths): [number, number] {
  return [poissonRandom(rng, computeLambda(home.attack, away.defense, true)), poissonRandom(rng, computeLambda(away.attack, home.defense, false))];
}

/**
 * A two-legged tie: `a` hosts the first leg, `b` the second. Level on aggregate: extra time after the
 * second leg (at the second leg's host), then penalties (goalkeeper-weighted, as everywhere else).
 */
export function playTwoLegs(rng: RNG, round: UclRound, a: UclTeam, b: UclTeam): UclTie {
  const [h1, a1] = playLegGoals(rng, a, b);
  const [h2, a2] = playLegGoals(rng, b, a);
  let aggA = h1 + a2;
  let aggB = a1 + h2;
  let extraTime = false;
  let penalties = false;
  const legs: UclLeg[] = [
    { homeId: a.id, awayId: b.id, homeGoals: h1, awayGoals: a1 },
    { homeId: b.id, awayId: a.id, homeGoals: h2, awayGoals: a2 },
  ];
  if (aggA === aggB) {
    extraTime = true;
    const etB = poissonRandom(rng, computeLambda(b.attack, a.defense, true) * EXTRA_TIME_FACTOR);
    const etA = poissonRandom(rng, computeLambda(a.attack, b.defense, false) * EXTRA_TIME_FACTOR);
    aggA += etA;
    aggB += etB;
    legs[1] = { ...legs[1], homeGoals: h2 + etB, awayGoals: a2 + etA };
  }
  let winnerId: string;
  if (aggA !== aggB) winnerId = aggA > aggB ? a.id : b.id;
  else {
    penalties = true;
    winnerId = rng() < 0.5 + (a.gk - b.gk) / 400 ? a.id : b.id;
  }
  return { round, teamA: a.id, teamB: b.id, legs, aggregateA: aggA, aggregateB: aggB, extraTime, penalties, winnerId };
}

/** The single final on neutral ground. */
export function playFinal(rng: RNG, a: UclTeam, b: UclTeam): UclTie {
  let goalsA = poissonRandom(rng, computeLambda(a.attack, b.defense, false));
  let goalsB = poissonRandom(rng, computeLambda(b.attack, a.defense, false));
  let extraTime = false;
  let penalties = false;
  if (goalsA === goalsB) {
    extraTime = true;
    goalsA += poissonRandom(rng, computeLambda(a.attack, b.defense, false) * EXTRA_TIME_FACTOR);
    goalsB += poissonRandom(rng, computeLambda(b.attack, a.defense, false) * EXTRA_TIME_FACTOR);
  }
  let winnerId: string;
  if (goalsA !== goalsB) winnerId = goalsA > goalsB ? a.id : b.id;
  else {
    penalties = true;
    winnerId = rng() < 0.5 + (a.gk - b.gk) / 400 ? a.id : b.id;
  }
  return {
    round: "final", teamA: a.id, teamB: b.id,
    legs: [{ homeId: a.id, awayId: b.id, homeGoals: goalsA, awayGoals: goalsB }],
    aggregateA: goalsA, aggregateB: goalsB, extraTime, penalties, winnerId,
  };
}

/** Play-off ties grouped by the round-of-16 seeds that their winners will meet. */
export const PLAYOFF_GROUPS = [
  { seeded: [15, 16], unseeded: [17, 18], r16Seeds: [1, 2] },
  { seeded: [13, 14], unseeded: [19, 20], r16Seeds: [3, 4] },
  { seeded: [11, 12], unseeded: [21, 22], r16Seeds: [5, 6] },
  { seeded: [9, 10], unseeded: [23, 24], r16Seeds: [7, 8] },
] as const;

/** Quarter-final pairings by round-of-16 seed (seeds 1 and 2 can only meet in the final), then the semi-finals. */
export const QF_PAIRS: [number, number][] = [[1, 8], [2, 7], [3, 6], [4, 5]];
export const SF_PAIRS: [number, number][] = [[0, 2], [1, 3]];

/** Plays one whole season: league phase, play-offs, knockout rounds and the final. */
export function simulateUclOnce(rng: RNG, teams: UclTeam[]): UclRunResult {
  const byId = new Map(teams.map((t) => [t.id, t]));
  const ids = teams.map((t) => t.id);
  const matches: UclLeagueMatch[] = drawLeaguePhase(rng, teams).map((f) => {
    const [hg, ag] = playLegGoals(rng, byId.get(f.homeId)!, byId.get(f.awayId)!);
    return { homeId: f.homeId, awayId: f.awayId, homeGoals: hg, awayGoals: ag };
  });
  const table = rankTable(rng, matches, ids);
  const at = (position: number) => byId.get(table[position - 1].teamId)!;
  const finishOf: Record<string, UclFinish> = {};
  for (const row of table.slice(UCL_PLAYOFF_LAST)) finishOf[row.teamId] = "league";
  const ties: UclTie[] = [];

  // Knockout play-off: seeded (9-16) hosts the second leg; each tie's unseeded opponent is drawn within its pair.
  const r16Opponents = new Map<number, UclTeam>();
  for (const group of PLAYOFF_GROUPS) {
    const unseeded = shuffleInPlace(rng, [...group.unseeded]);
    const winners: UclTeam[] = [];
    group.seeded.forEach((seed, i) => {
      const tie = playTwoLegs(rng, "playoff", at(unseeded[i]), at(seed));
      ties.push(tie);
      const winner = byId.get(tie.winnerId)!;
      const loser = tie.winnerId === tie.teamA ? tie.teamB : tie.teamA;
      finishOf[loser] = "playoff";
      winners.push(winner);
    });
    shuffleInPlace(rng, winners);
    group.r16Seeds.forEach((seed, i) => r16Opponents.set(seed, winners[i]));
  }

  // Round of 16: the top-8 team hosts the second leg.
  const r16Winner = new Map<number, UclTeam>();
  for (let seed = 1; seed <= UCL_DIRECT_R16; seed++) {
    const tie = playTwoLegs(rng, "r16", r16Opponents.get(seed)!, at(seed));
    ties.push(tie);
    finishOf[tie.winnerId === tie.teamA ? tie.teamB : tie.teamA] = "r16";
    r16Winner.set(seed, byId.get(tie.winnerId)!);
  }

  const rankOf = new Map(table.map((row, i) => [row.teamId, i]));
  const knockoutRound = (round: UclRound, pairs: [UclTeam, UclTeam][]): UclTeam[] =>
    pairs.map(([x, y]) => {
      // the better league-phase finisher hosts the second leg
      const [first, second] = rankOf.get(x.id)! < rankOf.get(y.id)! ? [y, x] : [x, y];
      const tie = playTwoLegs(rng, round, first, second);
      ties.push(tie);
      finishOf[tie.winnerId === tie.teamA ? tie.teamB : tie.teamA] = round;
      return byId.get(tie.winnerId)!;
    });

  const qfWinners = knockoutRound("qf", QF_PAIRS.map(([s, t]) => [r16Winner.get(s)!, r16Winner.get(t)!]));
  const sfWinners = knockoutRound("sf", SF_PAIRS.map(([i, j]) => [qfWinners[i], qfWinners[j]]));
  const final = playFinal(rng, sfWinners[0], sfWinners[1]);
  ties.push(final);
  finishOf[final.winnerId === final.teamA ? final.teamB : final.teamA] = "final";
  finishOf[final.winnerId] = "champion";
  return { table, matches, ties, finishOf, championId: final.winnerId };
}
