/**
 * Builds public/data/club-players.json: ratings + prices for real club players, sourced from
 * API-Football (v3.football.api-sports.io). Run manually (`npm run build-ratings`) or from a
 * scheduled job; never in the browser. Reads the key from process.env.API_FOOTBALL_KEY -- never
 * hardcode it and never let it reach frontend code.
 *
 * This is a NEW, separate player pool for a future "club league" draft/budget mode, alongside
 * (not replacing) the existing World Cup 2026 national-squad data in src/data/players.json. The
 * two datasets are independent; nothing here touches src/data/.
 *
 * Free-plan resumability: the free API-Football plan allows 100 requests/day, which is not
 * enough to pull all 5 leagues' full player lists in one run. Every page response is cached to
 * scripts/cache/ (gitignored); a page already cached is read from disk instead of re-fetched, so
 * re-running this script on a later day picks up where it left off. A small request-count log
 * (scripts/cache/request-log.json) tracks how many requests have been made today across runs, so
 * the script stops cleanly (exit 0) once the daily budget is spent, rather than erroring.
 *
 * Data-honesty rule (CLAUDE.md): every rating/price here comes from real, fetched stats run
 * through the documented formulas below, or from an explicit, hand-filled override file. Nothing
 * is invented. A player this script cannot rate (no stats, 0 minutes) is skipped entirely, not
 * given a guessed value.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { marketValue, type ClubPosition } from "../src/utils/marketValue.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CACHE_DIR = join(ROOT, "scripts", "cache");
const OUTPUT_PATH = join(ROOT, "public", "data", "club-players.json");
const LEGENDS_PATH = join(ROOT, "data", "club", "legends.json");
const OVERRIDES_PATH = join(ROOT, "data", "club", "overrides.json");
const POSITION_OVERRIDES_PATH = join(ROOT, "data", "club", "positionOverrides.json");

const API_BASE = "https://v3.football.api-sports.io";
const DAILY_REQUEST_LIMIT = Number(process.env.API_FOOTBALL_DAILY_LIMIT ?? 100);
const REQUEST_DELAY_MS = 1500;

/** League id -> [display name, OVR coefficient added to the base rating]. */
const LEAGUES: ReadonlyArray<{ id: number; name: string; coefficient: number }> = [
  { id: 39, name: "Premier League", coefficient: 0 },
  { id: 140, name: "La Liga", coefficient: 0 },
  { id: 135, name: "Serie A", coefficient: -1 },
  { id: 78, name: "Bundesliga", coefficient: -1 },
  { id: 61, name: "Ligue 1", coefficient: -2 },
];

const MIN_MINUTES_FOR_FULL_SCORE = 900;
const OVR_MIN = 50;
const OVR_MAX = 94;

interface ApiGames {
  position: string | null;
  minutes: number | null;
  rating: string | null;
}

interface ApiGoals {
  total: number | null;
  assists: number | null;
}

interface ApiStatistic {
  team: { id: number; name: string };
  league: { id: number };
  games: ApiGames;
  goals: ApiGoals;
}

interface ApiPlayer {
  id: number;
  name: string;
  age: number | null;
  nationality: string | null;
}

interface ApiPlayerEntry {
  player: ApiPlayer;
  statistics: ApiStatistic[];
}

interface ApiPlayersResponse {
  response: ApiPlayerEntry[];
  paging: { current: number; total: number };
  errors?: Record<string, string> | unknown[];
}

interface Overrides {
  [playerId: string]: { ovrOverride?: number; priceOverride?: number };
}

interface PositionOverrides {
  [playerId: string]: string;
}

interface Legend {
  id: string;
  name: string;
  position: ClubPosition;
  ovr: number;
  price: number;
  era: string;
}

interface OutputPlayer {
  id: string;
  name: string;
  age: number;
  nationality: string;
  club: string;
  league: string;
  position: ClubPosition;
  detailedPosition?: string;
  ovr: number;
  price: number;
  avgRating: number;
  minutes: number;
  goals: number;
  assists: number;
}

function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf-8")) as T;
}

function cachePath(leagueId: number, season: number, page: number): string {
  return join(CACHE_DIR, `league-${leagueId}-${season}-page-${page}.json`);
}

interface RequestLog {
  date: string;
  count: number;
}

const requestLogPath = join(CACHE_DIR, "request-log.json");

