// WC '26 PRACTICE bundle — replaces the WC '22 reference data on
// /fixtures. Holds the real 48-nation roster + the official 12-group
// draw from the December 2025 FIFA ceremony, but with no matches
// scheduled and an empty knockout bracket.
//
// Why "practice" and not just "WC '26":
//   The practice tournament cron (src/app/api/cron/practice-tournament)
//   generates continuous matchups between the 48 teams as warmup
//   content from now until June 11. Those practice matches don't slot
//   into the WC '26 group-stage / knockout structure — they're a
//   separate parallel "everyone plays everyone once" league that
//   exists only to populate leaderboards, news strips, and player
//   stats so users can feel out the game loop before real WC matches
//   start. The real WC '26 group stage table is shown empty (0 played,
//   0 points) on the Standings tab until the tournament starts;
//   knockouts are blank until the group stage completes.
//
// To swap to the real WC '26 schedule on June 11:
//   1. Populate `matches` with the 104-match WC '26 fixture list
//      (12 groups × 6 matches each = 72, plus 32 knockout matches)
//   2. Populate `bracket` with the knockout slot structure once R32
//      pairings are determined post-group-stage
//   3. Update tournament.phase from "pre" → "group" at kickoff

import type { KnockoutNode, TournamentBundle } from "@/types/fixtures"

// 48 nations from the confirmed qualifier list. Codes match the FIFA
// TLAs used everywhere else in the app (see WC_2026_NATIONS in
// scripts/scrape/common.ts).
const TEAMS: { code: string; name: string }[] = [
  // Group A
  { code: "MEX", name: "Mexico" },        { code: "RSA", name: "South Africa" },
  { code: "KOR", name: "South Korea" },   { code: "CZE", name: "Czechia" },
  // Group B
  { code: "CAN", name: "Canada" },        { code: "BIH", name: "Bosnia and Herzegovina" },
  { code: "QAT", name: "Qatar" },         { code: "SUI", name: "Switzerland" },
  // Group C
  { code: "BRA", name: "Brazil" },        { code: "MAR", name: "Morocco" },
  { code: "HAI", name: "Haiti" },         { code: "SCO", name: "Scotland" },
  // Group D
  { code: "USA", name: "United States" }, { code: "PAR", name: "Paraguay" },
  { code: "AUS", name: "Australia" },     { code: "TUR", name: "Türkiye" },
  // Group E
  { code: "GER", name: "Germany" },       { code: "CUW", name: "Curaçao" },
  { code: "CIV", name: "Ivory Coast" },   { code: "ECU", name: "Ecuador" },
  // Group F
  { code: "NED", name: "Netherlands" },   { code: "JPN", name: "Japan" },
  { code: "SWE", name: "Sweden" },        { code: "TUN", name: "Tunisia" },
  // Group G
  { code: "BEL", name: "Belgium" },       { code: "EGY", name: "Egypt" },
  { code: "IRN", name: "Iran" },          { code: "NZL", name: "New Zealand" },
  // Group H
  { code: "ESP", name: "Spain" },         { code: "CPV", name: "Cape Verde" },
  { code: "KSA", name: "Saudi Arabia" },  { code: "URU", name: "Uruguay" },
  // Group I
  { code: "FRA", name: "France" },        { code: "SEN", name: "Senegal" },
  { code: "NOR", name: "Norway" },        { code: "IRQ", name: "Iraq" },
  // Group J
  { code: "ARG", name: "Argentina" },     { code: "ALG", name: "Algeria" },
  { code: "AUT", name: "Austria" },       { code: "JOR", name: "Jordan" },
  // Group K
  { code: "POR", name: "Portugal" },      { code: "COD", name: "DR Congo" },
  { code: "UZB", name: "Uzbekistan" },    { code: "COL", name: "Colombia" },
  // Group L
  { code: "ENG", name: "England" },       { code: "CRO", name: "Croatia" },
  { code: "GHA", name: "Ghana" },         { code: "PAN", name: "Panama" },
]

// Official FIFA 2026 draw (December 5, 2025 ceremony, Washington DC).
const GROUPS = [
  { id: "A", teams: ["MEX", "RSA", "KOR", "CZE"] },
  { id: "B", teams: ["CAN", "BIH", "QAT", "SUI"] },
  { id: "C", teams: ["BRA", "MAR", "HAI", "SCO"] },
  { id: "D", teams: ["USA", "PAR", "AUS", "TUR"] },
  { id: "E", teams: ["GER", "CUW", "CIV", "ECU"] },
  { id: "F", teams: ["NED", "JPN", "SWE", "TUN"] },
  { id: "G", teams: ["BEL", "EGY", "IRN", "NZL"] },
  { id: "H", teams: ["ESP", "CPV", "KSA", "URU"] },
  { id: "I", teams: ["FRA", "SEN", "NOR", "IRQ"] },
  { id: "J", teams: ["ARG", "ALG", "AUT", "JOR"] },
  { id: "K", teams: ["POR", "COD", "UZB", "COL"] },
  { id: "L", teams: ["ENG", "CRO", "GHA", "PAN"] },
]

// Empty until the WC '26 fixture list is populated on June 11. The
// practice tournament data flow lives in a separate route, not in
// this static bundle.
const matches: TournamentBundle["matches"] = []

// Empty knockout bracket — populated after the group stage finishes.
const BRACKET: KnockoutNode[] = []

export const WC26_PRACTICE_BUNDLE: TournamentBundle = {
  tournament: {
    id: "wc2026-practice",
    name: "WC '26 Practice",
    shortName: "WC '26 PRACTICE",
    startDate: "2026-06-11",
    endDate: "2026-07-19",
    season: "2026",
    phase: "pre",
    groupStageMatchdays: 3,
  },
  teams: TEAMS,
  groups: GROUPS,
  matches,
  bracket: BRACKET,
}
