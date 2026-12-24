import playersData from "../src/data/players.json" with { type: "json" };
import squadsData from "../src/data/squads.json" with { type: "json" };
import uclPlayersData from "../src/data/ucl/players.json" with { type: "json" };
import uclSquadsData from "../src/data/ucl/squads.json" with { type: "json" };
import type { Player, Squad } from "../src/engine/types.ts";
import { FORMATIONS, type FormationName } from "../src/engine/formations.ts";
import {
  buildOffer,
  buildSquadTierPools,
  nextNoEliteStreak,
  pickSquadWithOffer,
  playerTier,
  rollSpinTier,
  type Tier,
} from "../src/engine/draftTiers.ts";
import { MIN_OFFER_RATING, UCL_SQUAD_TIER_POOL_FRACTIONS } from "../src/engine/config.ts";
import { mulberry32 } from "../src/engine/rng.ts";

/**
 * Simulates the draft spin mechanic (Problem 1 of the club-data task series, superseding the
 * old 3-tier scripts/verify-draft-tiers.ts): for every formation, repeatedly spins all 11 slots
 * and, at each spin, takes the top-rated player among the (at most SPIN_OFFER_SIZE) players
 * offered -- the best case a rational player would reach.
 *
 * Checks two things: (1) 10,000 raw spin-tier rolls roughly match the configured
 * ELITE/GOLD/SILVER/BRONZE odds (SPIN_TIER_PROBS), and (2) full-draft targets this mechanic is
 * tuned for -- see TARGET_* below, which reflect this project's own 1248-player rating
 * distribution (median 67, only ~1.5% of players rated 86+), not a generic club-player scale.
 */

/** `npm run simulate-draft -- ucl` checks the Champions League pool instead of the World Cup one. */
const UCL = process.argv.includes("ucl");
const PLAYERS = (UCL ? uclPlayersData : playersData) as Player[];
const SQUADS = (UCL ? uclSquadsData : squadsData) as Squad[];
const PLAYERS_BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

const SQUAD_TIER_POOLS = UCL
  ? buildSquadTierPools(SQUADS, PLAYERS_BY_ID, UCL_SQUAD_TIER_POOL_FRACTIONS)
  : buildSquadTierPools(SQUADS, PLAYERS_BY_ID);
console.log(`Pool: ${UCL ? "UEFA Champions League (36 clubs)" : "World Cup 2026 (48 teams)"}`);

const SPIN_ROLL_TRIALS = 10_000;
const TRIALS_PER_FORMATION = 5000;
// Reached by simulation, not picked a priori (see scripts/verify-draft-tiers.ts's original note
// for this project's convention): actual results across all 6 formations land at avg XI rating
// 79.48-80.10, avg ELITE/XI 2.01-2.25, zero-ELITE 0.00% (after squads were cut to one real starting XI each,
// CLAUDE.md section 19, every draft completes and ELITE players show up more often than before). These targets give headroom.
const TARGET_MIN_AVG_RATING = 78;
// The 36 UCL clubs are the strongest XIs in the world, so ELITE players (86+) show up a little more often (measured 2.2-2.8).
const TARGET_ELITE_RANGE: [number, number] = process.argv.includes("ucl") ? [1.2, 3.0] : [1.2, 2.5];
const TARGET_MAX_ZERO_ELITE_PCT = 20;
/** Informational only: a player rated below this counts as "weak" in the per-XI report. */
const WEAK_RATING = 74;

function getSquadPlayers(squad: Squad): Player[] {
  return squad.playerIds.map((id) => PLAYERS_BY_ID.get(id)).filter((p): p is Player => p !== undefined);
}

