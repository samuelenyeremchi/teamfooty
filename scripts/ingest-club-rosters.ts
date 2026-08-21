#!/usr/bin/env tsx
/**
 * Build the club registry and the player seed for the 2026/27 season.
 *
 * This is the step that makes the game work at all: `isCardEligibleIn`
 * gates every domestic and continental competition on
 * `player.clubId ∈ participatingClubs`, so with no club data on any
 * player, nothing is eligible for anything.
 *
 * Run:
 *   npm run ingest:rosters -- --ratings data-raw/EAFC27-Men.csv
 *   npm run ingest:rosters -- --ratings <file> --dry-run
 *   npm run ingest:rosters -- --ratings <file> --pool-size 400
 *   npm run ingest:rosters -- --ratings <file> --refresh
 *   npm run ingest:rosters -- --link-ids            # optional, see below
 *
 * Writes:
 *   src/data/clubs.json           club registry (API-Football id, name, league)
 *   src/data/players-s2627.json   the launch pool, with class assigned
 *   data-raw/ingest-report.json   everything that didn't match
 *
 * ── Two sources, and why ──
 *
 * EA Sports FC supplies the players and the ratings. API-Football
 * supplies the club ids. Neither can do the other's job: API-Football
 * publishes no overall rating, and EA publishes no id that any fixture
 * feed uses.
 *
 * The rating decides a card's class, which decides its supply cap,
 * pull rate and colour. It never reaches the card face. The previous
 * pass derived it from season aggregates — goals, minutes, an average
 * match rating — which sorted a holding midfielder below a backup
 * striker and produced a different answer every run. EA's number is
 * opinionated, but it is stable, comparable across leagues and
 * positions, and it is the number this audience already argues about.
 *
 * ── Five API requests ──
 *
 * The free API-Football tier allows 100 requests a day. Pulling squads
 * club by club is ~98 of them, which is the entire budget for one
 * league's worth of players and leaves nothing for fixtures.
 *
 * It is also unnecessary. EA's export already carries every player's
 * club, so the only thing needed from API-Football is the club list —
 * five requests, one per league. The squads come from the ratings
 * file, matched to clubs by name (src/lib/club-matching.ts).
 *
 * ── --refresh: re-running after a transfer window ──
 *
 * A plain re-run rebuilds the pool from scratch and re-classes
 * everyone. That is fine before launch and destructive after it: a
 * card's class is baked into an on-chain supply cap the contract
 * refuses to re-register, so a player who moves from Elite to First
 * Team leaves the database and the chain disagreeing about how many of
 * that card can exist.
 *
 * `--refresh` reads the existing seed and keeps every returning
 * player's class, quotaing only the newcomers. It also reports who
 * left — a player who dropped out of the top five leagues is still in
 * circulation and still owned, and what happens to those cards is a
 * product decision, not something an ingest should quietly make.
 *
 * `--link-ids` is the optional extra pass that attaches API-Football
 * player ids to the pool, one request per club, checkpointed so it can
 * be resumed across days when it runs out of budget. Nothing needs it
 * until live scoring is wired to per-player match events.
 */

import * as fs from "node:fs"
import * as path from "node:path"
import * as dotenv from "dotenv"
import {
  LEAGUES,
  SEASON_YEAR,
  getLeague,
  leagueIdFromEaName,
  type LeagueRef,
} from "../src/data/leagues"
import { parseEaDataset, type EaPlayer } from "../src/lib/eafc-dataset"
import {
  assignClassesByQuota,
  selectLaunchPool,
  thresholdSplit,
  normalizeName,
  CLASS_ORDER,
} from "../src/lib/player-ratings"
import { matchClubs, normalizeClubName, type ApiClub } from "../src/lib/club-matching"
import { nationNameToIso } from "../src/lib/fifa-codes"
import type { Position, PlayerRank, SubPosition } from "../src/types"
import { findTokenIdCollisions } from "../src/lib/token-id"

dotenv.config({ path: ".env.local" })

