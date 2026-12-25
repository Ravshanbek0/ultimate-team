import type { Position, PositionLine } from "./types";

/** Match simulation constants. */
export const BASE_GOALS = 1.4;
export const SCALE = 22;
export const HOME_ADV = 1.1;
/**
 * Mismatch steepening: beyond a gap of `MISMATCH_GAP` rating points between a team's attack and the
 * opponent's defence, the extra gap counts `1 + MISMATCH_EXTRA` times. Close matches are unchanged, but a
 * clearly better side is much more likely to win a lopsided one (a flat `SCALE` alone let a dream team lose
 * to a weak side about one match in ten).
 */
export const MISMATCH_GAP = 7;
export const MISMATCH_EXTRA = 0.7;
export const LAMBDA_MIN = 0.15;
export const LAMBDA_MAX = 4.5;
export const EXTRA_TIME_FACTOR = 30 / 90;

/** Monte Carlo defaults. */
export const MONTE_CARLO_RUNS = 5000;

/** Budget mode defaults. */
export const BUDGET_DEFAULT_M = 500;

/** World Cup 2026 format constants. */
export const WORLDCUP_TEAMS = 48;
export const WORLDCUP_GROUPS = 12;
export const WORLDCUP_GROUP_SIZE = 4;
export const WORLDCUP_ADVANCING_THIRDS = 8;

export const POSITION_LINES: Record<Position, PositionLine> = {
  GK: "GK",
  RB: "DEF",
  CB: "DEF",
  LB: "DEF",
  CDM: "MID",
  CM: "MID",
  CAM: "MID",
  RW: "FWD",
  LW: "FWD",
  ST: "FWD",
};

/** Weight of each position's `attack` rating in the team attack average. */
export const ATTACK_WEIGHTS: Record<Position, number> = {
  GK: 0,
  RB: 0.25,
  CB: 0.1,
  LB: 0.25,
  CDM: 0.3,
  CM: 0.5,
  CAM: 0.8,
  RW: 0.9,
  LW: 0.9,
  ST: 1.0,
};

/** Weight of each position's `defense` rating (GK uses `gk`) in the team defense average. */
export const DEFENSE_WEIGHTS: Record<Position, number> = {
  GK: 1.3,
  RB: 0.8,
  CB: 1.0,
  LB: 0.8,
  CDM: 0.7,
  CM: 0.4,
  CAM: 0.2,
  RW: 0.15,
  LW: 0.15,
  ST: 0.1,
};

export const POSITION_PENALTY = {
  NATURAL: 1.0,
  SAME_LINE: 0.95,
  DIFFERENT_LINE: 0.8,
  GK_MISMATCH: 0.4,
} as const;

/**
 * Draft spin tiers (elite/gold/silver/bronze "pack" rarity, 365scores-style). A spin's tier
 * decides which squad-strength pool its TEAM is drawn from (see SQUAD_TIER_POOL_FRACTIONS
 * below), so an ELITE spin reliably surfaces a top squad instead of leaving squad choice to a
 * uniform 1-in-48 draw that treats World Cup 2026 contenders the same as its weakest teams.
 */
export const SPIN_TIER_PROBS = {
  ELITE: 0.1,
  GOLD: 0.3,
  SILVER: 0.4,
  BRONZE: 0.2,
} as const;

/** After this many consecutive non-ELITE spins, the next spin is forced to ELITE (pity). */
export const PITY_NO_ELITE_STREAK = 3;

/**
 * Fraction of all squads (ranked by team strength, strongest first) placed in the ELITE, GOLD
 * and SILVER pools; everything else falls to BRONZE. Tuned (see scripts/simulate-draft.ts)
 * against this project's actual player-rating distribution (median 67, only ~1.5% of players
 * rated 86+) -- these are NOT the flat OVR cutoffs a generic club-player brief might suggest,
 * which don't fit this squad's real spread.
 */
export const SQUAD_TIER_POOL_FRACTIONS = {
  ELITE: 0.04,
  GOLD: 0.12,
  SILVER: 0.29,
} as const;

/**
 * The same pools for the UCL mode's 36 clubs (ranked by the average rating of their XI). The clubs are
 * sorted into four tiers by strength, so the draw still favours the big names on an ELITE/GOLD spin.
 * Tuned with `npm run simulate-draft -- ucl`.
 */
