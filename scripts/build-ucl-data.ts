/**
 * Generates the UCL mode's data (src/data/ucl/*.json and src/data/competitions/ucl.json) from the compact
 * tuples in ucl-source.ts (each club's starting XI) and ucl-bench.ts (about seven more squad players per club, so a
 * club is more than eleven names and a Champions League draft has real choices).
 *
 * - A player who is also in the World Cup data (same name and nation) keeps that rating, so one person never
 *   has two different ratings; everyone else uses the rating written in ucl-source.ts (the author's estimate).
 * - attack/defense/gk follow the per-position offsets of CLAUDE.md section 19.
 * Run: npm run build-ucl-data
 */
import { mkdirSync, writeFileSync } from "node:fs";
import wcPlayers from "../src/data/players.json" with { type: "json" };
import { UCL_CLUBS } from "./ucl-source.ts";
import { UCL_BENCH } from "./ucl-bench.ts";
import type { Position } from "../src/engine/types.ts";

const OFFSETS: Record<Position, [number, number]> = {
  GK: [-50, -20], CB: [-25, 8], RB: [-15, 2], LB: [-15, 2], CDM: [-15, 5], CM: [-8, -8], CAM: [0, -20],
  RW: [2, -25], LW: [2, -25], ST: [5, -30],
};

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const clamp = (n: number) => Math.max(1, Math.min(99, n));

// A World Cup rating is reused for the same person only: same normalised name and nation, and both goalkeepers or both
// outfield (Alisson Santos, a Shakhtar winger, is not the goalkeeper Alisson Becker).
const wcRating = new Map<string, number>();
for (const p of wcPlayers) wcRating.set(`${norm(p.name)}|${p.nation}|${p.positions[0] === "GK"}`, p.rating);

for (const id of Object.keys(UCL_BENCH)) if (!UCL_CLUBS.some((c) => c.id === id)) throw new Error(`Bench for unknown club ${id}`);

const players: unknown[] = [];
const squads: unknown[] = [];
const numbers: Record<string, number> = {};
const seen = new Set<string>();
let reused = 0;

for (const club of UCL_CLUBS) {
  const ids: string[] = [];
  const rows = [...club.xi, ...(UCL_BENCH[club.id] ?? [])];
  const used = new Set(rows.map((r) => r[4]).filter((n) => n > 0));
  for (const [name, nation, pos, ownRating, number] of rows) {
    const id = `${slug(name)}-ucl`;
    if (seen.has(id)) throw new Error(`Duplicate player ${name}`);
    seen.add(id);
    const known = wcRating.get(`${norm(name)}|${nation}|${pos === "GK"}`);
    if (known !== undefined) reused++;
    const rating = known ?? ownRating;
    const [a, d] = OFFSETS[pos];
    const player: Record<string, unknown> = { id, name, nation, positions: [pos], rating, attack: clamp(rating + a), defense: clamp(rating + d) };
    if (pos === "GK") player.gk = rating;
    player.club = club.id;
    players.push(player);
    ids.push(id);
    let n = number;
    if (n <= 0) { n = 2; while (used.has(n)) n++; used.add(n); }
    numbers[id] = n;
  }
  squads.push({ id: `${club.id}-ucl`, kind: "club", code: club.code, name: club.name, year: 2027, playerIds: ids });
}

const pots: Record<string, string[]> = { "1": [], "2": [], "3": [], "4": [] };
for (const club of UCL_CLUBS) pots[String(club.pot)].push(`${club.id}-ucl`);

mkdirSync("src/data/ucl", { recursive: true });
const write = (file: string, data: unknown) => writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
write("src/data/ucl/players.json", players);
write("src/data/ucl/squads.json", squads);
write("src/data/ucl/shirtNumbers.json", numbers);
write("src/data/competitions/ucl.json", { season: "2026-27", pots });
console.log(`UCL data: ${squads.length} clubs, ${players.length} players (${reused} reuse a World Cup rating)`);
