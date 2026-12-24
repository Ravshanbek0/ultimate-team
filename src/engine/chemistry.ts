import type { Position, PositionLine } from "./types";
import { effectiveRating, type TeamStrength, type XIEntry } from "./strength";
import { CHEMISTRY_MODEL, POSITION_LINES } from "./config";

/**
 * Team chemistry for the 1v1 duel: a small, capped adjustment to a team's attack and defense for how
 * well its eleven fit together. Two things are counted, both from data every player has:
 *  - nation links: players from the same national team in the same unit (defence unit: goalkeeper,
 *    back line, defensive midfield; attack unit: central/attacking midfield and forwards);
 *  - line cohesion: a line whose players are all about equally good plays as a unit, while a line
 *    with a big gap between best and weakest has a soft spot the opponent can attack.
 * It is deliberately small (at most +-2 rating points) so quality of players still decides most matches.
 */

const DEFENSE_UNIT: Position[] = ["GK", "RB", "CB", "LB", "CDM"];
const ATTACK_UNIT: Position[] = ["CM", "CAM", "RW", "LW", "ST"];
const COHESION_LINES: PositionLine[] = ["DEF", "MID", "FWD"];

export interface NationLink {
  nation: string;
  unit: "defense" | "attack";
  names: string[];
}

export interface CohesionNote {
  line: PositionLine;
  spread: number;
  kind: "cohesive" | "uneven";
}

export interface Chemistry {
  attackBonus: number;
  defenseBonus: number;
  nationLinks: NationLink[];
  cohesion: CohesionNote[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const cap = (n: number) => Math.max(-CHEMISTRY_MODEL.TOTAL_CAP, Math.min(CHEMISTRY_MODEL.TOTAL_CAP, n));

export function computeChemistry(xi: XIEntry[]): Chemistry {
  const m = CHEMISTRY_MODEL;
  const nationLinks: NationLink[] = [];
  const unitLinks = { defense: 0, attack: 0 };

  for (const [unit, positions] of [
    ["defense", DEFENSE_UNIT],
    ["attack", ATTACK_UNIT],
  ] as const) {
    const byNation = new Map<string, string[]>();
    for (const { slot, player } of xi) {
      if (!positions.includes(slot.position)) continue;
      byNation.set(player.nation, [...(byNation.get(player.nation) ?? []), player.name]);
    }
    for (const [nation, names] of byNation) {
      if (names.length < 2) continue;
      nationLinks.push({ nation, unit, names });
      unitLinks[unit] += names.length - 1;
    }
  }

  let attackBonus = Math.min(m.NATION_UNIT_CAP, unitLinks.attack * m.NATION_LINK_BONUS);
  let defenseBonus = Math.min(m.NATION_UNIT_CAP, unitLinks.defense * m.NATION_LINK_BONUS);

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

  return { attackBonus: round2(cap(attackBonus)), defenseBonus: round2(cap(defenseBonus)), nationLinks, cohesion };
}

export function applyChemistry(strength: TeamStrength, chemistry: Chemistry): TeamStrength {
  return {
    ...strength,
    attack: strength.attack + chemistry.attackBonus,
    defense: strength.defense + chemistry.defenseBonus,
  };
}
