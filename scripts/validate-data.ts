import players from "../src/data/players.json" with { type: "json" };
import squads from "../src/data/squads.json" with { type: "json" };
import shirtNumbers from "../src/data/shirtNumbers.json" with { type: "json" };
import worldcup from "../src/data/competitions/worldcup.json" with { type: "json" };
import uclPlayers from "../src/data/ucl/players.json" with { type: "json" };
import uclSquads from "../src/data/ucl/squads.json" with { type: "json" };
import uclShirtNumbers from "../src/data/ucl/shirtNumbers.json" with { type: "json" };
import ucl from "../src/data/competitions/ucl.json" with { type: "json" };
import { POSITION_LINES } from "../src/engine/config.ts";
import type { Position } from "../src/engine/types.ts";

let errors = 0;

function fail(message: string): void {
  errors++;
  console.error(`✗ ${message}`);
}

const playerIds = new Set(players.map((p) => p.id));
if (playerIds.size !== players.length) fail("Duplicate player id in players.json");
for (const p of players) {
  const club = (p as { club?: unknown }).club;
  if (club !== undefined && (typeof club !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(club))) fail(`World Cup player ${p.id} has an invalid club id ${JSON.stringify(club)}`);
}

for (const squad of squads) {
  const lineCounts: Record<"GK" | "DEF" | "MID" | "FWD", number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };

  for (const playerId of squad.playerIds) {
    if (!playerIds.has(playerId)) {
      fail(`Squad ${squad.id} references unknown player id "${playerId}"`);
      continue;
    }
    const player = players.find((p) => p.id === playerId)!;
    const primary = player.positions[0] as Position;
    lineCounts[POSITION_LINES[primary]]++;
  }

  // A squad is a single real starting XI (11 players), not a full 23-26 man squad list, so the
  // line floors below describe one XI's shape (e.g. 5-3-2, 4-2-3-1, 3-4-3), not a full-roster split.
  if (squad.playerIds.length !== 11) {
    fail(`Squad ${squad.id} has ${squad.playerIds.length} players, expected exactly 11 (starting XI)`);
  }
  if (lineCounts.GK !== 1) fail(`Squad ${squad.id} has ${lineCounts.GK} GKs, needs exactly 1`);
  if (lineCounts.DEF < 3) fail(`Squad ${squad.id} has only ${lineCounts.DEF} defenders, needs >= 3`);
  if (lineCounts.MID < 1) fail(`Squad ${squad.id} has no midfielders, needs >= 1`);
  if (lineCounts.FWD < 1) fail(`Squad ${squad.id} has no forwards, needs >= 1`);

  // Shirt numbers: every player has one (1-99) and an XI never repeats a number.
  const numbers = (shirtNumbers as Record<string, number>);
  const used = new Set<number>();
  for (const playerId of squad.playerIds) {
    const n = numbers[playerId];
    if (!Number.isInteger(n) || n < 1 || n > 99) fail(`Player "${playerId}" has no valid shirt number in shirtNumbers.json`);
    if (used.has(n)) fail(`Squad ${squad.id} uses shirt number ${n} twice`);
    used.add(n);
  }
}

if (squads.length !== 48) fail(`squads.json has ${squads.length} squads, expected 48`);
if (worldcup.groups.length !== 12) fail(`worldcup.json has ${worldcup.groups.length} groups, expected 12`);

const squadIds = new Set(squads.map((s) => s.id));
const seenTeamIds = new Set<string>();
for (const group of worldcup.groups) {
  if (group.teamIds.length !== 4) {
    fail(`World Cup group ${group.id} has ${group.teamIds.length} teams, expected 4`);
  }
  for (const teamId of group.teamIds) {
    if (!squadIds.has(teamId)) {
      fail(`World Cup group ${group.id} references unknown squad id "${teamId}"`);
      continue;
    }
    if (seenTeamIds.has(teamId)) fail(`Squad ${teamId} appears in more than one World Cup group`);
    seenTeamIds.add(teamId);
  }
}
for (const squad of squads) {
  if (!seenTeamIds.has(squad.id)) fail(`Squad ${squad.id} is not assigned to any World Cup group`);
}

// ---- Champions League mode: 36 clubs, one starting XI each, four pots of nine.
{
  const uclPlayerIds = new Set<string>();
  for (const p of uclPlayers) {
    if (uclPlayerIds.has(p.id)) fail(`Duplicate UCL player id ${p.id}`);
    uclPlayerIds.add(p.id);
    if (playerIds.has(p.id)) fail(`UCL player id ${p.id} clashes with a World Cup player id`);
    if (p.rating < 40 || p.rating > 99) fail(`UCL player ${p.id} has rating ${p.rating} outside 40-99`);
  }
  const uclById = new Map(uclPlayers.map((p) => [p.id, p]));
  const numbers = uclShirtNumbers as Record<string, number>;
  const clubIds = new Set<string>();
  const used = new Set<string>();
  for (const squad of uclSquads) {
    clubIds.add(squad.id);
    const lines = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    const shirt = new Set<number>();
    if (squad.playerIds.length < 11 || squad.playerIds.length > 22) fail(`UCL club ${squad.id} has ${squad.playerIds.length} players, expected 11-22 (a starting XI plus a few squad players)`);
    for (const id of squad.playerIds) {
      const p = uclById.get(id);
      if (!p) { fail(`UCL club ${squad.id} references unknown player "${id}"`); continue; }
      if ((p as { club?: string }).club !== squad.id.replace(/-ucl$/, "")) fail(`UCL player ${id} has club ${JSON.stringify((p as { club?: string }).club)}, expected its squad's "${squad.id.replace(/-ucl$/, "")}"`);
      if (used.has(id)) fail(`UCL player ${id} is in two clubs`);
      used.add(id);
      lines[POSITION_LINES[p.positions[0] as Position]]++;
      const n = numbers[id];
      if (!Number.isInteger(n) || n < 1 || n > 99) fail(`UCL player "${id}" has no valid shirt number`);
      if (shirt.has(n)) fail(`UCL club ${squad.id} uses shirt number ${n} twice`);
      shirt.add(n);
    }
    if (lines.GK < 1 || lines.GK > 3) fail(`UCL club ${squad.id} has ${lines.GK} GKs, needs 1-3`);
    if (lines.DEF < 3) fail(`UCL club ${squad.id} has only ${lines.DEF} defenders`);
    if (lines.MID < 1 || lines.FWD < 1) fail(`UCL club ${squad.id} lacks a midfielder or a forward`);
  }
  if (uclSquads.length !== 36) fail(`ucl squads: ${uclSquads.length} clubs, expected 36`);
  const inPot = new Set<string>();
  for (const [pot, ids] of Object.entries(ucl.pots)) {
    if (ids.length !== 9) fail(`UCL pot ${pot} has ${ids.length} clubs, expected 9`);
    for (const id of ids) {
      if (!clubIds.has(id)) fail(`UCL pot ${pot} references unknown club "${id}"`);
      if (inPot.has(id)) fail(`UCL club ${id} is in two pots`);
      inPot.add(id);
    }
  }
  if (inPot.size !== 36) fail(`UCL pots hold ${inPot.size} clubs, expected 36`);
}

if (errors > 0) {
  console.error(`\n${errors} data validation error(s) found.`);
  process.exit(1);
} else {
  console.log(`OK: ${players.length} players, ${squads.length} squads, ${worldcup.groups.length} World Cup groups; UCL: ${uclPlayers.length} players, ${uclSquads.length} clubs.`);
}
