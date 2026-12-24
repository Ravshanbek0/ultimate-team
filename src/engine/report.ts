import type { PositionLine } from "./types";
import { createRng } from "./rng";
import { PLAYER_RATING_MODEL, POSITION_LINES } from "./config";
import { effectiveRating, type XIEntry } from "./strength";
import { USER_TEAM_ID, type CompetitionTeam, type PlayedMatch, type TournamentRecord } from "./worldcup";

export interface PlayerTournamentStat {
  playerId: string;
  appearances: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  motm: number;
  avgRating: number;
  bestRating: number;
}

export interface MatchPlayerRatings {
  /** Index into the user's matches (in play order). */
  matchIndex: number;
  ratings: Record<string, number>;
  /** Best-rated player of the user's team, or `null` when the user's team lost. */
  motmId: string | null;
}

export interface PlayerReport {
  players: PlayerTournamentStat[];
  matches: MatchPlayerRatings[];
  /** The user's best average-rated player over the tournament. */
  mvpId: string | null;
}

export function userMatchesOf(record: TournamentRecord): PlayedMatch[] {
  return record.matches.filter((m) => m.teamA === USER_TEAM_ID || m.teamB === USER_TEAM_ID);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Per-match 0-10 player ratings and tournament totals for the user's XI, derived from a recorded
 * tournament. Deterministic from `seed`. Purely descriptive: it never feeds back into results.
 */
export function buildPlayerReport(seed: string, userXi: XIEntry[], record: TournamentRecord): PlayerReport {
  const rng = createRng(`${seed}#ratings`);
  const m = PLAYER_RATING_MODEL;
  const matches = userMatchesOf(record);

  const stats = new Map<string, PlayerTournamentStat & { ratingSum: number }>();
  for (const { player } of userXi) {
    stats.set(player.id, {
      playerId: player.id,
      appearances: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      motm: 0,
      avgRating: 0,
      bestRating: 0,
      ratingSum: 0,
    });
  }

  const perMatch: MatchPlayerRatings[] = matches.map((match, matchIndex) => {
    const userIsA = match.teamA === USER_TEAM_ID;
    const conceded = userIsA ? match.goalsB : match.goalsA;
    const won = match.winnerId === USER_TEAM_ID;
    const lost = match.winnerId !== null && !won;
    const mine = match.goals.filter((g) => g.teamId === USER_TEAM_ID);

    const ratings: Record<string, number> = {};
    let best: { id: string; value: number } | null = null;

    for (const { slot, player } of userXi) {
      const goals = mine.filter((g) => g.scorerId === player.id).length;
      const assists = mine.filter((g) => g.assistId === player.id).length;
      const line: PositionLine = POSITION_LINES[slot.position];

      let value = m.BASE + (player.rating - m.QUALITY_ANCHOR) * m.PER_QUALITY_POINT;
      value += goals * m.GOAL + assists * m.ASSIST;
      value += won ? m.WIN : lost ? m.LOSS : 0;
      if (conceded === 0) {
        value += line === "GK" ? m.CLEAN_SHEET_GK : line === "DEF" ? m.CLEAN_SHEET_DEF : line === "MID" ? m.CLEAN_SHEET_MID : 0;
      } else if (line === "GK") {
        value += m.CONCEDED_GK * Math.max(0, conceded - 1);
      }
      value += (rng() - 0.5) * 2 * m.NOISE;
      value = round1(Math.min(m.MAX, Math.max(m.MIN, value)));

      ratings[player.id] = value;
      if (!best || value > best.value) best = { id: player.id, value };

      const stat = stats.get(player.id)!;
      stat.appearances += 1;
      stat.goals += goals;
      stat.assists += assists;
      if (conceded === 0 && (line === "GK" || line === "DEF")) stat.cleanSheets += 1;
      stat.ratingSum += value;
      stat.bestRating = Math.max(stat.bestRating, value);
    }

    const motmId = best && !lost ? best.id : null;
    if (motmId) stats.get(motmId)!.motm += 1;
    return { matchIndex, ratings, motmId };
  });

  const players = Array.from(stats.values())
    .map(({ ratingSum, ...rest }) => ({ ...rest, avgRating: rest.appearances ? round1(ratingSum / rest.appearances) : 0 }))
    .sort((a, b) => b.avgRating - a.avgRating || b.goals - a.goals);

  return { players, matches: perMatch, mvpId: players[0] && players[0].appearances > 0 ? players[0].playerId : null };
}

export interface GoldenBootEntry {
  playerId: string;
  teamId: string;
  goals: number;
  assists: number;
}

/** Top scorers of the whole simulated tournament (all 48 teams), goals then assists. */
export function buildGoldenBoot(record: TournamentRecord, limit = 8): GoldenBootEntry[] {
  const table = new Map<string, GoldenBootEntry>();
  const entry = (playerId: string, teamId: string) => {
    let row = table.get(playerId);
    if (!row) {
      row = { playerId, teamId, goals: 0, assists: 0 };
      table.set(playerId, row);
    }
    return row;
  };
  for (const match of record.matches) {
    for (const goal of match.goals) {
      entry(goal.scorerId, goal.teamId).goals += 1;
      if (goal.assistId) entry(goal.assistId, goal.teamId).assists += 1;
    }
  }
  return Array.from(table.values())
    .filter((row) => row.goals > 0)
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.playerId.localeCompare(b.playerId))
    .slice(0, limit);
}

export interface TeamSummary {
  id: string;
  name: string;
  groupId: string;
  isUser: boolean;
  attack: number;
  defense: number;
  gk: number;
  /** Average of attack and defense: one number to rank teams by. */
  power: number;
  /** 1 = strongest of the 48. */
  rank: number;
}

export function summarizeTeams(teams: CompetitionTeam[]): TeamSummary[] {
  const rows = teams.map((t) => ({
    id: t.id,
    name: t.name,
    groupId: t.groupId,
    isUser: t.isUser,
    attack: t.attack,
    defense: t.defense,
    gk: t.gk,
    power: (t.attack + t.defense) / 2,
  }));
  const ranked = [...rows].sort((a, b) => b.power - a.power || a.name.localeCompare(b.name));
  return rows.map((row) => ({ ...row, rank: ranked.findIndex((r) => r.id === row.id) + 1 }));
}

export interface LineStrength {
  line: PositionLine;
  mine: number;
  /** Average of the same line across the 47 real national teams. */
  field: number;
}

const LINES: PositionLine[] = ["GK", "DEF", "MID", "FWD"];

export function lineAverage(xi: XIEntry[], line: PositionLine): number | null {
  const values = xi.filter(({ slot }) => POSITION_LINES[slot.position] === line).map(({ slot, player }) => effectiveRating(player, slot.position));
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function lineStrengths(userXi: XIEntry[], teams: CompetitionTeam[]): LineStrength[] {
  const npcs = teams.filter((t) => !t.isUser);
  return LINES.flatMap((line) => {
    const mine = lineAverage(userXi, line);
    if (mine === null) return [];
    const others = npcs.map((t) => lineAverage(t.xi, line)).filter((v): v is number => v !== null);
    const field = others.length ? others.reduce((a, b) => a + b, 0) / others.length : mine;
    return [{ line, mine, field }];
  });
}
