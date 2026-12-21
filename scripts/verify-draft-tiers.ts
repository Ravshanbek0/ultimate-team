import playersData from "../src/data/players.json" with { type: "json" };
import squadsData from "../src/data/squads.json" with { type: "json" };
import type { Player, Squad } from "../src/engine/types.ts";
import { FORMATIONS, type FormationName } from "../src/engine/formations.ts";
import { effectiveRating, positionPenalty } from "../src/engine/strength.ts";
import { POSITION_PENALTY } from "../src/engine/config.ts";
import {
  buildSquadTierPools,
  nextBronzeStreak,
  pickSquadFromPool,
  playerTier,
  rollSpinTier,
} from "../src/engine/draftTiers.ts";
import { mulberry32 } from "../src/engine/rng.ts";

/**
 * Simulates the draft spin mechanic (Step 1 of the tiered-spins task): for every formation,
 * repeatedly spins all 11 slots and, at each spin, takes the top-rated player among the
 * (at most SPIN_OFFER_SIZE) players offered -- the best case a rational player would reach.
 * Checks the targets this mechanic was tuned for: average XI rating >= 80, average 2.5-4.5
 * GOLD-tier players per XI, and under 3% of drafts ending with zero GOLD players.
 */

const PLAYERS = playersData as Player[];
const SQUADS = squadsData as Squad[];
const PLAYERS_BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

const SQUAD_TIER_POOLS = buildSquadTierPools(SQUADS, PLAYERS_BY_ID);

const TRIALS_PER_FORMATION = 5000;
const TARGET_MIN_AVG_RATING = 80;
const TARGET_GOLD_RANGE: [number, number] = [2.5, 4.5];
const TARGET_MAX_ZERO_GOLD_PCT = 3;

function getSquadPlayers(squad: Squad): Player[] {
  return squad.playerIds.map((id) => PLAYERS_BY_ID.get(id)).filter((p): p is Player => p !== undefined);
}

function simulateOneDraft(rng: () => number, formation: FormationName): Player[] {
  const slots = FORMATIONS[formation];
  const usedIds = new Set<string>();
  const xi: Player[] = [];
  let bronzeStreak = 0;

  for (const slot of slots) {
    const tier = rollSpinTier(rng, bronzeStreak);
    bronzeStreak = nextBronzeStreak(bronzeStreak, tier);
    const squad = pickSquadFromPool(rng, SQUAD_TIER_POOLS[tier]);

    const offer = getSquadPlayers(squad)
      .filter((p) => !usedIds.has(p.id))
      .filter((p) => positionPenalty(slot.position, p.positions) >= POSITION_PENALTY.SAME_LINE)
      .sort((a, b) => effectiveRating(b, slot.position) - effectiveRating(a, slot.position));

    const picked = offer[0];
    if (!picked) continue; // no eligible player in this squad for this line; skip (rare, mirrors a forced re-spin)
    usedIds.add(picked.id);
    xi.push(picked);
  }

  return xi;
}

let failures = 0;
function fail(message: string): void {
  failures++;
  console.error(`✗ ${message}`);
}

const rng = mulberry32(42);

for (const formation of Object.keys(FORMATIONS) as FormationName[]) {
  let ratingSum = 0;
  let goldSum = 0;
  let zeroGoldCount = 0;
  let completeTrials = 0;

  for (let i = 0; i < TRIALS_PER_FORMATION; i++) {
    const xi = simulateOneDraft(rng, formation);
    if (xi.length !== FORMATIONS[formation].length) continue; // incomplete draft, excluded from averages
    completeTrials++;
    const avgRating = xi.reduce((sum, p) => sum + p.rating, 0) / xi.length;
    const goldCount = xi.filter((p) => playerTier(p.rating) === "GOLD").length;
    ratingSum += avgRating;
    goldSum += goldCount;
    if (goldCount === 0) zeroGoldCount++;
  }

  const avgXIRating = ratingSum / completeTrials;
  const avgGoldPerXI = goldSum / completeTrials;
  const zeroGoldPct = (zeroGoldCount / completeTrials) * 100;

  console.log(
    `${formation}: avg XI rating ${avgXIRating.toFixed(2)}, avg GOLD/XI ${avgGoldPerXI.toFixed(2)}, zero-GOLD ${zeroGoldPct.toFixed(2)}% (${completeTrials} complete drafts)`,
  );

  if (avgXIRating < TARGET_MIN_AVG_RATING) {
    fail(`${formation}: avg XI rating ${avgXIRating.toFixed(2)} is below target ${TARGET_MIN_AVG_RATING}`);
  }
  if (avgGoldPerXI < TARGET_GOLD_RANGE[0] || avgGoldPerXI > TARGET_GOLD_RANGE[1]) {
    fail(`${formation}: avg GOLD/XI ${avgGoldPerXI.toFixed(2)} is outside target range [${TARGET_GOLD_RANGE[0]}, ${TARGET_GOLD_RANGE[1]}]`);
  }
  if (zeroGoldPct > TARGET_MAX_ZERO_GOLD_PCT) {
    fail(`${formation}: zero-GOLD rate ${zeroGoldPct.toFixed(2)}% exceeds target ${TARGET_MAX_ZERO_GOLD_PCT}%`);
  }
}

if (failures > 0) {
  console.error(`\n${failures} draft-tier target(s) missed.`);
  process.exit(1);
} else {
  console.log("\nOK: every formation meets the draft-tier targets.");
}
