# WC squad scrapers

One-shot scripts that pull WC 2026 player data from Wikipedia +
Transfermarkt + Sofifa and merge into a JSON seed used by
`src/data/players.ts`.

## Order of operations

1. **Wikipedia** → 35-provisional roster lists (names, DOB, club,
   primary position).
2. **Transfermarkt** → cross-reference for sub-positions, market
   value, club affiliation.
3. **Sofifa** → 6-stat ratings + multi-position eligibility.
4. **Merge** → cross-references all three and writes
   `src/data/wc26-provisional.json` + a diagnostic report at
   `data-raw/merge-report.json`.

## Run

```bash
# Add cheerio if not already present
npm install

# All phases end-to-end
npm run scrape:wc-squads

# Or one phase at a time
npx tsx scripts/scrape/wikipedia.ts
npx tsx scripts/scrape/transfermarkt.ts
npx tsx scripts/scrape/sofifa.ts
npx tsx scripts/scrape/merge.ts

# Useful flags
npx tsx scripts/scrape-wc-squads.ts --skip-sofifa
npx tsx scripts/scrape-wc-squads.ts --merge-only
```

## When to re-run

| Phase | Cadence |
|---|---|
| Wikipedia + Transfermarkt | Every 2–3 days during May 7–14 (provisional announcements) |
| Sofifa | Once early-May (FIFA-game patch) + once on June 4 (final 26-list) |
| Merge | After every Wikipedia/TM run |

After June 4 the 26-final lists drop. Re-run the full pipeline,
then run `scripts/sync-roster.ts` to diff against the prior seed.

## Data sources & rate limits

- **Wikipedia** — single page (`/wiki/2026_FIFA_World_Cup_squads`),
  one fetch, no per-team requests. Rate-limit-friendly.
- **Transfermarkt** — one fetch per nation (~48). Self-throttled
  to ≤20 req/min via 3s sleeps. `User-Agent` header required.
- **Sofifa** — one fetch per nation team page + one per player
  (~1,250–1,680 fetches). Same throttle. Run overnight or in
  background when you can.

## Output schema

`src/data/wc26-provisional.json` is an array of `MergedPlayer`
records compatible with `Player` from `src/types`:

```ts
{
  id: "wc-fwd-3",                    // <rank-prefix>-<position>-<seq>
  name: "Vinícius Júnior",
  shortName: "Vinícius Jr",
  nationality: "Brazil",
  nationalityCode: "BR",
  position: "FWD",
  subPosition: "LW",
  positions: ["FWD", "MID"],         // omitted when single-role
  rank: "world-class",
  rating: 92,
  stats: { pace: 95, shooting: 82, passing: 75, dribbling: 94, defending: 28, physical: 68 },
  club: "Real Madrid",
  dateOfBirth: "2000-07-12",
  jerseyNumber: 7
}
```

## Editing the nation list

`scripts/scrape/common.ts:WC_2026_NATIONS` ships with 8 nations as
anchors so the pipeline runs end-to-end during dev. The remaining
40 (TBD-confirmed CONCACAF/CONMEBOL/AFC slots etc.) need their
Wikipedia section names + Transfermarkt + Sofifa team-id fields
populated before launch. This is a 30-min one-time pass once the
final qualifier round completes.
