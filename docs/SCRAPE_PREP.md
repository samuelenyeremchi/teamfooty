# Scrape prep runbook — pre-WC data pipeline

Operator-facing checklist for getting the WC 2026 data into the
codebase. Everything here runs from your laptop / staging machine,
not in production. Output writes to JSON seed files under
`src/data/` which the Next.js app loads at runtime.

---

## TL;DR — order of operations

```
1. npm install                                   # pick up cheerio
2. Fill 40 missing nations in WC_2026_NATIONS    # 30-min one-time edit
3. npm run scrape:wc-squads                      # Wikipedia + TM + Sofifa → seed
4. Verify wc26-provisional.json populated        # sanity-check ~1,250 players
5. npx tsx scripts/build-api-football-id-map.ts  # writes apiFootballId per player
6. npx tsx scripts/build-fbref-fixture-map.ts    # writes fbref-fixture-map.json
7. Apply migration 056_practice_tournament.sql   # in Supabase SQL editor
8. INSERT practice_runs row                      # see SQL snippet below
9. Set Vercel env vars                           # API_FOOTBALL_KEY etc.
10. POST /api/admin/spawn-bots                    # seed leaderboard
11. (June 4) POST /api/admin/reset-for-wc         # wipe practice → live
```

Each step's details below.

---

## 0. Prereqs

### Local environment

```bash
cd teamfooty
npm install      # picks up cheerio (devDep)
```

### Required env vars

Save in `.env.local` for local scraping; mirror to Vercel before WC kickoff.

| Var | Used by | When |
|---|---|---|
| `API_FOOTBALL_KEY` | `build-api-football-id-map.ts`, `build-fbref-fixture-map.ts`, runtime `ApiFootballProvider` | From scrape time onward; live until WC ends |
| `CRON_SECRET` | `/api/cron/practice-tournament`, `/api/cron/fbref-sync`, existing `/api/scoring` | Runtime only |
| `ADMIN_SECRET` | `/api/admin/spawn-bots`, `/api/admin/reset-for-wc` | Runtime only |

The free tier of API-Football is enough for the build scripts (~150
calls total). Pay for Pro (`$25/mo`) only when ready to enable live
match-data scoring during WC — see `step 9` below.

---

## 1. Fill `WC_2026_NATIONS` (one-time, 30 min)

`scripts/scrape/common.ts` ships with **8 anchor nations** so the
pipeline runs end-to-end during dev:

```ts
BR · AR · FR · ES · GB · DE · PT · NL
```

The remaining **40 nations** need their meta filled in once the
final WC qualifying brackets resolve. Per nation you need:

| Field | Where to find it |
|---|---|
| `code` (ISO α-2) | Standard list — e.g. `MA` for Morocco |
| `fifaTLA` | FIFA's 3-letter — e.g. `MAR` for Morocco |
| `name` | Display name — e.g. `Morocco` |
| `wikipediaSection` | Section anchor on `2026_FIFA_World_Cup_squads` — usually identical to `name` |
| `transfermarktId` | Transfermarkt's national-team URL: `https://www.transfermarkt.com/marokko/startseite/verein/3454` → `3454` |
| `sofifaId` | Sofifa's national-team URL: `https://sofifa.com/team/111139/morocco` → `111139` |

Append entries directly to the `WC_2026_NATIONS` array in
`scripts/scrape/common.ts`.

> **Optional but helpful**: also add `apiFootballTeamId` per nation
> (extend the `NationMeta` interface). API-Football's WC team ids
> are required by `build-api-football-id-map.ts`. Find them via
> `GET /teams?league=1&season=2026` — that endpoint returns all 48
> WC team ids.

---

## 2. Run squad scrapers (May 7–14)

```bash
npm run scrape:wc-squads
```

This invokes three phases in sequence:

1. **Wikipedia** (`/wiki/2026_FIFA_World_Cup_squads`) — 1 page, all
   48 nations' provisional rosters with names + DOB + club.
2. **Transfermarkt** (per-nation team pages) — 48 fetches, 3s
   throttle = ~2.5 min. Sub-positions + market value cross-ref.
3. **Sofifa** (per-nation + per-player) — 48 + ~1,250 fetches at
   3s throttle = ~1 hour. 6-stat ratings + multi-position eligibility.

Each phase writes intermediate JSON to `data-raw/`:

```
data-raw/wikipedia-squads.json
data-raw/transfermarkt-squads.json
data-raw/sofifa-players.json
data-raw/merge-report.json
```

The merger then combines them into `src/data/wc26-provisional.json`,
which `players.ts` reads at runtime.