function loadRequestLog(): RequestLog {
  const today = new Date().toISOString().slice(0, 10);
  const log = readJson<RequestLog>(requestLogPath, { date: today, count: 0 });
  if (log.date !== today) return { date: today, count: 0 };
  return log;
}

function saveRequestLog(log: RequestLog): void {
  writeFileSync(requestLogPath, JSON.stringify(log, null, 2));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fetches one page, using the on-disk cache when present. Returns null if the daily budget is spent. */
async function fetchPage(
  apiKey: string,
  leagueId: number,
  season: number,
  page: number,
  log: RequestLog,
): Promise<ApiPlayersResponse | null> {
  const cached = cachePath(leagueId, season, page);
  if (existsSync(cached)) {
    return JSON.parse(readFileSync(cached, "utf-8")) as ApiPlayersResponse;
  }

  if (log.count >= DAILY_REQUEST_LIMIT) return null;

  const url = `${API_BASE}/players?league=${leagueId}&season=${season}&page=${page}`;
  const MAX_RATE_LIMIT_RETRIES = 5;
  for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt++) {
    const res = await fetch(url, { headers: { "x-apisports-key": apiKey } });
    log.count++;
    saveRequestLog(log);

    if (res.status === 429) {
      if (attempt === MAX_RATE_LIMIT_RETRIES) {
        throw new Error(`API-Football kept returning 429 (rate limited) for ${url} after ${attempt} retries`);
      }
      // Per-minute rate limit (separate from the daily request cap above), hit despite
      // REQUEST_DELAY_MS between calls -- back off well past a minute and try again, rather
      // than crashing the whole run over a transient limit.
      const retryAfterHeader = res.headers.get("Retry-After");
      const retryAfterMs = retryAfterHeader ? Number(retryAfterHeader) * 1000 : NaN;
      const backoffMs = !Number.isNaN(retryAfterMs) ? retryAfterMs : 20_000 * (attempt + 1);
      console.log(`Rate limited (429) on attempt ${attempt + 1}; waiting ${Math.round(backoffMs / 1000)}s before retrying ${url}`);
      await sleep(backoffMs);
      continue;
    }

    if (!res.ok) {
      await sleep(REQUEST_DELAY_MS);
      throw new Error(`API-Football request failed (${res.status} ${res.statusText}) for ${url}`);
    }
    const body = (await res.json()) as ApiPlayersResponse;

    // API-Football sometimes reports a rate limit inside a 200 response body instead of an
    // HTTP 429 (observed live: `{"errors":{"rateLimit":"Too many requests. Your rate limit is
    // 10 requests per minute."}}`). This is transient, not a real "no data" result, so it must
    // never be cached as one -- doing so once made every later run believe this page was
    // permanently rate-limited. Treat it exactly like a 429: back off and retry.
    const bodyErrors = body.errors;
    const bodyErrorText = Array.isArray(bodyErrors) ? JSON.stringify(bodyErrors) : JSON.stringify(bodyErrors ?? {});
    if (bodyErrorText.toLowerCase().includes("rate limit") || bodyErrorText.toLowerCase().includes("too many requests")) {
      if (attempt === MAX_RATE_LIMIT_RETRIES) {
        throw new Error(`API-Football kept reporting a rate limit in the response body for ${url} after ${attempt} retries`);
      }
      const backoffMs = 20_000 * (attempt + 1);
      console.log(`Rate limited (in body) on attempt ${attempt + 1}; waiting ${Math.round(backoffMs / 1000)}s before retrying ${url}`);
      await sleep(backoffMs);
      continue;
    }

    await sleep(REQUEST_DELAY_MS);
    writeFileSync(cached, JSON.stringify(body));
    return body;
  }
  throw new Error(`Unreachable: retry loop exited without returning for ${url}`);
}

function weightedAvgRating(stats: ApiStatistic[]): { avgRating: number | null; minutes: number } {
  let ratedWeightedSum = 0;
  let ratedMinutes = 0;
  let totalMinutes = 0;
  for (const s of stats) {
    const minutes = s.games.minutes ?? 0;
    totalMinutes += minutes;
    const rating = s.games.rating !== null ? parseFloat(s.games.rating) : null;
    if (rating !== null && !Number.isNaN(rating) && minutes > 0) {
      ratedWeightedSum += rating * minutes;
      ratedMinutes += minutes;
    }
  }
  if (ratedMinutes === 0) return { avgRating: null, minutes: totalMinutes };
  return { avgRating: ratedWeightedSum / ratedMinutes, minutes: totalMinutes };
}