export const UCL_SQUAD_TIER_POOL_FRACTIONS = {
  ELITE: 0.08,
  GOLD: 0.17,
  SILVER: 0.28,
} as const;

/** Rating thresholds classifying a player card as ELITE/GOLD/SILVER/BRONZE for the tier badge. */
export const PLAYER_TIER_THRESHOLDS = {
  ELITE: 86,
  GOLD: 78,
  SILVER: 68,
} as const;

/** Only the top-N eligible players (by effective rating for the spun slot) are offered per spin. */
export const SPIN_OFFER_SIZE = 4;

/**
 * A spin never offers a player whose effective rating for the spun slot is below this, so the
 * user is never forced to put a clearly weak player (e.g. a 64) in their XI just because the
 * spun squad happened to have nothing better on that line. A squad with no undrafted player at
 * or above the floor for the spun slot is redrawn (see `pickSquadWithOffer`).
 */
export const MIN_OFFER_RATING = 70;

/**
 * 1v1 Auction (budget duel) constants. Lots are offered one at a time from a seeded order;
 * both sides may bid on a lot if they have an open slot the player is eligible for (same
 * line-eligibility rule as Draft/Budget mode). Highest bid when the lot closes wins the player.
 */
export const AUCTION_BUDGET_DEFAULT_M = BUDGET_DEFAULT_M;

/**
 * Only players rated at least this come up as 1v1 lots, so every lot is a recognisable,
 * high-calibre player and nobody has to bid on a 70-rated name. Was 75 until the user asked for 80. The 1v1 draws
 * from the World Cup AND the Champions League players (`engine/duelPool.ts`): 162 players at 80+ (21 goalkeepers,
 * 52 defenders, 43 midfielders, 46 forwards; 68 of them are in the World Cup data alone).
 */
export const AUCTION_MIN_LOT_RATING = 80;

/**
 * The goal model the 1v1 match is drawn from. The global `SCALE` 22 (tuned for the tournaments, section 30) makes
 * two squads built from the same 80+ pool almost a coin flip: measured over 1,000 simulated auctions the average
 * favourite had only a 40.5% win chance against 32.3% for the underdog, so the "worse" team won about every third
 * match. A smaller scale lets a rating gap count for more; `BASE_GOALS` is raised with it so a match still has about
 * 2.7 goals. Measured the same way on the 162-player pool: favourite 49.2%, draw 25.6%, underdog 25.3%, 2.66 goals a
 * match (the global model: 41.6 / 27.8 / 30.6, 2.37 goals). Used only by 1v1 (simulate and hand-played reports),
 * never by the World Cup or the Champions League.
 */
export const DUEL_1V1_MODEL = { SCALE: 10, BASE_GOALS: 1.85 } as const;

/** Minimum amount a new bid must exceed the current highest bid by. */
export const AUCTION_BID_INCREMENT_M = 1;

/** How long a lot stays open with no bidding activity, in ms (mirrors the 20s-per-pick snake-draft default in section 6). */
/** The whole auction (all lots together) lasts this long; open slots are then auto-filled. */
export const AUCTION_TOTAL_MS = 10 * 60 * 1000;
export const AUCTION_LOT_DURATION_MS = 20_000;

/**
 * Think time: a bid placed with less than this left on the clock gives the other side a fresh
 * window of the same length (see the extension below), so they always get 15s to answer a bid.
 * A bid in the first 5s of a 20s lot leaves the deadline untouched.
 */
export const AUCTION_ANTI_SNIPE_WINDOW_MS = 15_000;

/** After such a bid the deadline becomes `now` plus this, rather than resetting the full lot duration. */
export const AUCTION_ANTI_SNIPE_EXTENSION_MS = 15_000;

/**
 * Presentation-layer models for the detailed tournament report. None of these feed back into who
 * wins a match (that is decided only by the Poisson model above); they just turn a simulated
 * score into the extra detail a match centre shows: goal minutes, shots, possession, ratings.
 */
export const MATCH_STATS_MODEL = {
  /** Chance a goal had a credited assist. */
  ASSIST_PROBABILITY: 0.72,
  /** Shots ~ SHOTS_BASE + xG * SHOTS_PER_XG (+ up to SHOTS_NOISE). */
  SHOTS_BASE: 4,
  SHOTS_PER_XG: 4.5,
  SHOTS_NOISE: 4,
  /** Share of non-goal shots that are still on target. */
  ON_TARGET_SHARE: 0.3,
  /** Possession = 50 + (power gap) * POSSESSION_PER_POWER, clamped, plus small noise. */
  POSSESSION_PER_POWER: 0.7,
  POSSESSION_MIN: 33,
  POSSESSION_MAX: 67,
  POSSESSION_NOISE: 3,
  /** Upper bound on yellow cards shown per team per match. */
  MAX_YELLOW_CARDS: 4,
} as const;