### Re-run cadence

- **First pass**: Once early in the May 7–14 announcement window.
  Many nations will not have announced yet; the merge-report flags
  them as `scraped: false`. That's expected.
- **Daily passes**: Re-run nightly through May 14. Each pass picks
  up newly-announced nations.
- **Final 26-list pass**: Run again on **June 4** when 26-final
  lists drop. This replaces the 35-provisional seed.

### Skipping phases

```bash
# Wiki only (e.g. checking for new announcements)
npm run scrape:wc-squads -- --skip-transfermarkt --skip-sofifa

# Re-merge from existing intermediates without re-fetching
npm run scrape:wc-squads -- --merge-only
```

### Validating output

```bash
# Player count by rank
jq '.[].rank' src/data/wc26-provisional.json | sort | uniq -c

# Players for a specific nation
jq '.[] | select(.nationalityCode=="BR") | {name, position, rating}' src/data/wc26-provisional.json

# Check merge-report for unmatched rows
cat data-raw/merge-report.json | jq .unmatched
```

If `unmatchedFromSeed` count is high (>5%), the cross-source name
matcher needs help — investigate the diffs in `data-raw/merge-report.json`.
Common causes: different transliterations (e.g., Wikipedia uses
"Vinícius" vs Sofifa "Vinicius"), the `normalizeName` helper handles
these, but exotic cases need manual entry.

---

## 3. Build API-Football id map

```bash
API_FOOTBALL_KEY=<your-key> npx tsx scripts/build-api-football-id-map.ts
```

This calls `/players/squads?team=<id>` once per WC nation, matches
each returned player to the seed by normalised name, and writes
`apiFootballId` back onto `src/data/wc26-provisional.json`.

The runtime `ApiFootballProvider.resolveApiPlayer` uses this for
reliable id-based matching during live scoring (name fallback is
also wired but less precise).

```bash
# Dry run — see the diff without writing
API_FOOTBALL_KEY=<your-key> npx tsx scripts/build-api-football-id-map.ts --dry-run
```

Diagnostic report at `data-raw/api-football-id-map-report.json`
flags unmatched rows from both sides.

> **Free tier sufficient**: 100 reqs/day. This script uses ≤48 calls.

---

## 4. Build FBref fixture map

```bash
API_FOOTBALL_KEY=<your-key> npx tsx scripts/build-fbref-fixture-map.ts
```

Cross-references API-Football's WC fixture list against FBref's
schedule page; writes `src/data/fbref-fixture-map.json` mapping
API-Football fixture IDs → FBref match-report URLs. The `fbref-sync`
cron uses this to resolve match IDs into FBref slugs at runtime.

64 WC fixtures total. Script reports unmatched fixtures (usually 0;
date / team-name drift between sources surfaces them).

> Run **after** the WC fixture list is finalised on API-Football
> (typically once the playoff round-of-32 placements are confirmed,
> a few days before kickoff).

---

## 5. Apply database migration

In the Supabase SQL editor (or via CLI):

```bash
# CLI — assumes supabase-cli configured
supabase db push  # applies all pending migrations

# OR copy + paste contents of supabase/migrations/056_practice_tournament.sql
# into the Supabase SQL editor and run
```

Migration `056_practice_tournament.sql` adds:
- `competitions.is_practice` (boolean flag)
- `practice_runs` table (active cycle + simulated_matchday_map JSONB)
- `users.is_bot` (boolean flag)

All idempotent (`IF NOT EXISTS` patterns); safe to re-run.

---

## 6. Insert practice tournament run

After migration `056` has been applied. Adjust the timestamps to
your preferred practice window:

```sql
INSERT INTO practice_runs (
  label,
  comp_id_prefix,
  is_active,
  started_at,
  ends_at,
  simulated_matchday_map
) VALUES (
  'Pre-WC 2026 Practice',
  'wc2026',
  TRUE,
  '2026-06-01T18:00:00Z',
  '2026-06-10T23:59:00Z',
  '{
    "1": "2026-06-01T18:00:00Z",
    "2": "2026-06-02T18:00:00Z",
    "3": "2026-06-03T18:00:00Z",
    "4": "2026-06-05T18:00:00Z",
    "5": "2026-06-06T18:00:00Z",
    "6": "2026-06-07T18:00:00Z",
    "7": "2026-06-08T18:00:00Z",
    "8": "2026-06-10T18:00:00Z"
  }'::jsonb
);
```

Note the **gap days**: matchday `4` (after group stage) and `9`
(after semis, before final) intentionally have no entries — the
schedule format only includes simulated-active days.

