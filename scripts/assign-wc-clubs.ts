/**
 * Writes `club` onto the World Cup players (src/data/players.json) so teammates at the same club get a chemistry link
 * (engine/chemistry.ts). Two sources, nothing invented:
 *  1. a World Cup player who is also in the Champions League data (same normalised name and nation, and not a goalkeeper
 *     matched with an outfield player of the same name) gets that UCL club (the clubs come from the English Wikipedia
 *     squad tables read in December 2026, see scripts/ucl-source.ts);
 *  2. EXTRA_CLUBS below: players of clubs outside the Champions League data, written by the author from football
 *     knowledge up to about mid-2026 and NOT individually verified. A player whose club is uncertain is left out on
 *     purpose (Salah, Robertson, Emiliano Martinez): no club means no link, never a guessed one.
 * Run: npm run assign-wc-clubs   (re-runnable; it rewrites every `club` from scratch)
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { Player } from "../src/engine/types.ts";

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");

/** "name|nation" -> club id, for players whose club is not one of the 36 Champions League clubs. */
const EXTRA_CLUBS: Record<string, string> = {
  "Lionel Messi|ARG": "inter-miami",
  "Moisés Caicedo|ECU": "chelsea",
  "Son Heung-min|KOR": "lafc",
  "Cristiano Ronaldo|POR": "al-nassr",
  "Christian Pulisic|USA": "ac-milan",
  "Mike Maignan|FRA": "ac-milan",
  "Micky van de Ven|NED": "tottenham",
  "Unai Simón|ESP": "athletic-club",
  "Jordan Pickford|ENG": "everton",
};

const wc = JSON.parse(readFileSync("src/data/players.json", "utf8")) as Player[];
const ucl = JSON.parse(readFileSync("src/data/ucl/players.json", "utf8")) as Player[];
const uclByKey = new Map<string, Player>();
for (const p of ucl) uclByKey.set(`${norm(p.name)}|${p.nation}`, p);
const extra = new Map(Object.entries(EXTRA_CLUBS).map(([k, v]) => [`${norm(k.split("|")[0])}|${k.split("|")[1]}`, v]));

let fromUcl = 0;
let fromExtra = 0;
const used = new Set<string>();
for (const p of wc) {
  delete p.club;
  const key = `${norm(p.name)}|${p.nation}`;
  const match = uclByKey.get(key);
  const sameKind = match ? (match.positions[0] === "GK") === (p.positions[0] === "GK") : false;
  if (match?.club && sameKind) {
    p.club = match.club;
    fromUcl++;
  } else if (extra.has(key)) {
    p.club = extra.get(key);
    used.add(key);
    fromExtra++;
  }
}
for (const key of extra.keys()) if (!used.has(key)) throw new Error(`EXTRA_CLUBS entry matches no World Cup player: ${key}`);

writeFileSync("src/data/players.json", `${JSON.stringify(wc, null, 2)}\n`);
console.log(`World Cup clubs: ${fromUcl} from the Champions League data, ${fromExtra} from EXTRA_CLUBS, ${wc.length - fromUcl - fromExtra} without a club (of ${wc.length})`);