const API_BASE = "https://v3.football.api-sports.io"
const OUT_DIR = path.resolve(process.cwd(), "src/data")
const CLUBS_OUT = path.join(OUT_DIR, "clubs.json")
const PLAYERS_OUT = path.join(OUT_DIR, "players-s2627.json")
const REPORT_OUT = path.resolve(process.cwd(), "data-raw/ingest-report.json")
const CLUB_CACHE = path.resolve(process.cwd(), "data-raw/api-clubs-s2627.json")
const OVERRIDES_PATH = path.resolve(process.cwd(), "data-raw/club-overrides.json")
const LINK_CHECKPOINT = path.resolve(process.cwd(), "data-raw/player-id-links.json")

/** Free tier is ~10 requests/minute on top of the daily cap. */
const REQUEST_SPACING_MS = 6_500

/**
 * How many requests a single run will spend before stopping.
 *
 * Below the free tier's 100/day, deliberately: the fixture seed
 * (`npm run seed:rounds`) needs six of its own, and a run that
 * consumes the whole allowance leaves the calendar unbuildable until
 * tomorrow.
 */
const DAILY_REQUEST_BUDGET = 80

const args = process.argv.slice(2)
const argValue = (flag: string): string | null => {
  const i = args.indexOf(flag)
  return i > -1 && args[i + 1] ? args[i + 1] : null
}
const DRY_RUN = args.includes("--dry-run")
const LINK_IDS = args.includes("--link-ids")
const REFRESH = args.includes("--refresh")
const RATINGS_PATH = argValue("--ratings")
const POOL_SIZE = Number(argValue("--pool-size") ?? 200)
const MAX_PER_CLUB = Number(argValue("--max-per-club") ?? 6)
const MIN_PER_CLUB = Number(argValue("--min-per-club") ?? 2)

let requestsSpent = 0

interface Club {
  id: number
  name: string
  shortName: string
  leagueId: number
  logo: string | null
}

/**
 * What lands in `src/data/players-s2627.json`.
 *
 * Deliberately a superset of `Player` rather than its own shape: this
 * file IS the roster, loaded straight into `ALL_PLAYERS`. A field the
 * app expects and this doesn't emit shows up as a blank card, not a
 * type error, because the JSON is imported and cast.
 *
 * So: `nationalityCode` for the flag, `stats` for the detail hexagon,
 * `club` alongside `clubId` because parts of the UI read the name.
 */
interface SeedPlayer {
  id: string
  name: string
  shortName: string
  position: Position
  /** API-Football team id as a string. The eligibility check compares
   *  this against competitions.participating_clubs. */
  clubId: string
  clubName: string
  /** Same value as clubName. `Player.club` is what the card UI reads. */
  club: string
  leagueId: number
  nationality: string
  /** ISO 3166-1 alpha-2. Drives the flag; empty when EA's nation name
   *  isn't in the map, which the report lists. */
  nationalityCode: string
  /** EA's overall. Backend only — never rendered on a card face. */
  rating: number
  rank: PlayerRank
  /** Specific role, from EA's granular position. Without it every
   *  midfielder falls back to CM on the pitch diagram. */
  subPosition: SubPosition | null
  subPositions: SubPosition[]
  stats: {
    pace: number
    shooting: number
    passing: number
    dribbling: number
    defending: number
    physical: number
  }
  /** Every player in this seed plays in a top-five league, which is
   *  what `isPersistent` was always meant to mean. */
  isPersistent: true
  /** EA's player id, for re-running the ingest against a title update. */
  eaId: string
  /** Filled in by --link-ids. Absent until live scoring needs it. */
  apiFootballId?: number
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

async function apiGet<T>(pathAndQuery: string): Promise<T> {
  const key = process.env.API_FOOTBALL_KEY
  if (!key) throw new Error("API_FOOTBALL_KEY must be set in .env.local")

  if (requestsSpent >= DAILY_REQUEST_BUDGET) {
    throw new Error(
      `Request budget (${DAILY_REQUEST_BUDGET}) spent. The free tier allows 100/day;\n` +
        `re-run tomorrow — progress is checkpointed.`,
    )
  }
  requestsSpent += 1

  const res = await fetch(`${API_BASE}${pathAndQuery}`, {
    headers: { "x-apisports-key": key },
  })
  if (!res.ok) throw new Error(`api-football ${res.status} ${res.statusText} — ${pathAndQuery}`)
  const body = (await res.json()) as { response: T; errors?: unknown }

  // API-Football answers quota and plan problems with HTTP 200 and an
  // `errors` object. Treating that as success is how you end up with
  // an empty seed and no idea why.
  if (body.errors && Object.keys(body.errors as object).length > 0) {
    const text = JSON.stringify(body.errors)
    if (/limit|quota|plan|subscription/i.test(text)) {
      throw new Error(
        `api-football refused the request: ${text}\n` +
          `This is a quota or plan limit, not a bad query. Progress is checkpointed —\n` +
          `re-run when the allowance resets.`,
      )
    }
    throw new Error(`api-football error: ${text}`)
  }
  return body.response
}

function shortenName(full: string): string {
  const parts = full.trim().split(/\s+/)
  if (parts.length === 1) return parts[0]
  return `${parts[0][0]}. ${parts[parts.length - 1]}`
}

function readJsonIfExists<T>(p: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as T
  } catch {
    return fallback
  }
}