> Only one row should have `is_active = TRUE` at a time. The
> migration enforces this via a unique partial index.

You also need to seed practice-instance competition rows. The
existing competition entities for WC are seeded by migration 027 +
041; for practice you duplicate them with `is_practice = TRUE`:

```sql
-- Mirror each active WC comp into a practice variant
INSERT INTO competitions (id, name, is_active, is_practice, kind, /* …other cols… */)
SELECT
  id || '-practice',
  name || ' (Practice)',
  TRUE,
  TRUE,
  kind,
  -- …copy other relevant cols
FROM competitions
WHERE id LIKE 'wc2026-%' AND is_active = TRUE AND is_practice = FALSE;
```

(Adjust column list to match your `competitions` schema.)

---

## 7. Vercel environment variables

Set in Vercel project settings, both **Preview** and **Production**:

| Var | Value | Notes |
|---|---|---|
| `API_FOOTBALL_KEY` | (your api-sports.io key) | Pay for Pro before WC kickoff (June 4) |
| `CRON_SECRET` | (random 32-byte hex) | Used by all `/api/cron/*` routes |
| `ADMIN_SECRET` | (random 32-byte hex, **different**) | Used by `/api/admin/*` routes |

Generate secrets:

```bash
node -e "console.log(crypto.randomBytes(32).toString('hex'))"
```

After setting, redeploy to pick up the new env.

---

## 8. Spawn bots

```bash
# Dry run first
curl -X POST "https://teamfooty.vercel.app/api/admin/spawn-bots?count=200" \
  -H "x-admin-secret: <ADMIN_SECRET>"

# Execute
curl -X POST "https://teamfooty.vercel.app/api/admin/spawn-bots?count=200&dryRun=false" \
  -H "x-admin-secret: <ADMIN_SECRET>"
```

Each invocation spawns up to **500 bots**. To seed more:

```bash
# Seed 1000 bots in 2 batches with stepped startSeed
for batch in 0 1; do
  curl -X POST "https://teamfooty.vercel.app/api/admin/spawn-bots?count=500&startSeed=$((batch*500+1))&dryRun=false" \
    -H "x-admin-secret: <ADMIN_SECRET>"
done
```

Bots are idempotent — re-running with the same seed range is a no-op.

---

## 9. Cron schedules

`vercel.json` ships with one cron (Hobby-plan friendly):

| Path | Schedule | Purpose |
|---|---|---|
| `/api/scoring` | `0 0 * * *` | Daily scoring pass |

**Both new crons require Vercel Pro** (Hobby plan caps at 2 crons + daily schedules only). When you upgrade, add to `vercel.json`:

```jsonc
{
  "crons": [
    { "path": "/api/scoring",                    "schedule": "0 0 * * *" },
    { "path": "/api/cron/practice-tournament",   "schedule": "*/30 * * * *" },
    { "path": "/api/cron/fbref-sync",            "schedule": "*/30 * * * *" }
  ]
}
```

Until then, both new crons are **endpoint-ready but not scheduled**. Three options to drive them on Hobby:

1. **External scheduler** — a GitHub Actions workflow `cron`-triggered to hit the endpoints with `Authorization: Bearer $CRON_SECRET`. Works around Vercel's plan limits entirely. Recommended for the practice window.
2. **Manual triggers** — operator hits `curl https://teamfooty.vercel.app/api/cron/practice-tournament?secret=$CRON_SECRET` whenever a matchday should advance. Fine for the 10-day practice window if you're hands-on.
3. **Upgrade to Pro before WC kickoff** — $20/mo, removes the cap, restores the full schedule.

Both new crons gate on state — practice on `practice_runs.is_active`, FBref on existence of un-enriched `match_scores` rows — so running year-round on Pro is safe (they no-op outside WC).

---

## 10. Reset on June 4 (when 26-final lists drop)

When FIFA publishes the 26-player final squads:

```bash
# 1. Re-scrape (wikipedia 26-list overrides the 35-list)
npm run scrape:wc-squads

# 2. Re-build apiFootballId map (ids change for some new call-ups)
API_FOOTBALL_KEY=<key> npx tsx scripts/build-api-football-id-map.ts

# 3. Wipe practice state — DRY RUN
curl -X POST "https://teamfooty.vercel.app/api/admin/reset-for-wc" \
  -H "x-admin-secret: <ADMIN_SECRET>"

# 4. Review the dry-run summary, confirm row counts make sense

# 5. Execute
curl -X POST "https://teamfooty.vercel.app/api/admin/reset-for-wc?dryRun=false" \
  -H "x-admin-secret: <ADMIN_SECRET>"
```