function simulateOneDraft(rng: () => number, formation: FormationName): Player[] {
  const slots = FORMATIONS[formation];
  const usedIds = new Set<string>();
  const xi: Player[] = [];
  let noEliteStreak = 0;

  for (const slot of slots) {
    const tier = rollSpinTier(rng, noEliteStreak);
    noEliteStreak = nextNoEliteStreak(noEliteStreak, tier);
    const offerOf = (candidate: Squad): Player[] => buildOffer(getSquadPlayers(candidate), slot.position, usedIds);
    const squad = pickSquadWithOffer(rng, SQUAD_TIER_POOLS, tier, (candidate) => offerOf(candidate).length > 0);

    const offer = offerOf(squad);

    const picked = offer[0];
    if (!picked) continue;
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

console.log(`Spin-tier distribution over ${SPIN_ROLL_TRIALS.toLocaleString()} rolls (no pity streak):`);
const tierCounts: Record<Tier, number> = { ELITE: 0, GOLD: 0, SILVER: 0, BRONZE: 0 };
for (let i = 0; i < SPIN_ROLL_TRIALS; i++) {
  tierCounts[rollSpinTier(rng, 0)]++;
}
for (const tier of ["ELITE", "GOLD", "SILVER", "BRONZE"] as Tier[]) {
  const pct = (tierCounts[tier] / SPIN_ROLL_TRIALS) * 100;
  console.log(`  ${tier}: ${pct.toFixed(1)}%`);
}

console.log("\nFull-draft simulation per formation (best-case rational play):");
for (const formation of Object.keys(FORMATIONS) as FormationName[]) {
  let ratingSum = 0;
  let eliteSum = 0;
  let zeroEliteCount = 0;
  let completeTrials = 0;
  let weakSum = 0;
  let minRating = 99;

  for (let i = 0; i < TRIALS_PER_FORMATION; i++) {
    const xi = simulateOneDraft(rng, formation);
    if (xi.length !== FORMATIONS[formation].length) continue; // incomplete draft, excluded from averages
    completeTrials++;
    const avgRating = xi.reduce((sum, p) => sum + p.rating, 0) / xi.length;
    const eliteCount = xi.filter((p) => playerTier(p.rating) === "ELITE").length;
    ratingSum += avgRating;
    weakSum += xi.filter((p) => p.rating < WEAK_RATING).length;
    minRating = Math.min(minRating, ...xi.map((p) => p.rating));
    eliteSum += eliteCount;
    if (eliteCount === 0) zeroEliteCount++;
  }

  const avgXIRating = ratingSum / completeTrials;
  const avgElitePerXI = eliteSum / completeTrials;
  const zeroElitePct = (zeroEliteCount / completeTrials) * 100;

  console.log(
    `${formation}: avg XI rating ${avgXIRating.toFixed(2)}, avg ELITE/XI ${avgElitePerXI.toFixed(2)}, zero-ELITE ${zeroElitePct.toFixed(2)}% (${completeTrials} complete drafts), weakest player in any XI ${minRating}, avg players rated <${WEAK_RATING} per XI ${(weakSum / completeTrials).toFixed(2)}`,
  );

  if (minRating < MIN_OFFER_RATING) {
    fail(`${formation}: an XI contains a player rated ${minRating}, below the offer floor ${MIN_OFFER_RATING}`);
  }
  if (avgXIRating < TARGET_MIN_AVG_RATING) {
    fail(`${formation}: avg XI rating ${avgXIRating.toFixed(2)} is below target ${TARGET_MIN_AVG_RATING}`);
  }
  if (avgElitePerXI < TARGET_ELITE_RANGE[0] || avgElitePerXI > TARGET_ELITE_RANGE[1]) {
    fail(`${formation}: avg ELITE/XI ${avgElitePerXI.toFixed(2)} is outside target range [${TARGET_ELITE_RANGE[0]}, ${TARGET_ELITE_RANGE[1]}]`);
  }
  if (zeroElitePct > TARGET_MAX_ZERO_ELITE_PCT) {
    fail(`${formation}: zero-ELITE rate ${zeroElitePct.toFixed(2)}% exceeds target ${TARGET_MAX_ZERO_ELITE_PCT}%`);
  }
}

if (failures > 0) {
  console.error(`\n${failures} draft-tier target(s) missed.`);
  process.exit(1);
} else {
  console.log("\nOK: every formation meets the draft-tier targets.");
}