function mapPosition(apiPosition: string | null): ClubPosition | null {
  switch (apiPosition) {
    case "Attacker":
    case "Midfielder":
    case "Defender":
    case "Goalkeeper":
      return apiPosition;
    default:
      return null;
  }
}

function clampRound(value: number): number {
  return Math.min(OVR_MAX, Math.max(OVR_MIN, Math.round(value)));
}

/** The statistics entry this player spent the most minutes in -- used for club/league/position. */
function primaryEntry(stats: ApiStatistic[]): ApiStatistic {
  return stats.reduce((best, s) => ((s.games.minutes ?? 0) > (best.games.minutes ?? 0) ? s : best));
}

function computeOvr(avgRating: number, minutes: number, leagueCoefficient: number, position: ClubPosition, goals: number, assists: number): number {
  let ovr = 70 + (avgRating - 6.4) * 16.7;
  ovr += leagueCoefficient;
  if (minutes < MIN_MINUTES_FOR_FULL_SCORE) {
    ovr = 70 + (ovr - 70) * (minutes / MIN_MINUTES_FOR_FULL_SCORE);
  }
  if (position === "Attacker") {
    const per90 = (minutes > 0 ? ((goals + assists) / minutes) * 90 : 0);
    ovr += Math.min(4, per90 * 3);
  }
  return clampRound(ovr);
}