The reset:
- Wipes practice cards / packs / squads / picks / scores / listings
- Resets `users.has_claimed = false` so everyone can claim a fresh
  WC pack
- Deactivates the practice run
- **Preserves** user accounts + `is_bot` flag (bots auto-claim
  fresh WC packs on next page load)

---

## 11. WC live phase (June 11+)

No further scrape work required. Cron jobs run:

- **API-Football** (every 30 min via `/api/cron/practice-tournament`
  is gated off; the existing `/api/scoring` route now reads
  `ApiFootballProvider` because the key is set) writes `match_scores`
- **FBref sync** (every 30 min) backfills the 7 fields API-Football
  doesn't expose

You're scoring real WC matches.

---

## Troubleshooting

### Sofifa scraper returns 0 players
The Sofifa DOM has changed. Selectors live in
`scripts/scrape/sofifa.ts`:
- `parseStatBlock` — tries 5 selector candidates
- Position tag scan — tries 4 candidates + text fallback

Open a real Sofifa player page in DevTools, confirm the current
selector for the 6-stat block + position tags, patch the candidate
list. Run on 5–10 sample players first, validate, then bulk-run.

### Wikipedia scraper finds 0 nations
Verify the WC squads page URL exists at the canonical path:
```
https://en.wikipedia.org/wiki/2026_FIFA_World_Cup_squads
```
If Wikipedia uses a different slug pre-tournament (e.g. while squads
are still being announced), pass `--url` flag:
```bash
npx tsx scripts/scrape/wikipedia.ts --url "https://en.wikipedia.org/wiki/<actual-slug>"
```

### Transfermarkt 403s
TM rate-limits aggressive scrapers. Bump throttle from 3s to 6s in
`scripts/scrape/transfermarkt.ts`. Or set `TM_USER_AGENT` to a more
descriptive UA string.

### API-Football fixtures empty
Verify your account has WC coverage. The free tier covers WC; the
**season** parameter must be `2026`. Check `/leagues?id=1&season=2026`
returns a coverage entry.

### FBref fixture-map all unmatched
FBref's date format on the schedule page may use display dates
("Sat Jun 13") instead of ISO. The build script handles ISO via
the anchor href; if FBref renders differently, patch the date
parser in `scripts/build-fbref-fixture-map.ts`.

### Practice cron fires but no matches advance
Two likely causes:
1. `practice_runs.is_active = FALSE` — verify with
   `SELECT * FROM practice_runs WHERE is_active = TRUE`
2. Schedule timestamps in `simulated_matchday_map` are in the future
   relative to wall clock — verify timezone (`UTC` always)

### Bots spawn but don't appear in leaderboards
Bot squads write to `squads` table (Vicente's) and
`competition_picks` table (stat comps) but **don't generate match
data on their own**. They appear once `processNewMatches` (live or
mock) runs and credits points to their picks.

---

## File reference

| Path | Purpose |
|---|---|
| `scripts/scrape/common.ts` | Shared utilities + `WC_2026_NATIONS` list |
| `scripts/scrape/wikipedia.ts` | 35/26-list squad scraper |
| `scripts/scrape/transfermarkt.ts` | Sub-position + market value |
| `scripts/scrape/sofifa.ts` | 6-stat ratings + multi-position |
| `scripts/scrape/merge.ts` | Merges intermediates → seed |
| `scripts/scrape-wc-squads.ts` | Top-level orchestrator |
| `scripts/build-api-football-id-map.ts` | Adds `apiFootballId` to seed |
| `scripts/build-fbref-fixture-map.ts` | Builds API↔FBref fixture map |
| `src/data/wc26-provisional.json` | Live seed (loaded at runtime) |
| `src/data/fbref-fixture-map.json` | Fixture-map (loaded by FBref scraper) |
| `src/lib/match-data/api-football-provider.ts` | Live match-data provider |
| `src/lib/match-data/fbref-scraper.ts` | Advanced-stats fill-in |
| `src/app/api/cron/practice-tournament/route.ts` | Practice matchday cron |
| `src/app/api/cron/fbref-sync/route.ts` | FBref enrichment cron |
| `src/app/api/admin/spawn-bots/route.ts` | Bot seeder |
| `src/app/api/admin/reset-for-wc/route.ts` | June-4 wipe |
| `supabase/migrations/056_practice_tournament.sql` | DB schema for practice mode |
| `vercel.json` | Cron schedule |