/** Per-match player rating model (0-10 scale, like a match-centre "player rating"). */
export const PLAYER_RATING_MODEL = {
  BASE: 6.0,
  PER_QUALITY_POINT: 0.02,
  QUALITY_ANCHOR: 60,
  GOAL: 1.4,
  ASSIST: 0.9,
  WIN: 0.4,
  LOSS: -0.3,
  CLEAN_SHEET_GK: 0.3,
  CLEAN_SHEET_DEF: 0.15,
  CLEAN_SHEET_MID: 0.05,
  CONCEDED_GK: -0.2,
  NOISE: 0.3,
  MIN: 4.5,
  MAX: 10,
} as const;

/** 1v1 duel match report (engine/duel.ts): what is shown, and when a reason is worth mentioning. */
export const DUEL_MODEL = {
  /** Live 2D view: corners per shot, fouls per team (base + noise), and how many of each get their own scene. */
  CORNERS_PER_SHOT: 0.45,
  FOULS_BASE: 8,
  FOULS_NOISE: 6,
  MAX_CORNER_MOMENTS: 2,
  MAX_FOUL_MOMENTS: 2,
  /** Chance a given goal was a penalty (at most one per side), and of a missed/saved penalty per side. */
  PENALTY_GOAL_CHANCE: 0.15,
  PENALTY_FAIL_CHANCE: 0.1,
  PENALTY_SAVED_SHARE: 0.6,
  /** Saved shots shown on the timeline per team (the stats table still counts all of them). */
  MAX_SAVE_MOMENTS: 3,
  /** Findings/reasons about individual duels: a lane is a strength above this win chance, a held star below LANE_HELD. */
  LANE_STRONG: 0.68,
  LANE_HELD: 0.38,
  LANE_REASON_MIN_SHARE: 0.6,
  CLASH_REASON_MIN: 0.3,
  /** Match-rating points per net duel won by an attacker, and per attacker stopped by a marker (descriptive). */
  DUEL_RATING_PER_NET_WIN: 0.06,
  DUEL_RATING_PER_STOP: 0.05,
  /** Rating bonus for a goalkeeper per shot on target saved (capped at 5 saves). */
  GK_SAVE_BONUS: 0.08,
  /** A position line must differ by this many rating points to count as a strength or weakness. */
  LINE_EDGE_MIN: 1.5,
  /** A player at or above this effective rating is called a star of the team. */
  STAR_RATING_MIN: 82,
  /** A player this far below the team's average effective rating is called a weak link. */
  WEAK_LINK_GAP: 5,
  /** A player must lose at least this many rating points to playing out of position to be called out. */
  OUT_OF_POSITION_LOSS: 3,
  /** xG gap that counts as "created clearly better chances". */
  XG_EDGE_MIN: 0.4,
  /** Team power gap below which two sides count as evenly matched. */
  EVEN_POWER_GAP: 1.5,
  /** Goal difference that counts as a big margin. */
  BIG_MARGIN: 3,
  /** The winner's pre-match win chance below this makes the result an upset. */
  UPSET_PROB: 0.33,
  /**
   * The "who decided it" verdict (engine/verdict.ts): win chances closer than this (10 points, e.g. 40% against 32%)
   * mean there was no real favourite, so a win by the slightly lower side is "an even match", not "an upset".
   */
  VERDICT_FAVOURITE_GAP: 0.1,
  /** A factor of the goal margin smaller than this (in goals) is not worth naming. */
  VERDICT_FACTOR_MIN: 0.08,
  /** A goalkeeper with at least this many saves is named as a decisive player. */
  VERDICT_KEEPER_SAVES: 4,
  /** An attacker who won at most this share of at least 3 duels was "held" by his markers. */
  VERDICT_HELD_SHARE: 0.3,
  /** Combined chemistry gap (attack + defense points) worth mentioning as a reason. */
  CHEMISTRY_EDGE_MIN: 0.6,
  /** Attackers-minus-defenders gap in an attacking route worth mentioning as a reason. */
  AREA_EDGE_MIN: 3,
  /** Aerial threat (attack minus the opponent's cover, in deviation points) worth calling a strength or weakness. */
  AERIAL_EDGE_MIN: 6,
  /** At most this many reasons are listed under "why did they win". */
  MAX_REASONS: 6,
} as const;

