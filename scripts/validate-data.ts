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
  if (lineCounts.GK < 2) fail(`Squad ${squad.id} has only ${lineCounts.GK} GKs, needs >= 2`);
  if (lineCounts.DEF < 6) fail(`Squad ${squad.id} has only ${lineCounts.DEF} defenders, needs >= 6`);
  if (lineCounts.MID < 6) fail(`Squad ${squad.id} has only ${lineCounts.MID} midfielders, needs >= 6`);
  if (lineCounts.FWD < 3) fail(`Squad ${squad.id} has only ${lineCounts.FWD} forwards, needs >= 3`);
}

if (worldcup.length !== 48) fail(`worldcup.json has ${worldcup.length} teams, expected 48`);

const potCounts = new Map<number, number>();
for (const team of worldcup) {
  const pot = team.pot ?? 4;
  potCounts.set(pot, (potCounts.get(pot) ?? 0) + 1);
}
for (const pot of [1, 2, 3, 4]) {
  const count = potCounts.get(pot) ?? 0;
  if (count !== 12) fail(`World Cup pot ${pot} has ${count} teams, expected 12`);
}

const worldcupIds = new Set(worldcup.map((t) => t.id));
if (worldcupIds.size !== worldcup.length) fail("Duplicate team id in worldcup.json");

if (errors > 0) {
  console.error(`\n${errors} data validation error(s) found.`);
  process.exit(1);
} else {
  console.log(`OK: ${players.length} players, ${squads.length} squads, ${worldcup.length} World Cup teams.`);
}
