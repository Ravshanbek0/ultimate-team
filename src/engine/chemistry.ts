import type { Position, PositionLine } from "./types";
import { effectiveRating, type TeamStrength, type XIEntry } from "./strength";
import { CHEMISTRY_MODEL, POSITION_LINES, STYLE_MODEL } from "./config";
import { playTogether, traitsOf } from "./traits";

/**
 * Team chemistry for the 1v1 duel: a small, capped adjustment to a team's attack and defense for how
 * well its eleven fit together. Three things are counted:
 *  - nation links: players from the same national team in the same unit (defence unit: goalkeeper,
 *    back line, defensive midfield; attack unit: central/attacking midfield and forwards);
 *  - club links: players of the same club in the same unit, worth more than a nation link (clubmates play
 *    together every week). Only players whose club is known can link (`Player.club` is optional);
 *  - line cohesion: a line whose players are all about equally good plays as a unit, while a line
 *    with a big gap between best and weakest has a soft spot the opponent can attack.
 * It is deliberately small (at most +-3 rating points) so quality of players still decides most matches.
 */

const DEFENSE_UNIT: Position[] = ["GK", "RB", "CB", "LB", "CDM"];
const ATTACK_UNIT: Position[] = ["CM", "CAM", "RW", "LW", "ST"];
const COHESION_LINES: PositionLine[] = ["DEF", "MID", "FWD"];

export interface NationLink {
  nation: string;
  unit: "defense" | "attack";
  names: string[];
}

export interface ClubLink {
  club: string;
  unit: "defense" | "attack";
  names: string[];
}

export interface CohesionNote {
  line: PositionLine;
  spread: number;
  kind: "cohesive" | "uneven";
}

/** Two ball-dominant stars in neighbouring attacking slots who get in each other's way. */
export interface StyleClash {
  a: string;
  b: string;
  /** Attack points lost (positive number). */
  penalty: number;
  /** A leader in the team halved it. */
  relieved: boolean;
}

/** A creator playing next to a ball-dominant star and feeding him. */
export interface StyleSynergy {
  star: string;
  creator: string;
  bonus: number;
}