/** 1v1 penalty shootout (engine/penalty.ts), played live by both users with hidden picks. */
export const PENALTY_MODEL = {
  /** Time to choose a direction before an automatic pick is used for whoever has not committed. */
  COMMIT_MS: 15_000,
  /** Time to reveal an already-committed pick; a committed pick that is never revealed forfeits the kick. */
  REVEAL_MS: 8_000,
  /** Kicks per side before sudden death. */
  ROUNDS: 5,
  /** Chance the shot goes wide or hits the post, whatever the keeper does: base, per attack point above the anchor, bounds. */
  MISS_BASE: 0.14,
  MISS_PER_ATTACK: 0.004,
  ATTACK_ANCHOR: 70,
  MISS_MIN: 0.03,
  MISS_MAX: 0.2,
  /** When the keeper dives the right way: chance to save = base + (keeper - kicker) * per point, bounded. */
  SAVE_BASE: 0.55,
  SAVE_PER_POINT: 0.01,
  SAVE_MIN: 0.3,
  SAVE_MAX: 0.8,
} as const;

/** Team chemistry in the 1v1 duel: small, capped bonuses to team attack/defense (in rating points). */
export const CHEMISTRY_MODEL = {
  /** Two players of the same nation in the same unit (defence: GK/back line/CDM; attack: midfield and forwards). */
  NATION_LINK_BONUS: 0.35,
  NATION_UNIT_CAP: 1.4,
  /**
   * Two players of the same club in the same unit. Worth more than a national-team link: clubmates train together every
   * day, a national side only meets for a few weeks. A pair from the same club AND the same nation gets both.
   */
  CLUB_LINK_BONUS: 0.5,
  CLUB_UNIT_CAP: 1.6,
  /** Bound on what the nation and club links of one unit can add together. */
  LINK_UNIT_CAP: 2,
  /** A line whose players are within this many effective-rating points of each other plays as a unit. */
  COHESIVE_MAX_SPREAD: 4,
  COHESIVE_BONUS: 0.4,
  /** A line with a gap this big between its best and weakest player has a spot to attack. */
  UNEVEN_MIN_SPREAD: 9,
  UNEVEN_PENALTY: -0.5,
  /** Bounds on the total chemistry change to attack or to defense (was 2.5 before club links existed). */
  TOTAL_CAP: 3,
} as const;

/** How long the live match broadcast spends on one match minute (90 minutes then take about 18 seconds). */
export const LIVE_MATCH_MS_PER_MINUTE = 150;

/**
 * Playback speeds of the live broadcast, as a multiplier on every duration (pauses, passes, scenes).
 * 1x is deliberately slow so every pass and every scene can be followed; 2x is nearly twice as fast, 3x
 * about three times as fast (measured over 60 simulated matches: the frames add up to about 185, 103 and 64 seconds).
 */
export type LiveSpeed = 1 | 2 | 3;
export const LIVE_SPEEDS: readonly LiveSpeed[] = [1, 2, 3];
export const LIVE_SPEED_TIME_SCALE: Record<LiveSpeed, number> = { 1: 1.8, 2: 1, 3: 0.62 };

/**
 * The 1v1 broadcast has no speed choice: both players watch the same match at the "1x" pace above
 * (a duration multiplier of 1.8 / 1 = 1.8), so neither has to agree on, or fiddle with, a speed.
 */
export const DUEL_LIVE_SPEED = 1;
export const DUEL_LIVE_TIME_SCALE = LIVE_SPEED_TIME_SCALE[1] / DUEL_LIVE_SPEED;

/**
 * Pre-match tactic in the playable tournament (engine/duel.ts, optional). It shifts the team's attack
 * and defense rating by a few points before the score is drawn. Attacking raises the goals at both
 * ends (good for the better side, who turns chances into wins); defensive lowers them (good for the
 * weaker side, who needs a low-scoring game to get a draw or a penalty shootout).
 */
export const TACTIC_MODEL = {
  attacking: { attack: 6, defense: -6 },
  balanced: { attack: 0, defense: 0 },
  defensive: { attack: -6, defense: 6 },
} as const;

