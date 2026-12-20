import players from "../src/data/players.json" with { type: "json" };
import squads from "../src/data/squads.json" with { type: "json" };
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

  if (squad.playerIds.length < 18 || squad.playerIds.length > 26) {
    fail(`Squad ${squad.id} has ${squad.playerIds.length} players, expected 18-26`);
  }
  // Real official World Cup squads (23-26 players) don't evenly split GK/DEF/MID/FWD the way
  // a hand-authored squad would, so these floors are looser than a textbook 4-4-2 split.
  if (lineCounts.GK < 2) fail(`Squad ${squad.id} has only ${lineCounts.GK} GKs, needs >= 2`);
  if (lineCounts.DEF < 6) fail(`Squad ${squad.id} has only ${lineCounts.DEF} defenders, needs >= 6`);
  if (lineCounts.MID < 4) fail(`Squad ${squad.id} has only ${lineCounts.MID} midfielders, needs >= 4`);
  if (lineCounts.FWD < 3) fail(`Squad ${squad.id} has only ${lineCounts.FWD} forwards, needs >= 3`);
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