// ── API-Football: the club list, five requests ──

async function fetchClubsForLeague(league: LeagueRef): Promise<Club[]> {
  const teams = await apiGet<
    Array<{ team: { id: number; name: string; code: string | null; logo: string | null } }>
  >(`/teams?league=${league.id}&season=${SEASON_YEAR}`)

  return teams.map((t) => ({
    id: t.team.id,
    name: t.team.name,
    shortName: t.team.code ?? t.team.name.slice(0, 3).toUpperCase(),
    leagueId: league.id,
    logo: t.team.logo,
  }))
}

/** Cached, because the club list changes twice a year and the five
 *  requests it costs are better spent on fixtures. */
async function loadClubs(): Promise<Club[]> {
  const cached = readJsonIfExists<Club[] | null>(CLUB_CACHE, null)
  if (cached && cached.length > 0) {
    console.log(`  clubs from cache (${cached.length}) — delete ${path.relative(process.cwd(), CLUB_CACHE)} to refresh\n`)
    return cached
  }

  const clubs: Club[] = []
  for (const [i, league] of LEAGUES.entries()) {
    process.stdout.write(`  ${league.name.padEnd(24)} `)
    const found = await fetchClubsForLeague(league)
    clubs.push(...found)
    console.log(`${found.length} clubs`)
    if (i < LEAGUES.length - 1) await sleep(REQUEST_SPACING_MS)
  }

  fs.mkdirSync(path.dirname(CLUB_CACHE), { recursive: true })
  fs.writeFileSync(CLUB_CACHE, JSON.stringify(clubs, null, 2))
  console.log(`\n  cached → ${path.relative(process.cwd(), CLUB_CACHE)}`)
  return clubs
}

// ── --link-ids: attach API-Football player ids, resumably ──

/**
 * One request per club, checkpointed after every club.
 *
 * Squads are matched by normalized name within the club, so a miss is
 * a name disagreement rather than a wrong id. Unmatched players keep
 * their card and simply have no API-Football id yet — losing a player
 * from the pool over an id they don't need until scoring goes live
 * would be the wrong trade.
 */
