#!/usr/bin/env tsx
/**
 * Populate `competitions.participating_clubs` from the ingested club
 * registry.
 *
 * This is the second half of the eligibility check. `isCardEligibleIn`
 * needs BOTH sides:
 *
 *   player.clubId ∈ competition.participating_clubs
 *
 * The roster ingest supplies the left side; this supplies the right.
 * Until both exist, every card is ineligible for every competition —
 * no picks, no scoring, no game.
 *
 * Run (after ingest:rosters):
 *   npm run seed:competitions
 *   npm run seed:competitions -- --dry-run
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.
 *
 * Idempotent — re-running overwrites participating_clubs with the
 * current registry, which is what you want after a mid-season transfer
 * window or a club list correction.
 */

import * as fs from "node:fs"
import * as path from "node:path"
import * as dotenv from "dotenv"
import { createClient } from "@supabase/supabase-js"
import { DOMESTIC_LEAGUE_IDS, UCL } from "../src/data/leagues"

dotenv.config({ path: ".env.local" })

const CLUBS_PATH = path.resolve(process.cwd(), "src/data/clubs.json")
const DRY_RUN = process.argv.includes("--dry-run")

interface Club {
  id: number
  name: string
  leagueId: number
}

/** Comps scored over the domestic leagues. Pep's plus every stat comp —
 *  the stat comps are league-scoped by decision, so they share Pep's
 *  eligibility set exactly. */
const DOMESTIC_COMPS = [
  "s2627-peps",
  "s2627-cristianos",
  "s2627-lionels",
  "s2627-ngolos",
  "s2627-thibauts",
]

/** Comps scored over the UCL. */
const CONTINENTAL_COMPS = ["s2627-carlos"]

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set")
  }

  if (!fs.existsSync(CLUBS_PATH)) {
    throw new Error(
      `${CLUBS_PATH} not found — run \`npm run ingest:rosters\` first.`,
    )
  }

  const clubs = JSON.parse(fs.readFileSync(CLUBS_PATH, "utf8")) as Club[]

  const domesticClubIds = clubs
    .filter((c) => DOMESTIC_LEAGUE_IDS.includes(c.leagueId))
    .map((c) => String(c.id))

  const uclClubIds = clubs
    .filter((c) => c.leagueId === UCL.id)
    .map((c) => String(c.id))

  if (domesticClubIds.length === 0) {
    throw new Error("No domestic clubs in the registry — ingest looks empty.")
  }

  console.log(`Club registry: ${clubs.length} total`)
  console.log(`  domestic (Pep's + stat comps) : ${domesticClubIds.length}`)
  console.log(`  UCL (Carlo's)                 : ${uclClubIds.length}`)

  if (uclClubIds.length === 0) {
    console.warn(
      "\n⚠ No UCL clubs ingested. Carlo's Stoicism will have an empty\n" +
      "  eligibility set, which isCardEligibleIn treats as 'nothing is\n" +
      "  eligible' — deliberately, so an unconfigured comp scores nobody\n" +
      "  rather than silently scoring everyone.\n" +
      `  Fix with: npm run ingest:rosters -- --league ${UCL.id}\n`,
    )
  }

  if (DRY_RUN) {
    console.log("\nDry run — nothing written.")
    console.log(`Would set ${DOMESTIC_COMPS.length} comps to ${domesticClubIds.length} clubs`)
    console.log(`Would set ${CONTINENTAL_COMPS.length} comp to ${uclClubIds.length} clubs`)
    return
  }

  const db = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  for (const compId of DOMESTIC_COMPS) {
    const { error } = await db
      .from("competitions")
      .update({ participating_clubs: domesticClubIds })
      .eq("id", compId)
    if (error) throw new Error(`${compId}: ${error.message}`)
    console.log(`  ${compId.padEnd(20)} ← ${domesticClubIds.length} clubs`)
  }

  for (const compId of CONTINENTAL_COMPS) {
    const { error } = await db
      .from("competitions")
      .update({ participating_clubs: uclClubIds })
      .eq("id", compId)
    if (error) throw new Error(`${compId}: ${error.message}`)
    console.log(`  ${compId.padEnd(20)} ← ${uclClubIds.length} clubs`)
  }

  console.log("\nDone. Cards whose clubId is in these sets are now eligible.")
}

main().catch((err) => {
  console.error("\n" + String(err))
  process.exit(1)
})
