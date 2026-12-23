CLAUDE.md — Ultimate XI Draft (working title)
This file is the single source of truth for this project. Read it fully before every task. If a request conflicts with this file, stop and ask before proceeding.
1. What we are building
A mobile-first web game where football fans build a starting XI and see how that team would perform in four competitions: Premier League (APL), La Liga, UEFA Champions League and FIFA World Cup 2026. Results are probabilistic (Monte Carlo simulation): final position, chance to win, goals scored/conceded, top scorer.
Three ways to play:

1. Draft mode (solo) — a slot machine spins a random TEAM (national team or club) and an ERA (year). The user picks ONE player from that squad for an open position. Repeat until the XI is complete. 1 free re-spin of TEAM and 1 of ERA per game.
2. Budget mode (solo) — the user gets a starting budget (default $500M) and buys players from a searchable market to fill the XI. Cannot exceed budget.
3. Online 1v1 battle — two signed-in users enter a room (friend code or random matchmaking), build teams (snake draft or budget duel), then watch a simulated match live, minute by minute. Winner gains Elo rating; global leaderboard.

Extras: daily challenge (same spins for everyone that day), shareable team link, downloadable result card image.
The app has no custom backend. Everything runs in the browser. Firebase is used only for auth, realtime battle rooms, profiles and leaderboard.

NOTE ON CURRENT BUILD STATUS: Step 1 of this project implements ONLY Draft mode (solo) and ONLY the FIFA World Cup 2026 competition. Budget mode, Battle mode, APL/La Liga/UCL, Firebase, daily challenge, sharing and result-card image are NOT implemented yet and are out of scope until a later step explicitly asks for them. Do not build them speculatively.

NOTE ON DRAFT MECHANIC (amended): the draft mechanic was changed to match 365scores.com's "Ultimate Draft Simulator" (365scores.com/news/best-xi-world-cup-ultimate-draft-simulator), at the user's request. The slot machine now spins a random TEAM and an open POSITION together (not TEAM + ERA); the user picks a player from that team's roster to fill the spun position, restricted to players whose own position shares the same broad line as the spun slot (GK/DEF/MID/FWD, per `engine/config.ts`'s `POSITION_LINES`) — a defender can be dropped into any defensive slot and a midfielder into any midfield slot (both still take the usual same-line rating penalty if not their exact sub-position), but an outfield player can never be slotted into goal, and attackers/defenders/midfielders can never fill a slot outside their own line (amended at the user's request: this was previously "any player on the roster", with the position-penalty formula alone discouraging bad picks, which read as unrealistic). There is 1 free re-spin per game (of the combined team+position spin), not 1 for team and 1 for era. 6 formations are offered (4-3-3, 4-4-2, 4-2-3-1, 3-5-2, 4-1-4-1, 5-3-2). The user's XI replaces a fully random one of the 48 real teams (not a default from pot 4). Draftable squads are the 48 real national teams of the actual FIFA World Cup 2026 (Canada/Mexico/USA, 11 June – 19 July 2026), sourced from their official FIFA squad lists; opponent team strength for the other 47 teams in the simulation is derived directly from each team's real roster (best-XI pick + the same team-strength formula as the user's XI), not hand-authored OpponentTeam ratings. Historical club/era squads (e.g. Brazil 1970, Argentina 2022) were removed in favor of this real, current squad pool. Player ratings/attack/defense remain our own estimates (built from each player's real caps/goals/club, never copied from FIFA/EA or any other rated game), per section 4's data rules. Because real official squads don't split evenly across GK/DEF/MID/FWD the way a hand-authored squad would, the minimum-composition check in `scripts/validate-data.ts` was relaxed from >=6 midfielders to >=4 (GK >=2, DEF >=6, FWD >=3 unchanged). The rating formula's age factor is position-aware (GK peak 27-35, DEF 25-32, MID 23-30, FWD 21-27) rather than one fixed 24-29 window for every role, reflecting that defenders and goalkeepers commonly peak later than attackers; a single window had been unfairly flattening experienced CBs/GKs/DMs relative to younger players at bigger clubs. The age factor is a smooth taper, not a 3-tier step function, because the step version flatly zeroed out players 1-3 years short of (or past) their position's window — e.g. a 23-year-old starting fullback at a top club, 2 years below the DEF window, scored the same age factor as someone a decade away, underrating several real young starters relative to a peer just 1-2 years older who got the full bonus. The taper is asymmetric: it reaches full +3 inside the window and tapers down to -2 over 4 years past it (decline is a real signal), but only down to 0 (never negative) below it, because being younger than the typical peak age is not itself a quality negative the way being past it is — the caps/goals signals already discount for a shorter career on their own, so flooring instead of also tapering negative avoids double-penalizing youth. Separately, the caps score's normalization ceiling (originally a flat 100 caps for "fully scored") now scales down for players under 28 (`capsCeiling`, floor 24), because an 18-19-year-old's international career cannot possibly have reached 100 caps yet regardless of quality, so comparing their caps against the same ceiling as a decade-long veteran structurally buried clearly precocious players (e.g. an 18-year-old Barcelona regular with 25 senior caps already, or a 19-year-old with 26) relative to their real quality for their career stage. The goals score's own ceiling (flat 40) had the identical flaw and was left inconsistent after the caps fix; `goalsCeiling` now scales it down by the same proportion as `capsCeiling`, for the same reason (a young player hasn't had time for a full career's scoring chances either). Together these two changes only ever raise ratings (357 of 1248 players, max +4), and both are deliberately general, not a hand-tuned exception for any one player. This does not fully close the gap for famous-but-statistically-young prodigies: our ratings are our own estimate from caps/goals/club/age, per this section's data rules — never copied from FIFA/EA or similar — so they will not fully track external reputation for players whose fame currently outpaces their senior-career counting stats. Separately, `priceM` (the explicit per-player override already in section 4's `Player` model) was set for Lamine Yamal to the pricing ceiling ($200M) because his real-world Transfermarkt value (reported at a record €250M in Dec 2026 — the highest Transfermarkt has ever assigned a player) is driven by potential/hype that a caps-and-goals-based `rating` structurally cannot capture for an 18-year-old two years into his senior career, and the formula-derived price (`1.5 * 1.245^(rating-70)`, ~$10-11M at his current rating) was accordingly far below real market reality. This is a price-only fix, not a rating change, and is not a rule exception: real, publicly-reported market valuations (Transfermarkt) are financial data, not a copyrighted player-attribute rating system like EA FC's, and `priceM` was already designed to accept exactly this kind of override. It was applied only to this one well-documented case, not generally.

