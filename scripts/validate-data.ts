import players from "../src/data/players.json" with { type: "json" };
import squads from "../src/data/squads.json" with { type: "json" };
import shirtNumbers from "../src/data/shirtNumbers.json" with { type: "json" };
import worldcup from "../src/data/competitions/worldcup.json" with { type: "json" };
import { POSITION_LINES } from "../src/engine/config.ts";
import type { Position } from "../src/engine/types.ts";

let errors = 0;

function fail(message: string): void {
  errors++;
  console.error(`✗ ${message}`);
}

const playerIds = new Set(players.map((p) => p.id));
if (playerIds.size !== players.length) fail("Duplicate player id in players.json");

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

if (errors > 0) {
  console.error(`\n${errors} data validation error(s) found.`);
  process.exit(1);
} else {
  console.log(`OK: ${players.length} players, ${squads.length} squads, ${worldcup.groups.length} World Cup groups.`);
}