async function linkPlayerIds(pool: SeedPlayer[], clubs: Club[]): Promise<void> {
  const done = readJsonIfExists<Record<string, Record<string, number>>>(LINK_CHECKPOINT, {})
  const clubIds = [...new Set(pool.map((p) => p.clubId))]
  const todo = clubIds.filter((id) => !(id in done))

  console.log(`\n── linking API-Football player ids ──`)
  console.log(`  ${clubIds.length - todo.length}/${clubIds.length} clubs already linked`)
  if (todo.length === 0) {
    console.log("  nothing to do")
  }

  for (const [i, clubId] of todo.entries()) {
    if (requestsSpent >= DAILY_REQUEST_BUDGET - 2) {
      console.log(
        `\n  ⚠ stopping at ${i}/${todo.length} — request budget spent.\n` +
          `    Progress saved. Re-run tomorrow to continue.`,
      )
      break
    }

    const club = clubs.find((c) => String(c.id) === clubId)
    const label = `  [${String(i + 1).padStart(3)}/${todo.length}] ${club?.name ?? clubId}`
    try {
      const squad = await apiGet<
        Array<{ players: Array<{ id: number; name: string }> }>
      >(`/players/squads?team=${clubId}`)

      const byName = new Map<string, number>()
      for (const entry of squad) {
        for (const p of entry.players ?? []) byName.set(normalizeName(p.name), p.id)
      }
      done[clubId] = Object.fromEntries(byName)
      console.log(`${label.padEnd(48)} ${byName.size} names`)
    } catch (err) {
      // One club failing shouldn't cost the rest. It stays out of the
      // checkpoint, so the next run retries exactly it.
      console.log(`${label.padEnd(48)} FAILED — ${String(err)}`)
      if (/budget|quota|limit/i.test(String(err))) break
    }

    fs.writeFileSync(LINK_CHECKPOINT, JSON.stringify(done, null, 2))
    await sleep(REQUEST_SPACING_MS)
  }

  let linked = 0
  for (const p of pool) {
    const id = done[p.clubId]?.[normalizeName(p.name)]
    if (id !== undefined) {
      p.apiFootballId = id
      linked += 1
    }
  }
  console.log(`  ${linked}/${pool.length} players linked`)
}

// ── main ──