/**
 * The hand-played 2D match (engine/arcade.ts). The pitch is 100 x 64 units (see pitchLayout.ts); all speeds
 * are units per second, all times seconds. The match is compressed: `MATCH_SECONDS` of play stand for 90 minutes.
 */
export const ARCADE = {
  MATCH_SECONDS: 180,
  /** Fixed simulation step (the UI calls the simulation this often, whatever the screen's frame rate). */
  STEP: 1 / 30,
  KICKOFF_S: 1.4,
  GOAL_S: 2.6,
  HALFTIME_S: 2.2,
  /** A player's top speed: SPEED_BASE + (rating - 60) * SPEED_PER_RATING, clamped. */
  SPEED_BASE: 10.4,
  SPEED_PER_RATING: 0.05,
  SPEED_MIN: 9.4,
  SPEED_MAX: 12.4,
  GK_SPEED_FACTOR: 0.8,
  /** How quickly a player reaches his target velocity (units/s^2). */
  ACCEL: 42,
  /** The ball carrier is a little slower than a runner without the ball. */
  CARRY_FACTOR: 0.93,
  /** The ball sits this far in front of its carrier. */
  CARRY_DISTANCE: 1.1,
  /** Rolling ball: speed is multiplied by exp(-BALL_DRAG * dt). */
  BALL_DRAG: 0.75,
  PASS_SPEED_MIN: 24,
  PASS_SPEED_MAX: 44,
  SHOT_SPEED: 52,
  /** A player this close to a loose ball takes it. */
  CONTROL_RADIUS: 1.9,
  /** The player a pass is meant for takes it from this far (he also runs to meet it), and ignores a short stun. */
  RECEIVE_RADIUS: 3,
  /**
   * An opponent whose body is this close to a pass in flight gets one chance to cut it out: INTERCEPT_BASE plus the
   * difference between his tackling and the passer's skill (per INTERCEPT_SKILL_DIV), kept inside [MIN, MAX].
   */
  INTERCEPT_RADIUS: 2.0,
  INTERCEPT_BASE: 0.55,
  INTERCEPT_SKILL_DIV: 160,
  INTERCEPT_MIN: 0.35,
  INTERCEPT_MAX: 0.92,
  /** A team-mate with an opponent this close to the line of the pass counts as "covered" (the pass picker avoids him). */
  LANE_WIDTH: 2.6,
  LANE_PENALTY: 0.9,
  /**
   * The "contest" button: the CONTEST_PLAYERS nearest outfield team-mates (you included) plus the opponent nearest the
   * ball run at it for CONTEST_S seconds. Pressers tackle from further away and more often, and each extra presser next
   * to the carrier adds CONTEST_GANG_BONUS to every tackle chance. A loose ball or a pass in flight is also taken from
   * CONTEST_REACH_BONUS further away. After use the button needs CONTEST_COOLDOWN_S to recharge.
   */
  CONTEST_PLAYERS: 4,
  CONTEST_S: 2.6,
  CONTEST_COOLDOWN_S: 5,
  CONTEST_TACKLE_RADIUS: 3,
  CONTEST_TACKLE_COOLDOWN: 0.45,
  CONTEST_GANG_BONUS: 0.07,
  CONTEST_REACH_BONUS: 0.9,
  /** A player this close to the carrier may tackle, at most once per cooldown. */
  TACKLE_RADIUS: 2.3,
  TACKLE_COOLDOWN: 0.75,
  /** A player who lost the ball (or was just beaten) can not take it back for this long. */
  STUN_S: 0.6,
  /** Pass target search: within this cone (cosine) of the intended direction. */
  PASS_CONE_COS: 0.45,
  /**
   * How much the direction counts in picking a receiver (against how open he is): with the stick held the pass goes
   * to the team-mate you point at (PASS_AIM_WEIGHT), with the stick neutral the best-placed one in front of the
   * carrier (PASS_FACING_WEIGHT). A pass's angle error is (1 - skill/100) * PASS_ANGLE_ERROR radians at most.
   */
  PASS_AIM_WEIGHT: 6,
  PASS_FACING_WEIGHT: 2,
  PASS_ANGLE_ERROR: 0.1,
  /** Players keep at least this far from each other (they are pushed apart), so they do not pile up round the ball. */
  PERSONAL_SPACE: 2.6,
  /** The second player of a team goes for the ball only when it is this close to him. */
  SECOND_CHASER_RANGE: 12,
  /** Shot aim: the joystick's vertical push moves the aim point this many units off the goal's centre at most. */
  AIM_RANGE: 6,
  /** A shot's angle error: SHOT_SPREAD_SKILL * (1 - skill/100) + SHOT_SPREAD_DIST * distance, times a uniform -1..1. */
  SHOT_SPREAD_SKILL: 0.42,
  SHOT_SPREAD_DIST: 0.0065,
  /** Goalkeeper: reaction delay, dive speed and reach (reach grows with his rating). */
  GK_REACTION_S: 0.22,
  GK_DIVE_SPEED: 17,
  GK_REACH_BASE: 2.5,
  GK_REACH_PER_RATING: 0.017,
  /**
   * The keeper does not know exactly where a shot will cross: he dives to the crossing point plus a random error of up
   * to GK_READ_ERROR * (105 - rating) / 30 units (that factor kept inside [0.4, 1.6]), so a weaker keeper misjudges more.
   */
  GK_READ_ERROR: 1.6,
  /**
   * A shot placed near a post is harder to reach: his reach shrinks by up to this share as the crossing point moves from
   * 2 units to 4 units off the goal's centre (the post), so a well-aimed corner shot beats a keeper who stays in the middle.
   */
  GK_CORNER_PENALTY: 0.4,
  /** A shot's chance to be blocked by a defender whose body is on its line. */
  BLOCK_CHANCE: 0.22,
  /** The computer plays your player for you while you give no input: after this long without the ball / with the ball. */
  ASSIST_IDLE_S: 0.25,
  ASSIST_IDLE_BALL_S: 1.5,
  /** Computer players think this often (seconds, with jitter). */
  AI_THINK_S: 0.3,
  AI_SHOOT_RANGE: 18,
  /** The computer's base eagerness to shoot once inside the range (added to a term that grows as he gets closer). */
  AI_SHOOT_BASE: 0.05,
  /** How far team shape follows the ball (0 = not at all) and how far attackers push up / defenders drop. */
  SHAPE_FOLLOW_X: 0.32,
  SHAPE_FOLLOW_Y: 0.14,
  SHAPE_PUSH: 8,
  /** Line shift for the pre-match tactic (units towards the opponent's goal), and the computer's pressing intensity. */
  TACTIC_LINE: { attacking: 4, balanced: 0, defensive: -4 },
} as const;