async function main(): Promise<void> {
  const apiKey = process.env.API_FOOTBALL_KEY;
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY is not set. Copy .env.example's note, set it in your shell or a local-only env file, and re-run.");
    console.error("Nothing was fetched or written -- per this project's data-honesty rule, no fallback/fake data is generated.");
    process.exit(1);
  }

  mkdirSync(CACHE_DIR, { recursive: true });
  mkdirSync(dirname(OUTPUT_PATH), { recursive: true });

  // Discovered at runtime, not assumed ahead of time: this API-Football free plan (a) only
  // grants `/players` access for seasons 2022-2024, not the actual current season, and (b) caps
  // the `page` parameter at 3 regardless of season, so a single season+league call tops out at
  // 60 players. Fetching every allowed season and merging by API player id (the same merge this
  // script already does for a mid-season transfer) is the only way to grow the pool beyond that
  // 60-per-league ceiling on this plan -- a paid plan would lift both restrictions.
  const seasons = process.env.API_FOOTBALL_SEASON
    ? [Number(process.env.API_FOOTBALL_SEASON)]
    : [2022, 2023, 2024];
  const log = loadRequestLog();

  const overrides = readJson<Overrides>(OVERRIDES_PATH, {});
  const positionOverrides = readJson<PositionOverrides>(POSITION_OVERRIDES_PATH, {});
  const legends = readJson<Legend[]>(LEGENDS_PATH, []);

  // Keyed by API player id: merges statistics across every league AND season this run touches,
  // so a mid-season transfer, or the same player appearing in more than one fetched season, is
  // combined into one player, not duplicated.
  const playersById = new Map<number, { player: ApiPlayer; statistics: ApiStatistic[] }>();
  const perLeagueCount = new Map<string, number>();
  let budgetExhausted = false;

  for (const season of seasons) {
    if (budgetExhausted) break;
    for (const league of LEAGUES) {
      if (budgetExhausted) break;
      const leagueKey = `${league.name} (${season})`;
      perLeagueCount.set(leagueKey, 0);

      let page = 1;
      let totalPages = 1;
      while (page <= totalPages) {
        const response = await fetchPage(apiKey, league.id, season, page, log);
        if (response === null) {
          console.log(
            `Daily request budget (${DAILY_REQUEST_LIMIT}) reached while fetching "${leagueKey}" page ${page}. ` +
              `Stopping cleanly -- cached pages are saved, re-run this script (tomorrow, or with a higher API_FOOTBALL_DAILY_LIMIT) to continue.`,
          );
          budgetExhausted = true;
          break;
        }
        totalPages = response.paging.total;

        const apiErrors = response.errors;
        const hasErrors = Array.isArray(apiErrors) ? apiErrors.length > 0 : apiErrors !== undefined && Object.keys(apiErrors).length > 0;
        if (hasErrors) {
          console.error(`API-Football returned an error for "${leagueKey}" page ${page}: ${JSON.stringify(apiErrors)}`);
          console.error(`Skipping the rest of this league/season -- nothing invented in its place.`);
          break;
        }

        for (const entry of response.response) {
          const existing = playersById.get(entry.player.id);
          if (existing) {
            existing.statistics.push(...entry.statistics);
          } else {
            playersById.set(entry.player.id, { player: entry.player, statistics: [...entry.statistics] });
          }
        }
        perLeagueCount.set(leagueKey, (perLeagueCount.get(leagueKey) ?? 0) + response.response.length);
        page++;
      }
    }
  }

  const leagueNameById = new Map(LEAGUES.map((l) => [l.id, l.name]));
  const coefficientByLeagueId = new Map(LEAGUES.map((l) => [l.id, l.coefficient]));

  const outputPlayers: OutputPlayer[] = [];
  for (const { player, statistics } of playersById.values()) {
    if (statistics.length === 0) continue;
    const { avgRating, minutes } = weightedAvgRating(statistics);
    if (avgRating === null || minutes <= 0) continue; // no rating or 0 minutes: skip, never guess

    const primary = primaryEntry(statistics);
    const position = mapPosition(primary.games.position);
    if (position === null || player.age === null) continue;

    const goals = statistics.reduce((sum, s) => sum + (s.goals.total ?? 0), 0);
    const assists = statistics.reduce((sum, s) => sum + (s.goals.assists ?? 0), 0);
    const leagueCoefficient = coefficientByLeagueId.get(primary.league.id) ?? 0;

    const id = `club-${player.id}`;
    const override = overrides[id];
    const ovr = override?.ovrOverride ?? computeOvr(avgRating, minutes, leagueCoefficient, position, goals, assists);
    const price = override?.priceOverride ?? marketValue({ ovr, age: player.age, position });

    outputPlayers.push({
      id,
      name: player.name,
      age: player.age,
      nationality: player.nationality ?? "—",
      club: primary.team.name,
      league: leagueNameById.get(primary.league.id) ?? "—",
      position,
      detailedPosition: positionOverrides[id],
      ovr,
      price,
      avgRating: Math.round(avgRating * 100) / 100,
      minutes,
      goals,
      assists,
    });
  }

  for (const legend of legends) {
    outputPlayers.push({
      id: legend.id,
      name: legend.name,
      age: 0,
      nationality: "—",
      club: "—",
      league: "Legends",
      position: legend.position,
      ovr: legend.ovr,
      price: legend.price,
      avgRating: 0,
      minutes: 0,
      goals: 0,
      assists: 0,
    });
  }

  writeFileSync(OUTPUT_PATH, JSON.stringify(outputPlayers, null, 2));

  console.log(`\nWrote ${outputPlayers.length} players to ${OUTPUT_PATH}`);
  console.log("\nPlayers fetched per league (this run's cache, including already-cached pages):");
  for (const [name, count] of perLeagueCount) console.log(`  ${name}: ${count}`);

  const buckets = { "90+": 0, "85-89": 0, "80-84": 0, "75-79": 0, "<75": 0 };
  for (const p of outputPlayers) {
    if (p.ovr >= 90) buckets["90+"]++;
    else if (p.ovr >= 85) buckets["85-89"]++;
    else if (p.ovr >= 80) buckets["80-84"]++;
    else if (p.ovr >= 75) buckets["75-79"]++;
    else buckets["<75"]++;
  }
  console.log("\nOVR distribution:");
  for (const [range, count] of Object.entries(buckets)) console.log(`  ${range}: ${count}`);

  const top20 = [...outputPlayers].sort((a, b) => b.ovr - a.ovr).slice(0, 20);
  console.log("\nTop 20 by OVR:");
  for (const p of top20) console.log(`  ${p.ovr.toString().padStart(2)}  $${p.price}M  ${p.name} (${p.club})`);

  if (budgetExhausted) {
    console.log(
      `\nNote: this run did not finish all 5 leagues -- the daily request budget ran out first. ` +
        `The numbers above only cover what was fetched so far. Re-run tomorrow to continue.`,
    );
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