async function main() {
  if (!RATINGS_PATH) {
    throw new Error(
      "--ratings is required.\n\n" +
        "The card economy runs on EA Sports FC's overall rating, so the ingest needs\n" +
        "the ratings file. Get one with:\n" +
        "  npm run fetch:eafc\n" +
        "or drop the export in data-raw/ and verify it:\n" +
        "  npm run fetch:eafc -- --verify data-raw/EAFC27-Men.csv\n\n" +
        "Then:\n" +
        "  npm run ingest:rosters -- --ratings data-raw/EAFC27-Men.csv",
    )
  }

  const ratingsAbs = path.resolve(process.cwd(), RATINGS_PATH)
  console.log(`Ingesting season ${SEASON_YEAR}`)
  console.log(`Ratings: ${path.relative(process.cwd(), ratingsAbs)}`)
  if (DRY_RUN) console.log("DRY RUN — nothing will be written")
  console.log()

  // 1. EA ratings, filtered to the five leagues.
  const { players: allEa, report: parseReport } = parseEaDataset(
    fs.readFileSync(ratingsAbs, "utf8"),
    ratingsAbs,
  )
  if (parseReport.missingColumns.length > 0) {
    throw new Error(
      `${RATINGS_PATH} is missing required column(s): ${parseReport.missingColumns.join(", ")}`,
    )
  }

  const eaInScope: Array<EaPlayer & { leagueId: number }> = []
  for (const p of allEa) {
    const leagueId = leagueIdFromEaName(p.league)
    if (leagueId !== null) eaInScope.push({ ...p, leagueId })
  }

  console.log(`  ${allEa.length} players in the file, ${eaInScope.length} in the top five leagues`)
  const eaByLeague = new Map<number, number>()
  for (const p of eaInScope) eaByLeague.set(p.leagueId, (eaByLeague.get(p.leagueId) ?? 0) + 1)
  const emptyLeagues = LEAGUES.filter((l) => !eaByLeague.has(l.id))
  if (emptyLeagues.length > 0) {
    throw new Error(
      `No EA players found for: ${emptyLeagues.map((l) => l.shortName).join(", ")}.\n` +
        `EA renames leagues with their sponsors every year. Run\n` +
        `  npm run fetch:eafc -- --verify ${RATINGS_PATH}\n` +
        `to see what the file calls them, then add it to EA_LEAGUE_ALIASES in src/data/leagues.ts.`,
    )
  }

  // 2. API-Football club ids.
  console.log()
  const clubs = await loadClubs()

  // 3. Join them.
  const eaClubCounts = new Map<string, { leagueId: number; players: number }>()
  for (const p of eaInScope) {
    const key = `${p.leagueId}|${p.club}`
    const cur = eaClubCounts.get(key)
    if (cur) cur.players += 1
    else eaClubCounts.set(key, { leagueId: p.leagueId, players: 1 })
  }

  const overrides = readJsonIfExists<Record<string, number>>(OVERRIDES_PATH, {})
  const apiClubs: ApiClub[] = clubs.map((c) => ({ id: c.id, name: c.name, leagueId: c.leagueId }))
  const match = matchClubs(
    [...eaClubCounts.entries()].map(([key, v]) => ({
      name: key.slice(key.indexOf("|") + 1),
      leagueId: v.leagueId,
      players: v.players,
    })),
    apiClubs,
    overrides,
  )

  console.log(`\n── club matching ──`)
  console.log(`  ${match.matched.size}/${apiClubs.length} API clubs matched to an EA club`)
  if (match.ambiguous.length > 0) {
    console.log(`\n  ${match.ambiguous.length} ambiguous (never auto-resolved):`)
    for (const a of match.ambiguous) {
      console.log(`    "${a.name}" → ${a.candidates.join(" | ")}`)
    }
  }
  if (match.unmatchedEa.length > 0) {
    const notable = match.unmatchedEa.filter((c) => c.players >= 15)
    if (notable.length > 0) {
      console.log(`\n  ${notable.length} EA clubs with a full squad matched nothing:`)
      for (const c of notable.slice(0, 20)) {
        console.log(
          `    ${String(c.players).padStart(3)} players  ${(getLeague(c.leagueId)?.shortName ?? "").padEnd(9)} "${c.name}"`,
        )
      }
    }
  }
  if (match.unmatchedApi.length > 0) {
    console.log(`\n  ${match.unmatchedApi.length} API clubs no EA club matched:`)
    for (const c of match.unmatchedApi) {
      console.log(`    ${(getLeague(c.leagueId)?.shortName ?? "").padEnd(9)} ${c.name} (${c.id})`)
    }
    console.log(
      `\n  Fix by adding to ${path.relative(process.cwd(), OVERRIDES_PATH)}:\n` +
        `    { "${match.unmatchedEa[0] ? normalizeClubName(match.unmatchedEa[0].name) : "ea club name"}": ${match.unmatchedApi[0].id} }`,
    )
  }

  // 4. Candidates: every EA player whose club resolved to an id.
  const clubById = new Map(clubs.map((c) => [c.id, c]))
  const candidates = eaInScope.flatMap((p) => {
    const api = match.matched.get(normalizeClubName(p.club))
    if (!api) return []
    const club = clubById.get(api.id)
    if (!club) return []
    return [
      {
        id: `ea-${p.eaId}`,
        rating: p.ovr,
        clubId: String(api.id),
        position: p.position,
        ea: p,
        club,
      },
    ]
  })

  console.log(`\n  ${candidates.length} eligible players across ${new Set(candidates.map((c) => c.clubId)).size} clubs`)

  if (candidates.length === 0) {
    throw new Error(
      "No player matched a club. Either the ratings file is for a different season, or\n" +
        "club matching failed wholesale — check the unmatched lists above.",
    )
  }

  // 5. Curate the launch pool, then class it.
  const { pool, positionCounts, clubsRepresented } = selectLaunchPool(candidates, {
    size: POOL_SIZE,
    maxPerClub: MAX_PER_CLUB,
    minPerClub: MIN_PER_CLUB,
  })

  // ---- Class stability across re-runs ----
  //
  // Under --refresh, a player already in the seed keeps the class they
  // were given. See the note at the top of this file: their cards may
  // already be minted against an immutable on-chain cap.
  const previous = REFRESH ? readJsonIfExists<SeedPlayer[]>(PLAYERS_OUT, []) : []
  const locked = new Map<string, PlayerRank>(
    previous.filter((p) => p?.id && p?.rank).map((p) => [p.id, p.rank]),
  )

  if (REFRESH) {
    const chosen = new Set(pool.map((p) => p.id))
    const departed = previous.filter((p) => !chosen.has(p.id))
    const arrived = pool.filter((p) => !locked.has(p.id))

    console.log(`\n── refresh ──`)
    console.log(`  ${locked.size} players in the previous seed`)
    console.log(`  ${pool.length - arrived.length} returning (class preserved)`)
    console.log(`  ${arrived.length} new`)
    console.log(`  ${departed.length} no longer in the pool`)

    if (departed.length > 0) {
      // Not deleted, not resolved — reported. Cards for these players
      // exist and are owned, and deciding what happens to them (leave
      // them tradable, stop them scoring, offer a burn) is a product
      // call this script has no business making.
      console.log(`\n  ⚠ These players left the top five leagues or dropped out of the pool.`)
      console.log(`    Their cards are still owned and still tradable. Decide what happens to`)
      console.log(`    them before re-running without --dry-run:`)
      for (const d of departed.slice(0, 30)) {
        console.log(`      ${d.rank.padEnd(14)} ${d.name} (${d.clubName})`)
      }
      if (departed.length > 30) console.log(`      … and ${departed.length - 30} more`)
    }
  } else if (locked.size === 0 && readJsonIfExists<SeedPlayer[]>(PLAYERS_OUT, []).length > 0) {
    console.log(
      `\n  ⚠ A seed already exists and you are NOT passing --refresh. Every player will be` +
        `\n    re-classed from scratch, which is wrong once any card has been minted.`,
    )
  }

  const { assignments, counts, ranges } = assignClassesByQuota(pool, { locked })

  console.log(`\n── launch pool ──`)
  console.log(`  ${pool.length} players, ${clubsRepresented} clubs`)
  console.log(
    `  positions: ` +
      (["GK", "DEF", "MID", "FWD"] as const)
        .map((p) => `${p} ${positionCounts[p] ?? 0}`)
        .join("   "),
  )

  console.log(`\n  class          count   rating range`)
  for (const rank of CLASS_ORDER) {
    const r = ranges[rank]
    console.log(
      `  ${rank.padEnd(14)} ${String(counts[rank]).padStart(5)}   ` +
        (r ? `${r.min}–${r.max}` : "—"),
    )
  }

  // The comparison the quota split exists to beat. Printed because
  // "the 50th best player in the pool is World Class" reads wrong
  // until you see what thresholds do to the same list.
  const naive = thresholdSplit(pool)
  console.log(
    `\n  (fixed thresholds on the same pool would give ` +
      CLASS_ORDER.map((c) => `${naive[c]}`).join(" / ") +
      ` — the supply model needs them equal, so the split is by rank.)`,
  )

  const unmappedNations = new Set<string>()
  const seed: SeedPlayer[] = pool.map((c) => {
    const iso = nationNameToIso(c.ea.nation)
    if (!iso && c.ea.nation) unmappedNations.add(c.ea.nation)
    return {
      id: c.id,
      name: c.ea.name,
      shortName: shortenName(c.ea.name),
      position: c.position as Position,
      clubId: c.clubId,
      clubName: c.club.name,
      club: c.club.name,
      leagueId: c.club.leagueId,
      nationality: c.ea.nation || "Unknown",
      nationalityCode: iso ?? "",
      rating: c.rating,
      rank: assignments.get(c.id) as PlayerRank,
      subPosition: c.ea.subPosition,
      subPositions: c.ea.subPosition ? [c.ea.subPosition] : [],
      // Falls back to the overall across all six rather than zeros. A
      // stat block of zeros renders as an empty card; the overall at
      // least reads as the player it belongs to.
      stats: c.ea.stats ?? {
        pace: c.rating, shooting: c.rating, passing: c.rating,
        dribbling: c.rating, defending: c.rating, physical: c.rating,
      },
      isPersistent: true,
      eaId: c.ea.eaId,
    }
  })

  if (unmappedNations.size > 0) {
    // Not fatal — a blank flag is a cosmetic problem, and dropping a
    // player over it would be worse. But it wants fixing in
    // NATION_NAME_TO_ISO.
    console.log(
      `\n  ⚠ ${unmappedNations.size} nation name(s) have no ISO code, so those cards` +
        ` show no flag:\n    ${[...unmappedNations].join(", ")}`,
    )
  }

  // 6. Optional: attach API-Football player ids.
  if (LINK_IDS && !DRY_RUN) {
    await linkPlayerIds(seed, clubs)
  } else if (LINK_IDS) {
    console.log("\n(--link-ids skipped under --dry-run: it costs API requests)")
  }

  console.log(`\n${requestsSpent} API-Football request(s) spent this run.`)

  // ── Token id collision check ──
  //
  // Every player in the seed gets a permanent ERC-1155 token id from
  // `playerIdToTokenId`. Two players landing on the same id share a
  // supply cap and are indistinguishable in any wallet — and there is
  // no fix once either has been minted, because `registerPlayer`
  // refuses to re-register and the cap can never be raised.
  //
  // 31 bits against a few thousand players makes this unlikely, not
  // impossible. It costs nothing to check here, and here is the last
  // point at which the fix is "change a player id" rather than
  // "migrate on-chain state", which is not a thing.
  const collisions = findTokenIdCollisions(seed)
  if (collisions.length > 0) {
    console.error(`\n✗ ${collisions.length} token id collision(s) — seed NOT written.\n`)
    for (const c of collisions) {
      console.error(`  token ${c.tokenId}: ${c.playerIds.join(", ")}`)
    }
    console.error(
      "\nGive one of each pair a different player id (a suffix is enough) and re-run.",
    )
    process.exit(1)
  }

  const report = {
    seasonYear: SEASON_YEAR,
    ratingsFile: path.relative(process.cwd(), ratingsAbs),
    eaPlayersInFile: allEa.length,
    eaPlayersInTopFive: eaInScope.length,
    eligibleCandidates: candidates.length,
    poolSize: pool.length,
    refresh: REFRESH,
    classCounts: counts,
    classRanges: ranges,
    positionCounts,
    clubsMatched: match.matched.size,
    clubsTotal: apiClubs.length,
    unmatchedApiClubs: match.unmatchedApi,
    unmatchedEaClubs: match.unmatchedEa.filter((c) => c.players >= 5),
    ambiguousClubs: match.ambiguous,
    unmappedPositions: parseReport.unmappedPositions,
    unmappedNations: [...unmappedNations],
  }

  if (DRY_RUN) {
    fs.mkdirSync(path.dirname(REPORT_OUT), { recursive: true })
    fs.writeFileSync(REPORT_OUT, JSON.stringify(report, null, 2))
    console.log(`\nReport → ${path.relative(process.cwd(), REPORT_OUT)}`)
    console.log("Dry run — no seed written.")
    return
  }

  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.mkdirSync(path.dirname(REPORT_OUT), { recursive: true })
  fs.writeFileSync(CLUBS_OUT, JSON.stringify(clubs, null, 2))
  fs.writeFileSync(PLAYERS_OUT, JSON.stringify(seed, null, 2))
  fs.writeFileSync(REPORT_OUT, JSON.stringify(report, null, 2))

  console.log(`\nWrote ${path.relative(process.cwd(), CLUBS_OUT)}     ${clubs.length} clubs`)
  console.log(`Wrote ${path.relative(process.cwd(), PLAYERS_OUT)}  ${seed.length} players`)
  console.log(`Wrote ${path.relative(process.cwd(), REPORT_OUT)}`)
  console.log("\nNext: npm run seed:competitions — populates participating_clubs.")
}

main().catch((err) => {
  console.error("\n" + (err instanceof Error ? err.message : String(err)))
  process.exit(1)
})