/**
 * The player's edge in the tournaments they play themselves (World Cup, Champions League): this many
 * rating points are added to the user's team attack and defence before the score is drawn, in the
 * played matches, the odds shown before them and the probability reports alike. It is a difficulty
 * setting, not a football fact: the computer's teams are the real best XIs of their squads, while a
 * drafted XI is a handful of picks, and without an edge a normal XI went home early too often.
 * 1v1 never uses it (both sides must stay equal).
 */
export const USER_EDGE = 3;

export type Tactic = keyof typeof TACTIC_MODEL;
export const TACTICS: Tactic[] = ["attacking", "balanced", "defensive"];

/**
 * Individual player abilities (engine/traits.ts). Heights are real-world approximations from the author's own
 * knowledge for about 190 well-known players (src/data/playerTraits.json); everybody else counts as the average
 * height of his position, so no ability is invented for an unknown player. Abilities are stored as deviations
 * from that position norm, so a team of "normal" players gets exactly zero adjustment.
 */
export const TRAIT_MODEL = {
  /** Average height (cm) of a professional at each position; a player is "tall" relative to this. */
  NORM_HEIGHT: { GK: 190, CB: 187, RB: 178, LB: 178, CDM: 181, CM: 179, CAM: 177, RW: 176, LW: 176, ST: 183 },
  /** Aerial points per cm above the position norm, the cap, and the bonus of the "aerial" tag. */
  AERIAL_PER_CM: 2,
  AERIAL_CAP: 30,
  AERIAL_TAG: 12,
  /** Deviation points given by the "pace" / "finisher" tags. */
  PACE_TAG: 15,
  FINISHER_TAG: 15,
  STOPPER_TAG: 12,
  /** Goalkeeper save rate (share of shots on target saved): base at gk 75, per gk point, the "stopper" tag, bounds. */
  SAVE_BASE: 0.69,
  SAVE_PER_GK: 0.0035,
  SAVE_STOPPER_TAG: 0.025,
  SAVE_MIN: 0.55,
  SAVE_MAX: 0.78,
  /** How much one deviation point moves a team's attack/defence (rating points), and the cap per side. */
  FINISH_ATTACK: 0.18,
  PACE_ATTACK: 0.12,
  AERIAL_ATTACK: 0.08,
  PACE_DEFENSE: 0.1,
  AERIAL_DEFENSE: 0.08,
  KEEPER_DEFENSE: 0.05,
  TEAM_CAP: 2.5,
  /** Weights of a position in the team's aerial attack (corners, crosses) and aerial defence. */
  AERIAL_ATTACK_WEIGHTS: { GK: 0, CB: 0.9, RB: 0.15, LB: 0.15, CDM: 0.3, CM: 0.3, CAM: 0.25, RW: 0.25, LW: 0.25, ST: 1 },
  AERIAL_DEFENSE_WEIGHTS: { GK: 0.7, CB: 1, RB: 0.3, LB: 0.3, CDM: 0.4, CM: 0.2, CAM: 0.1, RW: 0.1, LW: 0.1, ST: 0.15 },
} as const;

