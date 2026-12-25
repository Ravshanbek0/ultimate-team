import worldCupPlayers from "../data/players.json";
import clubPlayers from "../data/ucl/players.json";
import type { Player } from "./types";

/**
 * Everyone who can be bought in a 1v1 auction: the World Cup players plus the Champions League players who are not
 * already among them. The same person has one record in each data set (different ids, the same rating), so a person
 * counts once: a Champions League player is dropped when a World Cup player has the same normalised name and nation
 * (a goalkeeper is never matched with an outfield player of the same name: Alisson Santos is not Alisson Becker).
 * The World Cup record wins, so a person keeps his national-team position and his club (`Player.club`).
 */
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const isKeeper = (p: Player) => p.positions[0] === "GK";

export function mergePlayerPools(primary: Player[], extra: Player[]): Player[] {
  const known = new Map<string, Player[]>();
  for (const p of primary) {
    const key = `${norm(p.name)}|${p.nation}`;
    known.set(key, [...(known.get(key) ?? []), p]);
  }
  const added = extra.filter((p) => !(known.get(`${norm(p.name)}|${p.nation}`) ?? []).some((q) => isKeeper(q) === isKeeper(p)));
  return [...primary, ...added];
}

export const DUEL_PLAYERS: Player[] = mergePlayerPools(worldCupPlayers as Player[], clubPlayers as Player[]);
export const DUEL_PLAYERS_BY_ID: Map<string, Player> = new Map(DUEL_PLAYERS.map((p) => [p.id, p]));