export interface Chemistry {
  attackBonus: number;
  defenseBonus: number;
  nationLinks: NationLink[];
  /** Clubmates in the same unit; what they added is part of attackBonus/defenseBonus (see `linkBonus`). */
  clubLinks: ClubLink[];
  cohesion: CohesionNote[];
  clashes: StyleClash[];
  synergies: StyleSynergy[];
  /** Captain-type players in the XI (names), and what they add to attack and to defence. */
  leaders: string[];
  leaderBonus: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const cap = (n: number) => Math.max(-CHEMISTRY_MODEL.TOTAL_CAP, Math.min(CHEMISTRY_MODEL.TOTAL_CAP, n));

const FRONT: Position[] = ["RW", "LW", "ST", "CAM"];

/** How much two attacking slots overlap: neighbours fully, the two wings half, two strikers fully. */
function overlap(a: Position, b: Position): number {
  if ((a === "RW" && b === "LW") || (a === "LW" && b === "RW")) return STYLE_MODEL.CLASH_OPPOSITE_WING;
  return 1;
}

/** Style fit and character: alpha clashes, creators who feed them, and leaders. */
function styleTerms(xi: XIEntry[]) {
  const m = STYLE_MODEL;
  const traits = new Map(xi.map((e) => [e.player.id, traitsOf(e.player)]));
  const leaders = xi.filter((e) => traits.get(e.player.id)!.leader);
  const outfieldLeader = leaders.some((e) => e.slot.position !== "GK");
  const alphas = xi.filter((e) => FRONT.includes(e.slot.position) && traits.get(e.player.id)!.alpha);
  const clashes: StyleClash[] = [];
  for (let i = 0; i < alphas.length; i++) {
    for (let j = i + 1; j < alphas.length; j++) {
      // clubmates and compatriots have played together: no clash between them
      if (playTogether(alphas[i].player, alphas[j].player)) continue;
      const relieved = outfieldLeader;
      const penalty = round2(m.CLASH_PENALTY * overlap(alphas[i].slot.position, alphas[j].slot.position) * (relieved ? 1 - m.CLASH_LEADER_RELIEF : 1));
      clashes.push({ a: alphas[i].player.name, b: alphas[j].player.name, penalty, relieved });
    }
  }
  const creators = xi.filter((e) => ["CM", "CAM", "ST", "RW", "LW"].includes(e.slot.position) && traits.get(e.player.id)!.creator);
  const synergies: StyleSynergy[] = [];
  for (const star of alphas) {
    const mate = creators.find((c) => c.player.id !== star.player.id);
    if (mate) synergies.push({ star: star.player.name, creator: mate.player.name, bonus: m.CREATOR_SYNERGY });
  }
  const leaderBonus = round2(Math.min(m.LEADER_CAP, leaders.length === 0 ? 0 : m.LEADER_FIRST + (leaders.length - 1) * m.LEADER_NEXT));
  const attack = synergies.reduce((s, x) => s + x.bonus, 0) - clashes.reduce((s, x) => s + x.penalty, 0);
  return { clashes, synergies, leaders: leaders.map((e) => e.player.name), leaderBonus, attack };
}

/** What the nation and club links of one unit add together (each capped on its own, then both together). */
function linkBonus(nationLinks: number, clubLinks: number): number {
  const m = CHEMISTRY_MODEL;
  return Math.min(
    m.LINK_UNIT_CAP,
    Math.min(m.NATION_UNIT_CAP, nationLinks * m.NATION_LINK_BONUS) + Math.min(m.CLUB_UNIT_CAP, clubLinks * m.CLUB_LINK_BONUS),
  );
}

export function computeChemistry(xi: XIEntry[]): Chemistry {
  const m = CHEMISTRY_MODEL;
  const nationLinks: NationLink[] = [];
  const clubLinks: ClubLink[] = [];
  const unitNation = { defense: 0, attack: 0 };
  const unitClub = { defense: 0, attack: 0 };

  for (const [unit, positions] of [
    ["defense", DEFENSE_UNIT],
    ["attack", ATTACK_UNIT],
  ] as const) {
    const byNation = new Map<string, string[]>();
    const byClub = new Map<string, string[]>();
    for (const { slot, player } of xi) {
      if (!positions.includes(slot.position)) continue;
      byNation.set(player.nation, [...(byNation.get(player.nation) ?? []), player.name]);
      if (player.club) byClub.set(player.club, [...(byClub.get(player.club) ?? []), player.name]);
    }
    for (const [nation, names] of byNation) {
      if (names.length < 2) continue;
      nationLinks.push({ nation, unit, names });
      unitNation[unit] += names.length - 1;
    }
    for (const [club, names] of byClub) {
      if (names.length < 2) continue;
      clubLinks.push({ club, unit, names });
      unitClub[unit] += names.length - 1;
    }
  }

  let attackBonus = linkBonus(unitNation.attack, unitClub.attack);
  let defenseBonus = linkBonus(unitNation.defense, unitClub.defense);

  const cohesion: CohesionNote[] = [];
  for (const line of COHESION_LINES) {
    const values = xi.filter(({ slot }) => POSITION_LINES[slot.position] === line).map(({ slot, player }) => effectiveRating(player, slot.position));
    if (values.length < 2) continue;
    const spread = Math.max(...values) - Math.min(...values);
    let delta = 0;
    if (spread <= m.COHESIVE_MAX_SPREAD) {
      delta = m.COHESIVE_BONUS;
      cohesion.push({ line, spread: round2(spread), kind: "cohesive" });
    } else if (spread >= m.UNEVEN_MIN_SPREAD) {
      delta = m.UNEVEN_PENALTY;
      cohesion.push({ line, spread: round2(spread), kind: "uneven" });
    }
    if (line === "DEF") defenseBonus += delta;
    else if (line === "FWD") attackBonus += delta;
    else {
      attackBonus += delta / 2;
      defenseBonus += delta / 2;
    }
  }

  const style = styleTerms(xi);
  attackBonus += style.attack + style.leaderBonus;
  defenseBonus += style.leaderBonus;

  return {
    attackBonus: round2(cap(attackBonus)),
    defenseBonus: round2(cap(defenseBonus)),
    nationLinks,
    clubLinks,
    cohesion,
    clashes: style.clashes,
    synergies: style.synergies,
    leaders: style.leaders,
    leaderBonus: style.leaderBonus,
  };
}

export function applyChemistry(strength: TeamStrength, chemistry: Chemistry): TeamStrength {
  return {
    ...strength,
    attack: strength.attack + chemistry.attackBonus,
    defense: strength.defense + chemistry.defenseBonus,
  };
}