/**
 * How a goal is scored (descriptive, built around the score the match model already drew). Real figures (Premier
 * League / Opta, via premierleague.com and theanalyst.com): about 24-27% of non-penalty goals come from set pieces,
 * corners produce 10-14% of all goals, and headers are about 16% of all goals. A corner header is therefore
 * modelled at ~9% of goals and an open-play (cross) header at ~7%, together ~16%.
 */
export const SET_PIECE_MODEL = {
  CORNER_HEADER_SHARE: 0.09,
  CROSS_HEADER_SHARE: 0.07,
  /** The shares are scaled by 1 + (attacking aerial - opposing aerial defence) * this, within [MIN, MAX] of the base. */
  SHARE_PER_AERIAL_POINT: 0.04,
  SHARE_MIN_FACTOR: 0.4,
  SHARE_MAX_FACTOR: 2.2,
  /** Header scorers are picked by position (strikers and centre-backs first) times exp(aerial / this). */
  AERIAL_SCALE: 20,
  HEADER_POSITION_WEIGHTS: { GK: 0, CB: 0.9, RB: 0.2, LB: 0.2, CDM: 0.35, CM: 0.35, CAM: 0.3, RW: 0.25, LW: 0.25, ST: 1 },
  /** Open-play scorers: exp(finishing / this) and (1 + pace / this) multiply the usual attack weight. */
  FINISH_SCALE: 40,
  PACE_SCALE: 100,
} as const;

/**
 * Cards. Two yellows to one player is a red (he leaves and his team plays short); a small chance of a straight red.
 * A red card changes the match model: from the minute it is shown, the team that is a man down loses
 * RED_OWN_LOSS of its expected goals and the other gains RED_OPP_GAIN, scaled by the share of the match left.
 */
export const DISCIPLINE_MODEL = {
  MAX_YELLOWS: 4,
  /** Chance per team that a player is sent off with a straight red. */
  STRAIGHT_RED_CHANCE: 0.01,
  /** A player who is already booked is this many times as likely (< 1: he plays more carefully) to be the next one booked. */
  REPEAT_WEIGHT: 0.3,
  RED_OWN_LOSS: 0.3,
  RED_OPP_GAIN: 0.25,
  MATCH_MINUTES: 90,
  /** Match rating points a sent-off player loses. */
  RED_RATING_PENALTY: 1.2,
} as const;

/**
 * Individual duels (engine/lanes.ts). Each attacker is matched against the defenders who mark him (a winger against the
 * opposite full-back, a striker against the centre-backs, an attacking midfielder against the holding midfielders). A
 * duel is won with probability `1 / (1 + exp(-(attacker skill - marker skill) / SCALE))`. Skills are the player's attack
 * or defence rating plus the bonuses below for his tags. A lane only counts for how far it is from what the team-level
 * ratings alone would predict (the team model already prices average quality), so this layer redistributes strength
 * between lanes (a star against a weak full-back) and adds what tags bring (a dribbler against a marker who cannot
 * stay with him), instead of counting quality twice.
 */