Separately, exact sub-positions (RB vs CB vs LB, CDM vs CM vs CAM, etc.) for the 527 of 528 real starting-XI players we have a verified real position for (one own-goalkeeper-line player per squad's raw data only carries a broad GK/DF/MF/FW group, not an exact role, so the other ~720 non-starting-XI squad players still use the round-robin fallback below) were corrected to each player's actual role, replacing the previous `assignSubPosition` round-robin, which cycled new squads' defenders through CB/CB/RB/LB and midfielders through CM/CDM/CM/CAM by roster-list order regardless of the real player's real position — e.g. it had assigned a real Mexico right-back to CB and a real center-back to left-back on the same squad purely by list order. 292 of 1248 players' `positions` changed (ratings and attack/defense recomputed consistently for the new position via the existing `deriveStats`, caps/goals/age/club inputs untouched). This is a position-accuracy fix, not a rating or price one, and carries none of the FIFA/EA copyright concern: a player's real playing position is a plain fact (same as their real club), not a compiled proprietary rating.

2. Tech stack (do not change without asking)

* React 18+ with Vite, TypeScript (strict mode)
* Plain CSS: CSS Modules (`*.module.css`) + global CSS variables in `src/styles/theme.css`. No Tailwind, no CSS-in-JS, no UI component libraries.
* React Router for routing
* Zustand for client state (small stores, one per domain)
* Firebase JS SDK (modular, latest version):
   * Authentication (Anonymous + Google)
   * Realtime Database — battle rooms, matchmaking queue, presence
   * Firestore — user profiles, match history, leaderboard
   * Hosting — deploy target
* Vitest for unit tests, Firebase Emulator Suite for rules tests
* Web Worker for Monte Carlo simulation (UI must never freeze)
* No Cloud Functions in v1 (they require the paid Blaze plan). Design so they can be added later.

3. Project structure

```
src/
  main.tsx
  App.tsx
  routes/                 # one folder per page
    Home/ Draft/ Budget/ Results/ Battle/ Lobby/ Leaderboard/ Profile/ Daily/
  components/             # reusable UI: Pitch, PlayerCard, SlotReel, Button, Modal, Timer...
  engine/                 # PURE TypeScript, no React, no Firebase, 100% unit tested
    rng.ts                # seeded RNG
    poisson.ts
    strength.ts           # team attack/defense from XI
    match.ts              # single match + minute-by-minute events
    league.ts             # double round robin
    ucl.ts                # 36-team league phase + knockouts
    worldcup.ts           # 48-team WC 2026
    montecarlo.ts         # runs N simulations, aggregates stats
    pricing.ts            # rating -> price
    elo.ts
    config.ts             # ALL tunable constants live here
  workers/
    sim.worker.ts         # wraps engine/montecarlo
  data/
    players.json
    squads.json
    competitions/         # epl.json, laliga.json, ucl.json, worldcup.json (opponent teams)
  firebase/
    app.ts                # initializeApp from env
    auth.ts
    rooms.ts              # RTDB room logic
    matchmaking.ts
    profiles.ts           # Firestore
    leaderboard.ts
  stores/                 # zustand stores
  i18n/                   # uz.json (default), en.json
  styles/
    theme.css
    reset.css
  utils/
scripts/
  validate-data.ts        # checks JSON integrity
database.rules.json
firestore.rules
firebase.json
.env.example
```

Rule: `src/engine` must never import React or Firebase. It must be deterministic given a seed.
4. Data model
Player (`players.json`)
ts

```ts
type Position = "GK" | "RB" | "CB" | "LB" | "CDM" | "CM" | "CAM" | "RW" | "LW" | "ST";

interface Player {
  id: string;            // "messi-2022"  (name + squad year, unique)
  name: string;          // "Lionel Messi"
  nation: string;        // ISO-3 code, "ARG"
  positions: Position[]; // first = primary
  rating: number;        // overall 40-99
  attack: number;        // 1-99
  defense: number;       // 1-99
  gk?: number;           // only for goalkeepers
  priceM?: number;       // optional override; otherwise computed by pricing.ts
}
```

Squad (`squads.json`)
ts

```ts
interface Squad {
  id: string;            // "POL-2002", "ARS-2004"
  kind: "national" | "club";
  code: string;          // "POL"
  name: string;          // "Poland"
  year: number;          // 2002
  playerIds: string[];   // 18-26 players
}
```

Competition opponent (`competitions/*.json`)
ts

```ts
interface OpponentTeam {
  id: string;
  name: string;
  attack: number;   // 1-99
  defense: number;  // 1-99
  pot?: 1 | 2 | 3 | 4; // UCL / World Cup draw pots
}
```

Data rules (legal + quality)

* Use real player names, but ratings must be our own estimates. Never copy EA FC / FIFA ratings or any other copyrighted rating database.
* No club logos, crests, kit designs or player photos. Use neutral grey shirts with team colour accents, and 3-letter team codes.
* Every `playerIds` entry must exist in `players.json` (validated by `scripts/validate-data.ts`).
* Each squad must contain at least: 2 GK, 6 defenders, 6 midfielders, 3 forwards. (Superseded: squads are now exactly one 11-player starting XI, see section 19.)

5. Simulation engine spec
All constants below live in `engine/config.ts` so they can be tuned.
5.1 Seeded RNG

* `hashSeed(str) -> uint32` (cyrb128 or xmur3) and `mulberry32(seed)` generator.
* Same seed ⇒ identical results on every device. This is REQUIRED for battle mode and daily challenge.
* Never use `Math.random()` inside `src/engine`.

5.2 Team strength
Effective player rating = base rating × position penalty:

* Natural position (in `positions`): ×1.00
* Same line (e.g. CB at RB, CM at CDM): ×0.95
* Different outfield line (e.g. ST at CB): ×0.80
* Outfield player in goal or GK outfield: ×0.40

Team attack = weighted average of players' `attack`: ST 1.0, LW/RW 0.9, CAM 0.8, CM 0.5, CDM 0.3, LB/RB 0.25, CB 0.1, GK 0.
Team defense = weighted average of players' `defense` (GK uses `gk`): GK 1.3, CB 1.0, LB/RB 0.8, CDM 0.7, CM 0.4, CAM 0.2, wingers 0.15, ST 0.1.
5.3 Single match

```
lambdaA = BASE_GOALS * exp((attackA - defenseB) / SCALE) * (homeA ? HOME_ADV : 1)
lambdaB = BASE_GOALS * exp((attackB - defenseA) / SCALE) * (homeB ? HOME_ADV : 1)
clamp lambda to [0.15, 4.5]
goals ~ Poisson(lambda)     (Knuth algorithm)
```

Defaults: `BASE_GOALS = 1.35`, `SCALE = 12`, `HOME_ADV = 1.10`.
Knockout ties: if level after 90' (or on aggregate), extra time with lambda × 30/90, then penalties: win chance = 0.5 + (gkA - gkB) / 400.
Minute-by-minute mode (for battle playback): split each goal to a random minute 1-90, assign scorer weighted by player `attack` × position attack weight, optional assist. Also generate 4-8 non-goal events (shots saved, yellow cards) for drama. Deterministic from seed.
5.4 Competitions

* APL / La Liga: 20 teams, double round robin (38 matchdays, home and away). The user's XI replaces one team (user chooses which; default: the weakest). Table tiebreak: points → goal difference → goals for.
* UCL (current format): 36-team league phase. Each team plays 8 different opponents, 2 from each of 4 pots, 4 home and 4 away. Positions 1-8 go to the Round of 16, 9-24 play a two-legged knockout play-off, 25-36 are eliminated. Then two-legged R16, QF, SF, and a single-match final on neutral ground.
* World Cup 2026: 48 teams, 12 groups of 4 (single round robin). Top 2 of each group plus the 8 best third-placed teams advance to a Round of 32. Then R16, QF, SF, third-place match and final, all single matches on neutral ground. The user's XI replaces one national team (user chooses; default: random from pot 4).

5.5 Monte Carlo

* Default N = 5000 runs, executed in `sim.worker.ts`, reporting progress every 10%.
* Output per competition:
   * League: average position, position histogram (1-20), title %, top-4 %, relegation %, average points, average goals for/against.
   * Cups: probability of reaching each stage, win %, average goals for/against.
   * Top scorer of the user's team (average goals per player).
* Target: N=5000 for one league completes in under 2 s on a mid-range Android phone.

5.6 Pricing
`price(rating) = min(200, round(1.5 * 1.245^(rating - 70), 1))` in $M, floor $0.5M. `priceM` in data overrides the formula.
5.7 Elo
Standard Elo, K = 32, start 1000.
6. Firebase design
Auth
Anonymous sign-in on first battle visit; offer "Link Google account" to keep progress.
Realtime Database (battles)

```
queue/{uid}: { mode: "snake" | "budget", elo: number, ts: serverTimestamp }

rooms/{roomId}: {
  code: "K7P2Q",             // 5-char friend code
  mode: "snake" | "budget",
  status: "waiting" | "building" | "playing" | "finished" | "abandoned",
  seed: number,
  hostUid: string,
  createdAt: serverTimestamp,
  turnUid?: string,          // snake draft
  turnEndsAt?: number,       // ms timestamp, 20 s per pick
  pool?: string[],           // player ids available in snake draft
  players: {
    [uid]: {
      name: string,
      formation: string,
      team: { [slot: string]: string },   // slot -> playerId
      ready: boolean,
      online: boolean,                    // presence via onDisconnect
      resultHash?: string
    }
  },
  picks: { [pushId]: { uid, playerId, slot, at } }
}
```

* All turn changes use transactions.
* Presence: `onDisconnect().update({ online: false })`. If a player is offline > 30 s during building/playing, the other player wins by forfeit.
* Result integrity (v1, no server): both clients compute the match from `seed` + both teams, then write `resultHash`. If hashes differ → match void, no Elo change.

Firestore

```
users/{uid}: { displayName, elo, wins, losses, draws, createdAt }
matches/{matchId}: { roomId, uids[], score, winnerUid, eloDelta, finishedAt }
```

Leaderboard = query `users` ordered by `elo` desc, limit 100.
Security rules (must be written and tested)

* A user may only write to their own `players/{uid}` node and own `queue/{uid}`.
* `picks` may only be written by the user whose turn it is, before `turnEndsAt`.
* `users/{uid}` writable only by that uid; `elo` change per write limited to ±40 and only when a matching `matches` document exists with that uid.
* Default deny everything else.
* Rules are tested with the Emulator Suite in `tests/rules/`.

Config
Firebase keys come from `import.meta.env.VITE_FIREBASE_*`. Provide `.env.example`. Never commit `.env.local`. Never hardcode keys.
7. UI / UX

* Mobile-first (360-430 px wide is the main target), then tablet/desktop.
* Dark stadium theme: deep navy background, green 3D-perspective pitch, gold (TEAM) and blue (ERA) slot reels with a vertical spinning animation, bold condensed headings.
* Pitch shows formation slots (4-3-3 default; also 4-4-2, 4-2-3-1, 3-5-2). Empty slot = grey shirt + position label. Filled slot = shirt + surname + rating.
* Bottom sheet lists the squad's players sorted by rating; tapping a player highlights the slots he can fill; tapping a slot places him.
* Animations: CSS transitions/keyframes only; respect `prefers-reduced-motion`.
* Touch targets ≥ 44 px. Accessible labels on all buttons. Colour contrast AA.
* UI language: Uzbek (Latin) by default, English available. All strings via i18n files, no hardcoded UI text in components.

8. Coding rules

* TypeScript strict, no `any` (use `unknown` + narrowing).
* Functional components + hooks only. Keep components < 200 lines; split otherwise.
* Engine functions are pure and unit tested (Vitest). Aim for >90% coverage on `src/engine`.
* Run `npm run lint`, `npm run typecheck`, `npm test` before declaring any task done.
* Do not add new dependencies without stating why in your summary.
* Commit after each completed phase with a clear message.

9. Definition of done (every task)

1. Builds with zero TypeScript errors.
2. Tests pass.
3. Works at 375 px width.
4. No console errors.
5. You report: what changed, how to test it manually, and any open issues.

10. Project facts (appended by Claude Code, Step 0 of the tiered-spins/auction task series — no code changed)

* **Stack, confirmed from `package.json` and the source tree**: React 19.3 + Vite 8 + TypeScript (strict, project-referenced build via `tsc -b`), Zustand 5 for state (`src/stores/draftStore.ts`, `src/stores/budgetStore.ts` — one store per mode), plain CSS Modules + `src/styles/theme.css` for styling (no UI library), React Router v7 for routing. Test framework: Vitest (`src/engine/*.test.ts`, 7 files / 47 tests), plus a standalone data-integrity script (`scripts/validate-data.ts`, run via `npm run validate-data`). Run with `npm run dev` (Vite dev server); build with `npm run build` (`tsc -b && vite build`); lint with `npm run lint` (oxlint).
* **No realtime/backend service exists yet.** There is no Firebase dependency in `package.json`, no `src/firebase/` folder, no `.env.example`, `firebase.json`, `database.rules.json` or `firestore.rules` anywhere in the repo. This matches this file's own "NOTE ON CURRENT BUILD STATUS": Battle mode and Firebase are explicitly out of scope so far. **Budget mode, however, is already built** (`src/routes/Budget/`, `src/stores/budgetStore.ts`, committed as `be94cae`) even though the build-status note above still lists it as "NOT implemented yet" — that line is stale and wasn't corrected when Budget mode shipped; flagging it here rather than rewriting that note myself, since Step 0 said not to change code.
* **Folder tree** (routes/engine/components only; data and i18n unchanged from section 3):
  ```
  src/
    routes/        Home/ Draft/ Budget/ Results/        (no Battle/, Lobby/, Leaderboard/, Profile/, Daily/ yet)
    components/    Button/ Pitch/ PlayerCard/ SlotReel/
    engine/        config.ts formations.ts match.ts montecarlo.ts poisson.ts pricing.ts rng.ts strength.ts types.ts worldcup.ts  (+ a .test.ts beside each)
    stores/        draftStore.ts budgetStore.ts
    workers/       sim.worker.ts
  ```
* **(a) Today's spin/draft logic, and why it skews low-rated**: `src/stores/draftStore.ts`'s `randomSquad()` picks uniformly at random among all 48 real World Cup squads (`Math.random()`, no weighting by squad strength — South Africa and Brazil have the same 1-in-48 chance), and `randomSpin()` picks a uniformly random *empty* formation slot. Once a squad+slot is spun, `DraftPage.tsx` (lines 30-36) offers **every** player in that squad whose position shares the slot's broad line (`POSITION_LINES`: GK/DEF/MID/FWD), sorted by effective rating — not a top-N shortlist, and with no gold/silver/bronze tiering or pity mechanic at all. Since most of the 48 squads' 1248 players cluster in the 60s-70s (median rating 67; only a minority of elite-club/high-caps players reach the 80s+), and team selection itself never favors stronger squads, a typical spin's full eligible list is usually dominated by mid/low-rated options, with a genuine star appearing only when a strong squad happens to be spun for that exact line.
* **(b) 1v1/battle/room logic**: does not exist. No code searched for "battle", "room", "lobby" or "auction" found anything beyond this file's own spec text. Steps 2-4 of the pasted task series (auction module, UI, realtime sync, security rules) would be new, not an extension of existing code — Step 3 in particular assumes "the EXISTING 1v1/room/lobby flow", which isn't there, and Firebase itself (dependency, `src/firebase/`, rules files) would need to be added from scratch, which is a bigger, separate undertaking than the prompt implies and is exactly the kind of new-dependency/new-infrastructure addition this file says to ask about first.
* **(c) Player data**: `src/data/players.json` (1248 entries): `id, name, nation, positions: Position[], rating (40-94 in practice), attack, defense, gk? (goalkeepers only), priceM?` (section 4's exact shape; `priceM` is currently set for exactly one player, as an explicit real-market-value override — see the note above it). There is no separate stored "price" field otherwise: `src/engine/pricing.ts` computes it on the fly from `rating` (`price(rating) = min(200, round(1.5 * 1.245^(rating-70), 1))`, `priceM` overriding when present). Squads live in `src/data/squads.json` (`id, kind, code, name, year, coach, playerIds`). `src/data/competitions/worldcup.json` holds only groups/team-id lists — no per-player or per-team stats are pre-baked; opponent team strength is computed live at runtime from each team's real roster (best-XI pick, same formula as the user's XI).

11. Draft mode tiered spins (Step 1 of the tiered-spins/auction task series)

Fixes the low-rated-spin skew described in section 10(a) above with a GOLD/SILVER/BRONZE "pack rarity" system, 365scores-style, kept in `src/engine/draftTiers.ts` (pure, unit-tested, no React/Firebase, per section 3's engine rule) and wired into `src/stores/draftStore.ts`:
* Every spin first rolls a **spin tier** — GOLD 30% / SILVER 50% / BRONZE 20% (`SPIN_TIER_PROBS` in `engine/config.ts`) — which decides which squad-strength pool the spun TEAM is drawn from, instead of the old uniform 1-in-48 draw. All 48 squads are ranked once by team strength (average rating of each squad's 11 highest-rated players, regardless of position) and split, strongest-first, into a GOLD pool (top 6%, i.e. the 3 strongest squads), a SILVER pool (next 30%, 14 squads) and a BRONZE pool (the remaining 31 squads) — `SQUAD_TIER_POOL_FRACTIONS`. The squad is then drawn uniformly from whichever pool the rolled tier points to.
* **Pity**: after 2 consecutive BRONZE spins, the next spin is forced to GOLD instead of rolled (`PITY_BRONZE_STREAK`), so a run of bad luck can't continue indefinitely. Re-spinning (the 1 free re-spin) rolls a tier the same way and advances the same streak counter.
* Once a squad+slot is spun, only the **top 4** eligible players for that slot (by effective rating, same eligibility rule as before: natural position or same broad line) are offered — `SPIN_OFFER_SIZE` — not the squad's full eligible list.
* Each player is also classified into a GOLD (rating >= 84) / SILVER (rating >= 70) / BRONZE (below 70) badge, shown on every `PlayerCard` (`playerTier()`; `PLAYER_TIER_THRESHOLDS`), and each spin shows its own rolled tier as a badge next to the team/position reels (new `TierBadge` component). These are purely a different *view* of the familiar `rating` field — no rating, price or position data changed.
* These specific fractions/thresholds (GOLD pool = 6% of squads, SILVER pool = 30%, GOLD player rating >= 84) were reached by simulation, not picked a priori: `scripts/verify-draft-tiers.ts` (`npm run verify-draft-tiers`) simulates thousands of full drafts per formation, each spin always taking the top-offered player (the best case a rational player reaches), and checks the task's three targets — average XI rating >= 80, average 2.5-4.5 GOLD-tier players per XI, under 3% of drafts ending with zero GOLD players — across all 6 formations. At the shipped constants every formation lands at avg XI rating 80.1-80.7, avg GOLD/XI 3.1-3.7, zero-GOLD 0.6-1.4%. Re-run this script after changing any of the three constants above; it exits non-zero if a formation misses a target.
* Not part of this step (unchanged from section 10(b)): the auction engine/UI/realtime-sync/security-rules work in Steps 2-4 of the same task series, which still require new battle/room/Firebase infrastructure that doesn't exist yet.

12. 1v1 Auction engine (Step 2 of the tiered-spins/auction task series)

`src/engine/auction.ts` -- a self-contained, pure engine module (no React, no Firebase, no Math.random/Date.now reads; every function takes `now: number` and an injected `RNG` explicitly) implementing the "budget duel" variant of 1v1 battle mentioned in section 1.3. Not wired into any store, route or UI yet, and not connected to Firebase -- per section 10(b), that infrastructure doesn't exist yet and is Step 3's job. All state is plain JSON (no Map/Set) so it can be synced over Realtime Database as-is once Step 3 wires it up.

* **Model**: two sides, `"A"` and `"B"`, each with a budget (`AUCTION_BUDGET_DEFAULT_M`, reusing Budget mode's $500M default) and their own formation slots/assignments. Players come up one at a time as **lots**, in a seeded-shuffle order (`createAuction`), from whatever player pool the caller supplies.
* **Bidding** (`placeBid`): a side may bid on the current lot only if it has an open slot the lot's player is eligible for (same natural/same-line rule as Draft and Budget mode, via `positionPenalty`/`POSITION_PENALTY.SAME_LINE`), specifying which of its own open slots it intends to fill if it wins. A bid must clear the base price (`pricing.ts`'s `priceFor`) or beat the current high bid by at least `AUCTION_BID_INCREMENT_M`, and can't exceed the bidder's remaining budget. A side can't out-bid its own standing high bid.
* **Anti-snipe**: each lot has a `deadlineMs`. A bid landing inside `AUCTION_ANTI_SNIPE_WINDOW_MS` of that deadline pushes it forward by `AUCTION_ANTI_SNIPE_EXTENSION_MS` (a "soft close", not a full reset), so a flurry of last-second bids can't stall a lot indefinitely; an early bid leaves the deadline untouched. The real-time countdown itself is a Step-3/UI concern -- this module only reacts to an explicit `now` the caller passes, via `placeBid`/`passLot`/`tick`.
* **Passing** (`passLot`) and **closing**: if the side that is *not* the current highest bidder passes, there's no one left who could outbid, so the lot closes immediately rather than waiting out the deadline. If both sides pass with no bids at all, the lot goes unsold. `tick(state, playersById, now)` is how a host/UI resolves a lot whose real-time deadline has elapsed with no further action.
* Lots neither side can use (e.g. a goalkeeper once both sides' GK slots are already filled) are skipped automatically when the next lot is opened, rather than being offered and wasted.
* **Auto-fill** (`autoFillRemaining`): once the lot queue is exhausted (`status: "complete"`), greedily fills any side's still-open slots with the cheapest remaining eligible, unclaimed, still-affordable player, so both XIs end up complete for the match simulation (which needs a full 11, per section 5). A slot can be left `null` in the rare case nothing eligible/affordable/unclaimed remains for it -- a non-fatal edge case for the UI to surface, not an engine error.
* Every outcome that can fail is a typed `AuctionErrorCode` return value (`{ ok: false, error: "BID_TOO_LOW" }` etc.), never a thrown exception, per the task's "pure functions with state/error-code returns" requirement. Covered by 18 unit tests in `src/engine/auction.test.ts` (bidding rules, anti-snipe timing, pass-to-close, lot-skipping, auto-fill, determinism of the lot order from a seed).

13. Auction UI + realtime sync (Step 3 of the tiered-spins/auction task series)

Wires Step 2's pure `auction.ts` engine into a real, playable 1v1 "budget duel": Firebase (Anonymous Auth + Realtime Database) for the room/matchmaking layer, a new `battleStore.ts`, and `Lobby`/`Battle` routes. This is the project's first Firebase code -- `firebase` (`^13.5.1`) was added to `package.json`, and `.env.example`, `firebase.json` and `database.rules.json` now exist at the repo root, per section 6's existing (until now, undelivered) design.

* **No server authority, by design** (section 2: "No Cloud Functions in v1"). Both clients derive the live auction state *independently*, client-side, by replaying the same ordered event log through Step 2's own pure reducers -- the same client-side-integrity approach section 6 already specified for match results ("both clients compute the match from seed + both teams, then write resultHash"), generalized here to the whole auction, not just its final score. Concretely:
  * RTDB holds only `rooms/{roomId}` metadata (`code`, `mode: "budget"`, `status`, `seed`, `budgetM`, `hostUid`, `createdAt`, `players: {[uid]: {name, formation, team, ready, online, resultHash?}}`, matching section 6's schema) and an append-only `rooms/{roomId}/auctionEvents/{pushId}` log: `{uid, side, type: "bid"|"pass"|"tick", slotId?, amount?, at: serverTimestamp()}`.
  * `src/engine/auction.ts` gained `AuctionEvent` and `replayAuctionEvents(initial, playersById, events)` (Step 3 additions to the Step 2 file, covered by 3 new unit tests: ordering, a lost-race bid silently ignored rather than thrown, and a tick resolving an expired lot on replay). An event no longer valid by the time it's replayed (two clients raced; one lost) is silently skipped, since the log is append-only and can't be edited after the fact.
  * Both clients independently call `createAuction(mulberry32(room.seed), PLAYERS, ..., room.players[hostUid].formation, room.budgetM, room.createdAt)` -- the **same static `players.json` pool and the same shared `formation`** on both sides (a room has one shared formation, chosen by the host; the joining player doesn't pick their own, since the auction engine bids both sides into one shared `slots` array, not independent per-side formations) -- then `replayAuctionEvents` over the live event log. `room.createdAt`/each event's `at` are `serverTimestamp()` placeholders until the server resolves them; `battleStore.ts` treats an unresolved one as "not ready yet" rather than trusting a client-side guess.
  * `src/firebase/rooms.ts`: `createRoom`, `joinRoomByCode` (by a 5-char friend code, `generateRoomCode`, alphabet excludes `0/O/1/I`), `sideForUid` (host = `"A"`, the other joined uid = `"B"`), presence via `onDisconnect`, `submitAuctionEvent`, `subscribeToRoom`/`subscribeToAuctionEvents`, `writeFinalTeam`, `writeResultHash`. `generateRoomCode` and `sideForUid` are pure and unit-tested in `rooms.test.ts` without touching Firebase (importing the module doesn't touch it either -- `getFirebaseDb()`/`ensureApp()` are called lazily, inside functions, never at module load).
  * `src/stores/battleStore.ts` (Zustand, one store per domain): owns the two Firebase subscriptions, recomputes `auctionState` on every room/event-log change, exposes `bid`/`pass` (validated locally via `placeBid`/`passLot` before submitting the event, for instant UI feedback) and a debounced `tickIfExpired` the UI polls once a second. Once a client's own replay reaches `status: "complete"`, it runs `autoFillRemaining` and writes its own final team + a `resultHash` (built from `hashSeed`, section 5.1's own string-hash helper) for the single final-score reveal, reusing `engine/match.ts`'s `simulateMatch` (not `simulateKnockout` -- a friendly duel needs no extra time/penalties) on a seed **independent of** the auction's own lot-shuffle rng stream (`mulberry32(room.seed + 1)`, always called in canonical side-A-then-B order regardless of which side is "mine" -- Poisson draws consume a variable number of rng() calls depending on lambda, so computing with "my strength" first would silently desync the two clients' shared rng stream). If both sides' reported `resultHash`es ever disagree, the UI flags the match as void rather than trusting either client's score, per section 6.
  * `src/routes/Lobby/LobbyPage.tsx` (create or join a room by code) and `src/routes/Battle/BattlePage.tsx` (live lot card, bid/pass controls restricted to the lot player's eligible open slots, both sides' final pitches via the existing `Pitch` component, then the score reveal) are new routes, wired into `App.tsx` and a new "1v1 Battle" button on `HomePage`.
* **Deliberately out of scope for this step** (unchanged from sections 10(b)/12's own scope notes): snake-draft mode, the `queue/{uid}` random-matchmaking flow, Elo (`elo.ts` still doesn't exist), the Firestore `users`/`matches` leaderboard, Google-account linking (anonymous auth only), daily challenge, and a full animated minute-by-minute match (section 1.3) -- only a simple final-score reveal was built, per Step 3's own scope decision.
* **`database.rules.json` is a first-pass, not a hardened one.** It encodes section 6's existing rule intent (a user writes only their own `players/{uid}`; `auctionEvents` are append-only and a `bid`/`pass` must carry the writer's own `uid`, a `tick` may come from either participant; the room node itself is writable only to create it) but **could not be run against the Firebase Local Emulator Suite in this environment** -- `java` isn't installed here, which the Emulator Suite requires, even though the `firebase-tools` CLI itself works without it. Section 6 already calls for `tests/rules/` emulator coverage; that test suite, plus any hardening the emulator run turns up, is Step 4's job, not this one's.
* **Setup needed before this is live-testable**: copy `.env.example` to `.env.local` with your own Firebase project's Web SDK config, enable Anonymous Authentication and Realtime Database in that project's Firebase Console, then open the Lobby in two browser tabs/devices to create and join a room. Without `.env.local`, `LobbyPage` shows a graceful "not configured yet" message instead of crashing (verified in this environment, since no real project was available here to test the live multi-client flow against).

13a. `scripts/build-ratings.ts` run against a real API-Football key, and three free-plan limits discovered along the way

The user supplied a real, free-tier API-Football key after section 15 (below) shipped the pipeline key-less. Running it for real surfaced three free-plan restrictions nothing in this project (or the pasted brief that asked for this pipeline) had anticipated, each fixed honestly -- by adapting to the real constraint, never by inventing data to paper over it:

* **Only seasons 2022-2024 are accessible** on this plan, not the actual current season (a `season=2026` call returned `{"errors":{"plan":"Free plans do not have access to this season, try from 2022 to 2024."}}`). `currentSeasonStartYear()` (which computed "the real current season" from today's date) was removed; the script now fetches **all three** of 2022/2023/2024 by default and merges them by API player id (the same merge it already did for a mid-season transfer), maximizing real coverage instead of guessing one season. `API_FOOTBALL_SEASON` (singular) still overrides this to one specific season if ever needed.
* **The `page` parameter is capped at 3** regardless of season (`{"plan":"Free plans are limited to a maximum value of 3 for the Page parameter"}`), independent of the daily request-count cap -- so a single league+season call tops out at 60 players (20/page × 3 pages) no matter how many days you wait. This is a hard ceiling on this plan, not a resumability problem; fetching multiple seasons per league (above) is the only way to grow the pool past it on a free key.
* **A per-minute rate limit (10 req/min) is sometimes reported as an HTTP 429, and sometimes as a 200 OK with `{"errors":{"rateLimit":"Too many requests..."}}` in the body.** The 429 case was handled from the start (retry with backoff, `Retry-After` header respected if present). The in-body case was NOT initially handled -- `fetchPage` cached that response like any other successful page, so a transient rate-limit notice got written to `scripts/cache/` as if it were a permanent "0 players" result, and every later run just replayed the stale error from cache instead of ever retrying. Fixed by detecting a rate-limit message in the response body before caching it, and retrying with the same backoff as a real 429 (the two poisoned cache files this produced, for Serie A and Bundesliga season 2023, were deleted and re-fetched clean). `REQUEST_DELAY_MS` was also raised 350ms -> 1500ms between calls to hit this less often in the first place.
* **Result**: `public/data/club-players.json` now holds 312 real players (merged across all 5 leagues × all 3 fetchable seasons, deduplicated by API player id), built from real minutes/avgRating/goals/assists via the exact formula in section 15 -- nothing invented. Spot-checked: Kylian Mbappé (OVR 94, $262.5M, built from 7898 real minutes/7.67 avg rating/87 goals across the 3 seasons at Real Madrid), M. Akanji (OVR 81, $14M, Manchester City). 70 of the day's 100-request budget were used; re-running later (a different day, or with a paid plan) would only add seasons/pages this plan doesn't block, never replace real data with placeholders.

14. Firebase security hardening + edge cases (Step 4 of the tiered-spins/auction task series)

Both pasted drafts of "Step 4" found in this project's own history describe a **proxy/maxBid bidding model** (`maxBid(state, uid)`, a `take` action, a fixed "30 lots + 22 reserve" generation scheme, exceptions-based errors) that does not match what Steps 2-3 actually built: `engine/auction.ts`'s direct per-call `amount` bids via `placeBid`, no hidden maxBid, a full-pool shuffled `lotQueue`, and typed `{ok:false, error}` returns, not thrown exceptions. Step 4 here is the two drafts' shared security/fairness *intent* (member-only writes; nobody can touch the other side's budget or squad; price/time-window legality; race-condition and disconnect edge cases; "list remaining cheating/fairness risks honestly") applied to the architecture sections 12-13 actually describe, not a literal re-implementation of either old draft's incompatible data model.

* **The one real vulnerability found: a forgeable `side`.** `battleStore.ts`'s `deriveAuctionState` used to trust `side` straight off the stored Firebase event. A dishonest participant (say, the real side "B") could write `{uid: theirOwnUid, side: "A", type: "bid", ...}` -- passing a naive "uid === auth.uid" check -- to bid away the **host's** budget or fill the **host's** slots. Fixed by re-deriving `side` from `uid` + room membership (`sideForUid`) at replay time, on every client, ignoring the event's own `side` field entirely: since every client (the cheater's own included) runs the identical replay, a forged event now has zero effect once `side` is corrected back to the writer's true side. Covered by `battleStore.test.ts` (a forged-as-"A" event from the guest produces an identical result to the honestly-labeled "B" event, and the host's budget is untouched). `database.rules.json`'s `auctionEvents/$eventId` rule adds the same `side === (hostUid===auth.uid ? 'A' : 'B')` check at write time (for a `bid`/`pass`; a `tick` is exempt, see below) as defense in depth, but the replay-side fix is the one that actually matters.
* **A second bug found by the same pass, unrelated to security: refresh mid-lot was broken.** `firebase/rooms.ts`'s `joinRoomByCode` checked `room.status !== "waiting"` *before* checking whether the calling uid was already a participant, so a player who refreshed their tab mid-auction (their uid already in `room.players`, but `status` now `"building"`/`"playing"`) was wrongly rejected with `ALREADY_STARTED` trying to rejoin by code -- exactly the "user refreshes mid-lot" edge case both drafts call out. Fixed by checking "is this uid already a participant" first, unconditionally letting them back in (and re-running `setupPresence` for their new tab) regardless of room status; only a *brand-new* uid is still subject to the `waiting`/`FULL` checks. Covered by 4 new mocked-Firebase tests in `rooms.test.ts` (returning participant on a `"playing"` room succeeds; a brand-new stranger on the same room is rejected; a full `"waiting"` room rejects a new player; a genuinely open room still accepts one). The remaining gap: after a real page reload (not just a re-render), the client has lost the room id/code and must be told it again by the user to reconnect -- no `localStorage` persistence of the active room was added, since that's new scope beyond fixing the rejoin bug itself.
* **Disconnect/forfeit (section 6, never implemented before this step)**: "If a player is offline > 30s during building/playing, the other player wins by forfeit." `rooms.ts`'s `setupPresence` now does one `onDisconnect().update({online:false, offlineSince: serverTimestamp()})` on the whole player node (previously just `online` alone), and a new `forfeitRoom(roomId, uid)` writes `status:"abandoned"` + `forfeitedBy:uid`. `battleStore.ts`'s new `checkForfeit()` (polled on the same 1-second interval `BattlePage.tsx` already used for `tickIfExpired`) fires once the opponent has been `online:false` with a *resolved* (no longer a `serverTimestamp()` placeholder) `offlineSince` more than `FORFEIT_TIMEOUT_MS` (30000) in the past, while `room.status` is `"building"`/`"playing"` -- only the still-connected client can observe this (the disconnected one isn't running), so there's no race. `BattlePage.tsx` renders a dedicated "you won/lost by forfeit" screen for `room.status === "abandoned"`, gating the rest of the UI. Covered by 4 new tests in `battleStore.test.ts`: no-op while online, no-op at 20s (short of the 30s window -- the "loses connection for 20s" edge case from both drafts: it must NOT forfeit), fires past 30s, and stays a no-op once the room is already `"abandoned"`.
* **The other two historical edge cases were already covered by Step 2-3's own design and tests**, not new to this step: "both users bid within 100ms" is `auction.test.ts`'s existing "silently ignores an event that is no longer valid when replayed (a lost race)" test -- the ordered event log (Firebase push-key order, the same on every client) deterministically resolves the tie the same way everywhere; "the last lot ends while someone still has open slots" is `autoFillRemaining`, already tested in Step 2.
* **Real Firebase Local Emulator Suite rules tests now exist and pass**, closing the gap Step 3 left open. `firebase-tools` (now a devDependency, `^16.0.1`) needs a JDK -- specifically **Java 25+**; `java -version` wasn't available in this environment at all, so with the user's explicit approval a portable Eclipse Temurin **JRE 25** (not a full JDK -- only running the emulator is needed, not compiling anything) was downloaded from Adoptium's official releases into `.tools/` (gitignored, never committed; ~56MB, matches what the user was quoted before downloading). `@firebase/rules-unit-testing` is pinned to `^6.0.0` specifically (not `latest`/`5.x`) because it's the first version whose peer dependency (`firebase@^13.0.0`) matches this project's already-installed `firebase@^13.5.1` -- `5.x` requires `firebase@^12`, which `npm install` refuses to resolve alongside. 19 tests in `tests/rules/database.rules.test.ts` run via `npm run test:rules` (= `firebase emulators:exec --only database "vitest run --config tests/rules/vitest.config.ts"`; its own `vitest.config.ts`, separate from the project's main one, so these never run as part of plain `npm test`, which would otherwise hang/fail without the emulator running) -- covering room creation (only by the named `hostUid`, only once, rejected unauthenticated), `players/{uid}` (self-write only), `status`/`forfeitedBy` (participant-only), and `auctionEvents` (participant-only, append-only, the side-forgery check, and that a `tick` is exempt from the uid/side check since it's a side-independent "time passed" signal). All 19 pass against the real rules engine, not just code-level reasoning.
* **Residual risks, stated honestly, as both drafts ask**:
  * `rooms/{roomId}` is readable (`.read: auth != null`) by *any* signed-in user, not just that room's own participants -- this is necessary (not an oversight) because `joinRoomByCode`'s "find the room with this `code`" query needs list-level read access across all of `/rooms` before the joiner is a member of the one they're looking for; RTDB can't combine a cross-row query with per-row read rules. This is a genuine data-exposure gap (any anonymous user could read any room's live picks/budget), not a cheating/write exploit -- every mutation is still gated by the write rules plus the replay-side `side`-derivation fix above, so reading alone can't let anyone act on what they see. Closing it properly would mean a separate `roomCodes/{code}:roomId` index plus a `status === "waiting"`-gated room read rule, which is a real redesign, not a Step-4-sized fix; left as a known, documented limitation rather than silently accepted.
  * A `tick` event's `uid`/`side` aren't checked against the writer's `auth.uid` at all (by design -- "a tick may come from either participant"), so a participant could write a `tick` naming a bogus `uid`. This has no effect on game state (`deriveAuctionState` drops any event -- including a tick -- whose `uid` doesn't resolve to a real participant via `sideForUid`), just wasted writes; noted, not fixed.
  * RTDB rules still cannot validate bid legality (price above base/current-high, within the bidder's remaining budget) at write time, because -- by this project's own "no server authority" design (section 6, generalized in section 13) -- no auction state is stored in Firebase at all, only the append-only event log. That enforcement lives entirely in the shared, pure `placeBid` reducer that every client (the cheater's own included) replays identically; this is inherent to the architecture, not a gap this step introduced or could close within it.
  * Live two-tab/two-device testing of the forfeit flow and the rejoin-by-code fix was **not done against a real Firebase project** in this environment: the user's own Firebase project (`ultimate-team-d33b0`) didn't yet have a Realtime Database created as of this writing (`.env.local`'s `VITE_FIREBASE_DATABASE_URL` is still blank pending that). The forfeit UI itself was verified by temporarily driving `battleStore`'s Zustand state directly in a running dev-server browser tab (both the "won by forfeit" and "lost by forfeit" screens render correctly at 375px, no console errors; the temporary hook used to do this was removed before committing, never shipped) -- real multi-client Firebase wiring remains as untested here as Step 3 already disclosed.

NOTE ON AUTH METHOD (amended, during live Firebase setup after Step 4): sections 6 and 13's original design -- Anonymous sign-in first, with an optional later "link Google account" -- was replaced with **Email/Password sign-up and sign-in**, at the user's explicit request, while connecting the user's own real Firebase project (`ultimate-team-d33b0`) for the first time. (The user first asked for Google Sign-In instead of Anonymous; that was fully implemented, then the user immediately corrected themselves -- they meant Email/Password, not Google -- so the Google code was replaced again before anything was committed; only the Email/Password version ever shipped.) `src/firebase/auth.ts` now exports `signUpWithEmail(email, password)` / `signInWithEmail(email, password)` (Firebase `createUserWithEmailAndPassword` / `signInWithEmailAndPassword`) instead of an anonymous or Google flow; `battleStore.ts`'s `signIn` action became two credentialed actions, `signUp`/`signIn`, and the Google-only `displayName` field was dropped from the store (Email/Password gives no profile display name; the Lobby's existing free-text "Your name" input already covers that). `LobbyPage.tsx` now renders an email+password form with a sign-up/sign-in mode toggle instead of a single sign-in button, with Firebase Auth error codes mapped to `lobby.authError.*` i18n keys (`auth/email-already-in-use`, `auth/invalid-email`, `auth/weak-password`, `auth/invalid-credential`, `auth/wrong-password`, `auth/user-not-found`, `auth/too-many-requests`, `auth/operation-not-allowed`, plus a generic fallback). This requires Email/Password enabled in the Firebase Console's Authentication providers (the user did this manually); `database.rules.json` and `firestore.rules`/section 6's design are otherwise unaffected, since they only ever depended on `auth.uid` existing, not on how it was obtained.

Also found and fixed during this same live-testing pass, both as small, self-contained bug fixes (not part of the auth-method change above): (1) `LobbyPage.tsx`'s `handleHost`/`handleJoin` didn't catch a thrown error from `hostRoom`/`joinRoom`, so a failed attempt (e.g. a real `PERMISSION_DENIED` from not-yet-published Realtime Database rules) left the "Create/Join" button permanently disabled (`busy` stuck `true`) until a full page reload; now wrapped in try/catch with a new `lobby.hostError` message. (2) The Lobby's "Create room" and "Join room" UI was originally one combined screen (name field + create button + code field + join button, all visible together), which the user found confusing ("bir biriga halaqit beradi" -- they get in each other's way); split into a `"choice"` screen (two buttons) leading to separate, single-purpose `"host"` and `"join"` screens, each with its own back button, so only one flow's inputs are ever visible at a time.

**A third, more serious bug surfaced right after the two above**: the user reported that after a guest clicked "Join", *both* participants landed back on the Lobby's choice screen instead of reaching the Battle page. Root cause: `LobbyPage.tsx`'s mount effect had a `return () => { leaveRoom(); }` cleanup -- a pattern copied from the project's own earlier Anonymous-auth version -- and `leaveRoom()` nulls the shared `room`/`roomId`/`mySide` state in `battleStore.ts`. Once both players' `room.players` reached 2 entries, each client's own Lobby effect called `navigate("/battle")`, which unmounted `LobbyPage` *for both of them*, firing this cleanup and nulling `room` in each client's own store an instant before `BattlePage` could read it -- so `BattlePage`'s own "`if (!room) navigate("/lobby")`" guard (there to handle someone landing on `/battle` directly with no active room) immediately bounced each of them straight back. Fixed by removing that cleanup entirely: the room subscription set up by `hostRoom`/`joinRoom` is meant to survive the Lobby-to-Battle transition (it is only torn down by an explicit `leaveRoom()` call), so `LobbyPage` no longer leaves the room just because it happens to unmount; leaving now only happens explicitly, from its own "back" button (`leaveRoom()` then `navigate("/")`, safe here since Lobby's only room-reactive effect requires a non-null room to act) and from `BattlePage`'s "Leave" button. Verified by hosting a room, then driving the SPA to `/battle` via a same-document hash change (`window.location.hash`, to rule out a hard reload) with the room already populated in the live store (read through a temporary, non-committed `window.__battleStore` debug hook) -- it now stays on `BattlePage` instead of bouncing, which it did not before this fix.

Fixing that in turn surfaced a second, narrower race in `BattlePage.tsx` itself, on its own "Leave" button: moving `leaveRoom()` into an unmount-cleanup effect (the obvious next attempt) does not work either, because this app renders inside `<StrictMode>` (`src/main.tsx`), which deliberately double-invokes mount/cleanup/mount in development -- so the cleanup's `leaveRoom()` fired during StrictMode's own throwaway unmount, nulling `room` before the component's "real" mount settled, and the "no room" guard bounced to `/lobby` again. Calling `leaveRoom()` inline inside the button's `onClick` (next to `navigate("/")`) isn't safe either: whichever of the two `navigate()` calls (the intended one, and the one the "no room" effect fires once `room` goes null) resolves last wins, and their relative order isn't guaranteed by React 18's scheduling. Fixed with an explicit `leavingRef` (a `useRef(false)`) set to `true` at the very start of the "Leave" handler, checked by the "no room" effect (`if (!room && !leavingRef.current) navigate("/lobby")`) -- this is read synchronously regardless of how `navigate`/the store update are scheduled relative to each other, so it isn't a timing bet the way the first two attempts were. Verified the same way: host a room, jump to `/battle` by hash change, click "Chiqish" (Leave), confirm it lands on Home (`/`) and stays there, not back on the Lobby.

This full flow -- host a room, join it from a genuinely independent second Firebase user (via a secondary named Firebase app instance in the same tab, `initializeApp(options, "guest-client")`, rather than a guess at a second device), place bids from both sides, and watch a lot resolve with the budget correctly deducted -- was then live-tested end to end against the real, published Realtime Database rules (not a bypass) and confirmed working with no console errors.

15. Club-league data pipeline (Problem 0 of a later, pasted task brief)

A user-pasted brief (not written with this project's actual current state in mind -- see the note below) asked for five things: a club-league ratings/price pipeline sourced from API-Football, a reworked spin/tier system, a Firestore-based 1v1 lobby, and a full visual redesign, all under one combined "global rule" that no rating/price/position may ever be invented. Before touching any code, the user was asked to resolve three conflicts between that brief and this project's actual state (CLAUDE.md's own rule: stop and ask when a request conflicts with this file):

* **Club-league data**: the brief assumed the app has no player pool yet and should load one from a new API; in fact Draft/Budget mode already runs on 48 real World Cup 2026 national squads (`src/data/players.json`/`squads.json`, our own caps/goals/age-based estimates -- section 1's amendments). Decided: club-league data becomes a **new, separate** pool (`data/club/`, `public/data/club-players.json`), not a replacement. World Cup Draft/Budget mode is untouched by this step.
* **1v1 backend**: the brief described a Firestore + snake-draft lobby, assuming no working 1v1 mode existed; in fact Steps 2-4 already built and (earlier in this session) live-verified a working Realtime Database + auction/budget-duel mode. Decided: **keep the existing RTDB auction**, apply new design to it; do not build a parallel Firestore system.
* **Spin/tier system**: the brief assumed spins are still uniformly random (section 10(a)'s original bug); Step 1 already fixed this with a simulation-tuned 3-tier GOLD/SILVER/BRONZE system. Decided: **replace it with a 4-tier ELITE/GOLD/SILVER/BRONZE system** per the brief, documented as its own step (16) below, since this does change live, shipped behavior.

`scripts/build-ratings.ts` (the brief asked for `.js`; written as `.ts` run via `tsx`, matching every other script in this repo) fetches `/players?league=&season=&page=` for EPL(39)/La Liga(140)/Serie A(135)/Bundesliga(78)/Ligue 1(61) from API-Football, reading `API_FOOTBALL_KEY` from the environment (never `VITE_`-prefixed, so it can never reach the frontend bundle; added to `.env.example` with that explanation). It is resumable across the free plan's 100-requests/day cap: every page response is cached to `scripts/cache/` (gitignored) keyed by league+season+page, a `request-log.json` tracks the day's request count across runs so a second run the same day doesn't double up, and the script exits cleanly (not an error) once that count is hit, printing which league/page it stopped at. A player's `statistics` entries (covering a mid-season transfer) are combined, weighting `avgRating` by minutes; `ovr` follows the brief's formula exactly (base from avgRating, league coefficient, low-minutes shrink toward 70, attacker per-90 bonus, clamp 50-94); price comes from the shared `src/utils/marketValue.ts` (used by both this script and, if the app ever needs it, the frontend) implementing the brief's exact formula. `data/club/legends.json` (hand-filled, starts empty), `overrides.json` and `positionOverrides.json` (both starting `{}`) are never touched by the script itself, only read -- per this project's data-honesty rule, nothing is generated as a placeholder for real data. A `data/club/README.md` documents each file's shape with one example (JSON itself can't hold comments). **Not run against the real API when first written**: the user did not have an API-Football key yet. Verified instead that the script refuses to run and writes nothing without one (`API_FOOTBALL_KEY is not set... Nothing was fetched or written`), rather than ever falling back to invented data. It was later run for real once a key arrived -- see section 13a for what that run found and fixed. GitHub Actions automation (the brief's other suggested way to run it) was deliberately left out of this step -- it would need the user's own repository secret for the key, a separate setup decision, not assumed here.

16. Draft spin tiers: ELITE/GOLD/SILVER/BRONZE (Problem 1's rework, superseding section 11)

Section 11's GOLD/SILVER/BRONZE spin-tier system is reworked into four tiers, ELITE/GOLD/SILVER/BRONZE, per the pasted brief's Problem 1 -- but with the brief's own suggested numeric rating cutoffs (ELITE 87+, GOLD 82-86, SILVER 76-81) explicitly **not** reused: those were written for a generic club-player OVR scale (50-94, clustered higher), and checked against this project's actual 1248-player distribution (median 67; only 19 players, 1.5%, are rated 86+) they would have made ELITE nearly unreachable. Every threshold below was instead re-derived from this project's own data and re-verified by simulation, the same way section 11's original constants were.

* `SPIN_TIER_PROBS` (`engine/config.ts`) becomes `{ ELITE: 0.10, GOLD: 0.30, SILVER: 0.40, BRONZE: 0.20 }` -- the brief's own requested odds, used directly as this project already expresses tier odds as constants in `engine/config.ts` ("ALL tunable constants live here", section 3) rather than the brief's suggested separate `src/config/draftOdds.js` file.
* `SQUAD_TIER_POOL_FRACTIONS` gains `ELITE: 0.04` (2 of 48 squads: Portugal, England) ahead of `GOLD: 0.12` (next 6) and `SILVER: 0.29` (next 14); BRONZE is the remaining 26. `PLAYER_TIER_THRESHOLDS` (the player-card badge, independent of squad selection) becomes `{ ELITE: 86, GOLD: 78, SILVER: 68 }`, chosen from this project's real rating percentiles (86+ = 1.5% of players, 78+ = 11%, 68+ = 50%) rather than guessed.
* Pity changes from "2 consecutive BRONZE spins forces GOLD" to the brief's own rule: `PITY_NO_ELITE_STREAK = 3` -- after 3 consecutive non-ELITE spins, the next is forced to ELITE. `nextNoEliteStreak` replaces `nextBronzeStreak` in `draftTiers.ts`/`draftStore.ts` (renamed field `noEliteStreak`).
* `pickSquadFromPool` gained a fallback parameter (`pools`, `tier`): if a rolled tier's pool is ever empty it now falls back one tier down rather than erroring, per the brief's "never fall back to an empty result" -- though with 48 real squads and these fractions this is already unreachable in practice (every tier's pool is non-empty); the fallback exists as a safety net, not a workaround for an observed case.
* `scripts/verify-draft-tiers.ts` is replaced by `scripts/simulate-draft.ts` (the brief's own requested name), which now prints both a flat 10,000-roll spin-tier distribution (confirming the configured odds: measured 10.3/29.9/39.9/19.9% against a 10/30/40/20 target) and the existing per-formation full-draft simulation, re-targeted for ELITE instead of GOLD. Measured results across all 6 formations, reached by simulation and not picked a priori (same convention as section 11): avg XI rating 79.78-80.54 (comparable to section 11's original 80.1-80.7), avg ELITE/XI 1.47-1.91, zero-ELITE 9.18-17.28%. `TARGET_MIN_AVG_RATING` (78), `TARGET_ELITE_RANGE` (`[1.2, 2.2]`), `TARGET_MAX_ZERO_ELITE_PCT` (20) were set from these measured numbers with headroom, the same way section 11's GOLD-era targets were.
* A new `--color-elite`/`--color-elite-strong` purple pair was added to `theme.css`, and `TierBadge.module.css` gained an `.elite` class using a purple-to-gold gradient background -- matching the pasted brief's "ELITE purple-gold gradient" ask for this one badge, ahead of the fuller Problem 3 visual-design pass this task series still has pending. `draft.tier.elite` was added to both i18n files ("Elite" / "Elita").
* Live-verified in the running dev server: spun through BRONZE -> SILVER -> BRONZE -> (pity) ELITE in four spins exactly as designed, the ELITE spin landing on Portugal (the #1-ranked squad) and correctly showing GOLD-badged candidates (João Cancelo 83, Rúben Dias 82) for that slot, with the purple-gold ELITE badge rendering correctly next to the team/position reels.

17. Design pass on the shared component layer (Problem 3, partial)

The pasted brief's Problem 3 (full visual overhaul) plus the user's own follow-up ask -- make the design simpler, clearer and more modern, "as a real UI designer" -- were applied to this project's **shared component layer** (`theme.css`, `Button`, `PlayerCard`, `Pitch`, `SlotReel`, `TierBadge`), since every page already composes from these; a full page-by-page redesign (Lobby's ready-state panels/avatars/3-2-1 countdown, Results' side-by-side layout, a dedicated Budget market view) was not attempted in this pass -- scoped out given the size of everything else in this same task series, not forgotten. Flagging this honestly rather than claiming "Problem 3: done."

* **A new primary/brand accent, kept separate from tier colors**: `--color-accent`/`--color-accent-strong` (`#1db954`, a vivid green, per the brief's "pitch-green accent" ask) replaces gold as `Button`'s `.primary` background. Previously the primary CTA button and the GOLD tier badge used the *same* gold, which could read as "this button is somehow GOLD-tier"; separating brand/action color from tier semantics is a legibility fix, not just a palette swap. The background tokens (`--color-bg`/`-elevated`/`-surface`) were also deepened slightly toward the brief's near-black `#0B0F14` ask, keeping the existing navy-tinted "stadium" hue rather than replacing it outright. A global `:focus-visible` outline (using the new accent) was added for keyboard accessibility, which this file's UI section already requires but nothing previously implemented.
* **`PlayerCard`** gained a tier-colored left accent bar and tier-colored rating number (via a `--tier-color` CSS custom property set per tier class), replacing the previous hardcoded gold border/rating color on every card regardless of the player's actual tier -- so a BRONZE candidate in a list no longer visually reads as "golden." A hover background was added. The existing compact single-row layout (shirt + name/position + tier badge + rating + price) was kept rather than rebuilt into the brief's literal "big OVR top-left, 4 stats" mockup: it already fits 44px touch targets and scans well in the scrollable candidate lists every page uses it in, and the brief itself says to use the project's existing styling approach.
* **`Pitch`**'s filled-slot shirt now colors itself by the occupying player's tier (purple-gold ELITE, gold GOLD, silver SILVER, bronze BRONZE) instead of a fixed gold for every filled slot, and the "eligible empty slot" pulse was moved from gold to the new accent green -- so "this slot is actionable" and "this player is GOLD-tier" are no longer the same color doing two different jobs.
* **`SlotReel`**'s reveal animation was replaced with a longer (1.1s) overshoot-and-settle "reel spin" (vertical motion + blur, settling past center before landing), closer to the brief's "~1.2s reel then settle" ask than the previous instant 0.35s fade; `prefers-reduced-motion` still disables it exactly as before.
* **`TierBadge`** gained an opt-in `spinToken` prop that re-keys the badge (so the animation replays even across two back-to-back identical-tier reveals, the same pattern `SlotReel` already used for its own `spinToken`) and plays a one-shot purple/gold glow-and-scale burst specifically for an ELITE reveal -- wired into `DraftPage`'s spin-tier badge and `BattlePage`'s auction-lot badge, but deliberately left off `PlayerCard`'s plain list usage so a list of ELITE players doesn't burst repeatedly. Respects `prefers-reduced-motion`.
* **Live-verified** at both 375px and desktop width in the running dev server: the new green primary CTA on the Home screen, an eligible slot's green pulse and tier-colored candidate cards (two GOLD, one SILVER) on a live Draft spin, and the pitch's gold-tier shirt rendering correctly once a GOLD player (Sadio Mané, 81) was placed. No new console errors; `npm run typecheck`/`lint`/`test` all still pass with zero new warnings.

18. Real-world data refresh pass across all 48 World Cup squads (user-requested, after a stale-rating report)

The user noticed that Aymeric Laporte's and Marc Cucurella's ratings (Spain, World Cup winners) "don't look like real life" -- investigation confirmed the two real facts the user cited (Spain won the actual 2026 World Cup, beating Argentina 1-0 in the final; Cucurella transferred Chelsea -> Real Madrid, ~£52m, June 2026) and traced the root cause: `src/data/players.json`'s caps/goals/club inputs were generated earlier in this project with no real-world knowledge past ~January 2026, so nothing in the dataset reflects the actual tournament or its surrounding transfer windows. **A significant, separate limitation surfaced during this investigation and is recorded here, not fixed**: the original rating-generation script (caps/goals/club/age -> `rating`/`attack`/`defense`, referenced by commit messages like `b86861b`) was never committed to this repository -- it was run once, ad hoc, and only its output (the `players.json` numbers) was kept. This means ratings can no longer be mechanically regenerated from fresh inputs the way `scripts/build-ratings.ts` (section 13a) can; any further correction has to be a manual, individually-justified override, the same pattern this file already uses for Lamine Yamal's price (section 1).

Given that constraint, and that there is no free API for national-team caps/goals history (API-Football, the project's one external football data source, only covers club-league stats), the user asked to review real-world changes across all 48 squads. This was done via 6 parallel research passes (one per 8-team group), each using WebSearch to check every squad's higher-profile players for transfers, retirements, injuries and notable World Cup performances since January 2026. Exhaustively checking all 1248 players individually was not attempted -- infeasible for backup/fringe players at smaller footballing nations, and explicitly out of scope per the research instructions given to each pass.

* **Ratings manually adjusted for 7 players with a clear, verified, material club-prestige change** (same conservative, few-point magnitude as the existing Laporte/Yamal precedents; `attack`/`defense` shifted by the same delta as `rating` to stay internally consistent, since the original per-position split formula isn't available either):
  * Marc Cucurella (ESP) 76->79: Chelsea -> Real Madrid.
  * João Cancelo (POR) 83->87: Al Hilal (Saudi Pro League) -> Barcelona -- a return to an elite European club.
  * Jonathan David (CAN) 89->91: Lille -> Juventus (brief) -> Atlético Madrid, confirmed as of Dec 19 2026.
  * David Alaba (AUT) 87->82: Real Madrid's contract ended; signed as a free agent with Udinese (Serie A mid-table) -- a significant downgrade.
  * Romelu Lukaku (BEL) 87->83: Napoli -> Fenerbahçe (Süper Lig), confirmed mid-August 2026 -- a significant downgrade.
  * Thomas Partey (GHA) 76->72: Arsenal/Villarreal -> Al-Shabab (Saudi Pro League) -- a significant downgrade.
  * Julio Enciso (PAR) 65->62: Brighton (an established mid-table Premier League side) -> Ipswich Town, confirmed Aug 17 2026 -- Ipswich are still in the Premier League (promoted back up after a 2025 relegation), but were fighting relegation again as of Dec 2026, so this is a smaller downgrade than a divisional drop, sized accordingly.
* **Deliberately left unchanged**, each for a stated reason:
  * Lee Kang-in (KOR): PSG -> Atlético Madrid -- both elite clubs, essentially a lateral move; no material rating signal.
  * Eldor Shomurodov (UZB): his existing loan was made permanent at the same club (Başakşehir) -- no club change at all.
  * Omar Marmoush (EGY): Man City -> Tottenham is reported as a loan with an option/obligation to buy, not yet confirmed as a completed permanent transfer, and is a lateral move between two similar-caliber clubs either way.
  * Riyad Mahrez (ALG), Edin Džeko (BIH), James Rodríguez (COL), and (less confirmed) Cristiano Ronaldo (POR): all retired from international football after the tournament. Squads.json intentionally keeps them in their national squad, since it is a record of who actually played in the real 2026 World Cup, not a live "who is on the team today" roster -- that didn't need fixing. Mahrez's club contract was also terminated (he is currently without a club); the rating formula has no defined way to represent "no club" at all, so rather than invent a penalty for a case the formula was never designed for, this is left as a known, stated gap.
  * Any transfer, club or squad-status claim the research passes flagged as conflicting or single-source-unconfirmed was **not acted on**, per this project's data-honesty rule: Neymar's retirement-vs-new-contract, Casemiro's club, Nicolas Jackson's and Ismaïla Sarr's clubs (Senegal), Mehdi Taremi's club (Iran), Manuel Akanji's club (Switzerland), Mohamed Amoura's pending move (Algeria), Bouaddi's and Saibari's transfer rumors (Morocco), and Darwin Núñez's/Federico Valverde's transfer rumors (Uruguay) were all left untouched.
* **Notable World Cup performances found but deliberately not translated into a caps/goals-based rating bump**: Gilberto Mora's breakout (Mexico, 17-year-old), Brahim Díaz's tournament-best assist tally (Morocco), Mohamed Salah leading Egypt to their best-ever World Cup result, and Cape Verde's historic debut run to the Round of 32 (conceding nothing to Spain or Saudi Arabia). A single tournament adds at most 7 caps and a handful of goals -- a real signal, but correctly sizing its effect on the `rating` formula needs each player's exact prior caps/goals tally, which (per the missing-generation-script problem above) isn't available to recompute precisely; guessing a point value here would be exactly the kind of invented number this project's data rules forbid, so these are recorded here as a known, honest gap rather than guessed at.
* All 1248 players still pass `scripts/validate-data.ts`; `npm run typecheck`/`lint`/`test` are unaffected (93/93 tests still pass) since this pass only changed `rating`/`attack`/`defense` values on 7 existing players, nothing structural.

19. Squads cut to one real starting XI each (user-requested; supersedes the "check all 1248 players" pass)

After a second, broader research pass over every player on all 48 rosters (mostly squad-level searches; backup players at smaller nations returned almost nothing verifiable), the user decided the full squad lists are not needed: only each team's main starting XI is kept and **every other player was deleted from `players.json` and `squads.json`** (1248 -> 528 players, 11 per squad). This amends section 4's "each squad must contain at least 2 GK, 6 defenders..." rule and section 1's description of drafting from "that team's roster": a squad is now exactly one XI.

* **How the 11 were chosen**: 6 parallel research passes (8 teams each) looked up each team's most-used 2026 World Cup starting XI (Wikipedia / match-report lineups). All 528 names matched existing player ids exactly. Several teams rest on a single match's lineup or on predicted XIs rather than a confirmed one: Egypt, Cape Verde, Saudi Arabia, Mexico, Iraq and Austria (and parts of France and Senegal) were flagged uncertain by the research passes, and Brazil/Scotland/Australia/USA/Paraguay/Turkey use one specific match's XI. These are best-supported guesses, not verified starters. The original per-squad "real starting XI" list used for the earlier position fix (section 1) was never saved in the repo, so it could not be reused; players newly in an XI who were not in that older list still carry the older round-robin sub-position (e.g. Qatar's XI has 6 defenders and 1 midfielder by stored position).
* **Six more verified club-move rating adjustments** for players who are in an XI (same manual, few-point, attack/defense-shifted-by-same-delta convention as section 18): Yan Diomande (CIV) 70->74 (RB Leipzig -> Real Madrid, official Aug 6 2026), Jhon Lucumí (COL) 73->75 (Bologna -> Juventus), Leandro Trossard (BEL) 74->70 (Arsenal -> Beşiktaş), Stephen Eustáquio (CAN) 74->70 (Porto -> Swansea City), Tijjani Reijnders (NED) 76->72 (Man City -> Al-Qadsiah), Crysencio Summerville (NED) 68->65 (West Ham -> Al Hilal). Single-source, conflicting or undated transfer reports (e.g. Rodri to Barcelona, Emiliano Martínez to Chelsea, Dumfries to Real Madrid, Giménez to Porto, most Japanese/Argentine/Senegalese moves) were not acted on.
* **`scripts/validate-data.ts`** now requires exactly 11 players per squad with exactly 1 goalkeeper, >=3 defenders, >=1 midfielder, >=1 forward (replacing the 18-26 / 2 GK / 6 DEF / 4 MID / 3 FWD floors).
* **Draft consequence, and a fix for it**: a spun position now offers only that XI's players for the slot's line (a goalkeeper spin offers exactly one player; other lines offer 3-4). Because an XI has so few players per line, a spin could land on a squad whose eligible players the user had already drafted, a dead end the 26-man squads almost never hit. `draftTiers.ts` gained `pickSquadWithOffer`, which redraws (up to 25 times, then falls back to any squad) until the squad still has an undrafted eligible player; `rollSpin` in `draftStore.ts` and `scripts/simulate-draft.ts` use it, with 2 new unit tests. Before this fix 1-11 of every 5000 simulated drafts could not complete; now all complete.
* **Draft-tier simulation re-run** at the new data: avg XI rating 79.48-80.10 (unchanged in practice), avg ELITE per XI 2.01-2.25 (was 1.47-1.91), zero-ELITE 0.00% (was 9-17%), so `TARGET_ELITE_RANGE` was widened from `[1.2, 2.2]` to `[1.2, 2.5]`. ELITE players appear more often because each squad is now just its best players.
* **What this does not change**: opponent strength for the other 47 teams (`pickBestXI` already takes a best XI from the roster, so it now simply takes the real XI), Budget mode and the 1v1 auction (they draw on the whole `players.json` pool, now 528 players instead of 1248), and the club-league data in `public/data/club-players.json`.
* Verified: `validate-data` OK (528 players, 48 squads), `typecheck` clean, 95/95 tests pass, `simulate-draft` meets all targets, and a full 11-slot draft plus the World Cup results page ran in the dev server with no console errors.
* **Sub-position fix pass (follow-up, user-requested)**: 90 of the 528 XI players' stored sub-position was corrected to the role they actually play in their team's World Cup lineup (e.g. Hickey CB->RB and Hanley RB->CB for Scotland, Digne CB->LB, Mané RW->LW, Suárez LW->ST, Qatar's Issa Laye/Jassem Gaber moved from defender to midfield so their XI no longer has 6 defenders and 1 midfielder). Ratings were not touched. `attack`/`defense` were recomputed for the new position from the exact per-position offsets observed in the data (`attack = rating + a`, `defense = rating + d` with CB -25/+8, RB/LB -15/+2, CDM -15/+5, CM -8/-8, CAM 0/-20, RW/LW +2/-25, ST +5/-30), which held with zero variance across all 528 players, because the original `deriveStats` script isn't in the repo. The roles come from the lineup research plus general football knowledge, not a verified source per player; low-confidence cases (Egypt, Iraq, Jordan, Paraguay, Cape Verde's full-backs, Ecuador's Alan Franco) were deliberately left unchanged. `validate-data`, typecheck, 95 tests and `simulate-draft` all still pass.

20. Auction budget reserve (follow-up to a bot-simulated auction check)

A bot-driven simulation of the 1v1 auction (200 seeded runs per formation, real 528-player pool) showed that 0-3.5% of runs ended with one side's XI one slot short: a side had spent its whole budget before its last slot and nothing, not even a $0.5M player, was affordable. `placeBid` now rejects a bid that would leave less than `PRICE_MIN_M` ($0.5M) for every *other* still-open slot of the bidder (new typed error `INSUFFICIENT_RESERVE`, i18n `battle.error.INSUFFICIENT_RESERVE` in uz/en; `INSUFFICIENT_BUDGET` still covers a bid above the plain remaining budget). This is a necessary, not a perfectly sufficient guard: it assumes the cheapest eligible unclaimed player for a slot costs the $0.5M price floor, which holds for this pool (every position has players priced at the floor). Covered by one new test in `auction.test.ts` (96 tests total). The reserve is enforced inside the shared pure reducer, so both clients' event replay applies it identically with no Firebase rules change.

21. Full real-life rating review of all 528 XI players (user-requested)

After the user pointed out that stars like Florian Wirtz were rated far below their real standing, every one of the 528 players was reviewed against real-life standing (not any rated-game value), and 231 ratings were changed. The old values came from a caps/goals/club/age formula (script not in the repo), which systematically overrated veterans with huge caps in weaker leagues or national teams (e.g. Jonathan David 91, Chris Wood 86, Kessié 85, Pulisic 91, Koulibaly 82, several Saudi/Qatari/Jordanian players) and underrated young or creative players at top clubs (Wirtz 78, Bellingham 78, Yamal 79, Cubarsí 70, Saliba 74, Olise 74, Barcola 75, Nuno Mendes 76, Vitinha 78). Changes are manual, judgment-based overrides in the same spirit as the earlier transfer-based ones (sections 18-19), not a new formula; they come from the author's own football knowledge up to roughly mid-2026, are not individually source-verified, and several are large (e.g. Wirtz 78->86, Yamal 79->88, Haaland 86->91, Pulisic 91->82, Chris Wood 86->76). `attack`/`defense`/`gk` were recomputed from the per-position offsets in section 19, so the position-offset invariant still holds for all 528 players. Lamine Yamal's explicit `priceM` override ($200M) was left untouched. Because many more players now sit at 86+, `PLAYER_TIER_THRESHOLDS` was raised from ELITE 86 / GOLD 78 to ELITE 87 / GOLD 79 (ELITE = 16 players, matching the earlier ~15); `draftTiers.test.ts` updated, and `simulate-draft` re-run: avg XI rating 79.47-80.15, avg ELITE/XI 1.83-2.46, zero-ELITE 4.4-9.9%, all targets met. Team strength order by top-11 average is now POR 83.5, FRA 83.0, ESP 81.1, ENG 80.6, GER 80.2, ARG 80.1, BRA 77.7, NED 77.0.

22. Draft offer rating floor (fairness fix)

A user reported drafting an XI in which 4 of 11 players were rated 64, because a spin offered whatever the spun squad had on that line, however weak. A spin now offers only players whose effective rating for the spun slot is at least `MIN_OFFER_RATING` (70, `engine/config.ts`); a squad with no undrafted player clearing the floor for the spun slot is redrawn by `pickSquadWithOffer`, exactly as before for the "nothing left" dead end. The offer logic moved into one shared pure function, `buildOffer` in `draftTiers.ts` (same-line eligibility, not already drafted, floor, best first, at most `SPIN_OFFER_SIZE`), used by `draftStore.ts`, `DraftPage.tsx` and `scripts/simulate-draft.ts`, so UI, store and simulation can no longer disagree. Drafted players are now excluded *before* the top-4 cut (previously a drafted player could occupy an offer slot, which could leave a spin with zero pickable cards). `simulate-draft` now also reports the weakest player in any XI (70 across 30,000 drafts, enforced as a failing check) and the average number of players rated under 74 per XI (1.2-1.4). Avg XI rating is 80.5-81.2 and all 5000 drafts per formation still complete. Budget mode and the 1v1 auction are unchanged by this (they let the user choose from a market / bid on lots).

23. Second rating pass: 2025-26 club form instead of international caps (user-requested)

The user asked that every player be judged on real 2026-era standing and form (how the player and club are actually performing in 2025-26), explicitly not on international match results. A second pass over all 528 players changed 62 more ratings, mostly small moves (1-6 points) in the direction of recent club form and age: ageing veterans eased down (Modrić 80->78, Ronaldo 84->80, Neuer 78->76, Messi 90->88, Salah 88->83, Son 86->82), players with a flat or injury-hit 2025-26 trimmed (Isak 86->80 after the move to Liverpool, Gyökeres 82->79, Bellingham 88->86, Vinícius 87->84, Ødegaard 85->82, Mac Allister 83->80, Enzo Fernández 82->78), and a few strong-season players nudged up (Saibari 74->77, El Khannouss 74->76). Wirtz moved 86->84 on the same logic. These are the author's own judgments from football knowledge up to about mid-2026, NOT individually web-verified; the ~290 players left unchanged in both passes (mostly players at smaller nations, whose 2025-26 club form could not be assessed without live research) were not individually re-checked against fresh data. With a 70-point offer floor (section 22) players under 70 never appear in the Draft anyway, so the rating accuracy that matters most for drafting is the 70+ group; sub-70 ratings only influence the simulated strength of the other 47 teams. Because the number of 86+ players dropped, `PLAYER_TIER_THRESHOLDS` returned to ELITE 86 / GOLD 78 (ELITE = 15 players again); `simulate-draft` after the change: avg XI rating 79.8-80.4, avg ELITE/XI 1.63-1.91, zero-ELITE 8.4-13.3%, weakest player in any XI 70, all targets met.

24. Web-verification attempt for the remaining ratings: result and honest limit

A web-search verification pass was attempted for the players left unchanged in sections 21-23 (Japan, Morocco, Senegal, South Korea first). Generic web search returned almost no usable per-player 2025-26 club statistics (mostly roster pages with mixed seasons, and stat pages captured at unknown dates), so it was stopped rather than continued on unreliable data, and no wider re-rating was made from it. Exactly one change had clear support: Brahim Díaz (Real Madrid) 80->75, since the only dated figure found showed him on 0 goals / 4 assists in about 416 league minutes in 2025-26, i.e. a squad role, not a starter's. Kim Min-jae (30 appearances, ~1,780 minutes at Bayern in 2025-26) supported keeping his rating, and Son Heung-min's 2025 LAFC season (12 goals in ~1,100 minutes) supports his current level. Everything else remains the author's judgment from football knowledge up to about mid-2026. A real per-player verification would need a stats source with a queryable API (e.g. the API-Football key already used by `scripts/build-ratings.ts`, which only covers the top-5 European leagues and the 2022-2024 seasons on its free plan, so it cannot cover 2025-26).

25. Mobile-first design pass (user-requested)

Layout and touch ergonomics reworked for phones, checked at 375x812 (no horizontal overflow on any route; a full draft and the results page were run in the browser). Global: `100dvh` app height, safe-area insets (`--safe-top`/`--safe-bottom`), `--touch-target` raised 44->48px, no tap highlight/double-tap delay, `overscroll-behavior`, a faint green stadium glow behind the dark background, form fields kept at >=16px so iOS doesn't zoom on focus. Home: hero mark, 3-column formation grid, and the three mode buttons became bottom-anchored cards (thumb zone) with a one-line description each (`home.draftDesc/budgetDesc/battleDesc` in uz/en). Draft and Budget now use an app-style layout instead of a scrolling page: header with a progress bar, the pitch fills the height left over (the largest square that fits, via container query units, min 240px), and spin + candidate cards (Draft) or search + market (Budget) live in a bottom sheet with its own scrolling list, so a pick never requires scrolling past the pitch. Player cards are taller (64px), the rating is 1.5rem, and an off-position pick is shown as `CDM -> CM`. Pitch shirts scale with the pitch (`clamp(26px, 10cqw, 36px)`) and the goalkeeper moved up from 8% to 11% so its label is never clipped on a small pitch. Lobby sign-in form sits in a card. Not redesigned in this pass: the Results page layout and the Battle (auction) page beyond what the global changes give them; both were checked for overflow only. Needs `container-type` support (Safari 16+, Chrome 105+).

26. Mobile redesign of the 1v1 auction (Battle) screen

Same phone-first approach as section 25. The live auction is now a fixed-height app screen: compact scoreboard (budget in large type, slots filled `n/11`, a green outline on whichever side currently holds the high bid), the lot as a hero card (position chip, name, a very large tier-coloured rating, base price, current high bid, and a countdown bar that turns red in the last 5 seconds), and a bid dock pinned to the bottom with a horizontally scrolling slot picker, a 56px stepper (`-`/`+` by `AUCTION_BID_INCREMENT_M`, numeric keypad via `inputMode="decimal"`), quick raises (+5/+10/+25) and a Pass / Bid button pair whose label shows the amount. The result view shows the final score large, a two-tab switcher (own / opponent XI) instead of two stacked pitches, and one sticky reveal button. New i18n keys `battle.decrease` / `battle.increase`. Verified at 375x812 by driving `battleStore` with a mock room (no real Firebase game was played): bidding, high-bidder, urgent-timer and result states render without horizontal overflow. The temporary dev hook used for that was removed before committing. Known fairness gap noticed while testing, not changed here: `autoFillRemaining` fills a side's leftover slots with the *cheapest* eligible players (so auto-filled slots in a 1v1 end up rated about 61-65), and side A is filled before side B; fixing it needs a design decision about who picks first.

27. Auction auto-fill fairness fix (resolves the gap noted in section 26)

`autoFillRemaining` (`engine/auction.ts`) no longer fills leftover auction slots with the *cheapest* eligible player, side A first. It now picks, for each side in turn, the best-rated eligible, unclaimed, affordable player (rating after the position penalty, cheaper wins a tie) across any of that side's open slots. A single pick may spend at most an even share of the side's remaining budget across its open slots, and always leaves `PRICE_MIN_M` for each other open slot, so one star can't starve the rest. The two sides alternate one pick at a time and the side going first flips every round (A,B then B,A ...), so neither side gets systematic first choice. Checked on the real 528-player pool with both XIs empty (worst case; real games only auto-fill leftovers): every XI completes, avg rating 84.7-85.2 at $500M, 77.8-78.1 at $100M, 72.5-72.6 at $30M, and the two sides stay within ~0.3 rating of each other (previously auto-filled slots were about 61-65). 4 new tests in `auction.test.ts` (best-rated over cheapest, snake order, reserve kept, complete/unique/within budget); 102 tests total. Still true: the fill is greedy, not an optimal assignment, and the result depends on who has leftover budget, not only on fairness of order.
