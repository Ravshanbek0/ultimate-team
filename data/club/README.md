# Club-league data: hand-filled files

These three files feed `scripts/build-ratings.ts` (Problem 0 of the club-data task series).
They start empty on purpose -- per this project's data-honesty rule, nothing here is ever
auto-generated or guessed. Fill them in by hand.

## legends.json

Retired/legendary club players the API-Football pull can't cover. Never auto-generate their
`ovr`/`price` -- fill them in yourself, the same way `src/data/players.json`'s historical
entries were hand-estimated. Array of:

```jsonc
// Example only -- not a real entry. Remove this comment block before adding real ones
// (this file must stay valid JSON, which doesn't support comments).
[
  {
    "id": "legend-zidane",
    "name": "Zinedine Zidane",
    "position": "Midfielder", // one of: Attacker | Midfielder | Defender | Goalkeeper
    "ovr": 92,
    "price": 85,
    "era": "1998-2006"
  }
]
```

## overrides.json

Per-player override, keyed by the `id` build-ratings.ts assigns (`club-<api-football-player-id>`).
Use when the formula-derived `ovr`/`price` is clearly wrong for a specific, well-documented
reason (see CLAUDE.md's Lamine Yamal `priceM` note for the kind of justification this needs).

```jsonc
{
  "club-12345": { "ovrOverride": 88 },
  "club-67890": { "priceOverride": 120 }
}
```

## positionOverrides.json

API-Football only gives the broad Attacker/Midfielder/Defender/Goalkeeper group. If the app
needs a detailed position (ST, RW, CB, CDM, ...) for a specific player, add it here -- never
guessed by the build script. Keyed by the same `club-<id>` id:

```jsonc
{
  "club-12345": "ST",
  "club-67890": "CDM"
}
```