export const LANE_MODEL = {
  SCALE: 14,
  /** Rating points added to the team's attack when one lane is won outright instead of being a coin flip, per unit of lane weight. */
  K: 7,
  /** Bounds on the whole lane adjustment of one team (rating points). */
  CAP: 3.5,
  /** Attacker bonuses (skill points). */
  DRIBBLER: 9,
  PACE_ATT: 4,
  FINISHER_ST: 3,
  CREATOR_MID: 6,
  /** Marker bonuses. */
  LOCKDOWN: 9,
  PACE_DEF: 3,
  BALLWINNER: 8,
  FINISHER_OTHER: 2,
  /** Share of an attacker's duel strength that comes from his supporters rather than from himself. */
  SUPPORT_SHARE: 0.3,
  /** Link bonuses for a supporter (skill points): a creator, the same nation, and a clash of two ball-dominant stars. */
  LINK_CREATOR: 6,
  LINK_SAME_NATION: 2.5,
  LINK_ALPHA_CLASH: 5,
  /**
   * Who covers an attacker in each slot, as shares of the cover (opposing positions; a position with several players
   * splits its share). A winger is met by the full-back on the other flank (his own right is the opponent's left) with
   * the holding midfielder and a centre-back closing in; a striker by the centre-backs with the holding midfielder.
   */
  MARKERS: {
    RW: { LB: 0.5, CDM: 0.2, CB: 0.2, CM: 0.1 },
    LW: { RB: 0.5, CDM: 0.2, CB: 0.2, CM: 0.1 },
    ST: { CB: 0.6, CDM: 0.25, CM: 0.15 },
    CAM: { CDM: 0.4, CM: 0.3, CB: 0.3 },
    CM: { CM: 0.4, CDM: 0.3, CAM: 0.1, CB: 0.2 },
  },
  /** Who helps an attacker in each slot (own team-mates), as shares of the help. */
  SUPPORT: {
    RW: { RB: 0.25, CM: 0.25, CAM: 0.2, ST: 0.2, CDM: 0.1 },
    LW: { LB: 0.25, CM: 0.25, CAM: 0.2, ST: 0.2, CDM: 0.1 },
    ST: { CAM: 0.3, CM: 0.2, RW: 0.2, LW: 0.2, CDM: 0.1 },
    CAM: { ST: 0.25, CM: 0.2, RW: 0.15, LW: 0.15, CDM: 0.15, RB: 0.05, LB: 0.05 },
    CM: { CDM: 0.25, CAM: 0.2, CM: 0.2, RW: 0.1, LW: 0.1, ST: 0.1, RB: 0.025, LB: 0.025 },
  },
  /** How much each attacking position counts, and which lane it plays in. */
  WEIGHT: { ST: 1, RW: 0.9, LW: 0.9, CAM: 0.8, CM: 0.5 },
  /** Duels attempted per lane in a match (descriptive stats): attempts ~ base + weight * perWeight. */
  ATTEMPTS_BASE: 2,
  ATTEMPTS_PER_WEIGHT: 4,
} as const;

/**
 * Style fit and character (engine/chemistry.ts). "Alpha" players (Yamal, Mbappé, Vinícius ...) want the ball to feet and
 * the same space: two of them in neighbouring attacking slots get in each other's way, which costs the team attack and
 * is worse for both of them. This is a style overlap, not a statement about any two people. A player tagged `leader`
 * (captain-type: organises and calms the team) halves the clash and adds a little to attack and defence; a creator next
 * to an alpha feeds him and lifts the pair a little. Two alphas who play together (the same club or the same national
 * team, `playTogether` in engine/traits.ts) never clash, in this model or in the duels' supporter links.
 */
export const STYLE_MODEL = {
  /** Attack points lost per clashing pair of alphas in neighbouring slots (opposite wings count half). */
  CLASH_PENALTY: 0.6,
  CLASH_OPPOSITE_WING: 0.5,
  CLASH_LEADER_RELIEF: 0.5,
  /** Attack points gained per alpha with a creator beside him (a creator in CM/CAM/ST/wing). */
  CREATOR_SYNERGY: 0.3,
  /** Leaders: first one, then each further one (attack and defence each). */
  LEADER_FIRST: 0.4,
  LEADER_NEXT: 0.15,
  LEADER_CAP: 0.7,
} as const;

/** A dribbler who finishes an open-play goal on his own: the chance that such a goal is a solo run. */
export const SOLO_GOAL_CHANCE = 0.3;

/** How much likelier a `hothead` is to be booked than a normal player in his position. */
export const HOTHEAD_CARD_FACTOR = 2.2;
