// WC 2022 reference bundle — used as the /fixtures default content
// until the live provider (api-football / football-data) is wired and
// the mock-tournament cycle starts in the background.
//
// Real teams, real groups, real outcomes from Qatar 2022. Dates use
// ISO local strings; kickoff UTC adjusts to QAT (UTC+3) → UTC.
// Matchday numbering: 1-3 group, 4 R16, 5 QF, 6 SF, 7 3rd-place,
// 8 Final — so the slider has 8 cells end-to-end.

import type { TournamentBundle } from "@/types/fixtures"

const TEAMS: { code: string; name: string }[] = [
  { code: "QAT", name: "Qatar" },          { code: "ECU", name: "Ecuador" },
  { code: "SEN", name: "Senegal" },        { code: "NED", name: "Netherlands" },
  { code: "ENG", name: "England" },        { code: "IRN", name: "Iran" },
  { code: "USA", name: "USA" },            { code: "WAL", name: "Wales" },
  { code: "ARG", name: "Argentina" },      { code: "KSA", name: "Saudi Arabia" },
  { code: "MEX", name: "Mexico" },         { code: "POL", name: "Poland" },
  { code: "FRA", name: "France" },         { code: "AUS", name: "Australia" },
  { code: "DEN", name: "Denmark" },        { code: "TUN", name: "Tunisia" },
  { code: "ESP", name: "Spain" },          { code: "CRC", name: "Costa Rica" },
  { code: "GER", name: "Germany" },        { code: "JPN", name: "Japan" },
  { code: "BEL", name: "Belgium" },        { code: "CAN", name: "Canada" },
  { code: "MAR", name: "Morocco" },        { code: "CRO", name: "Croatia" },
  { code: "BRA", name: "Brazil" },         { code: "SRB", name: "Serbia" },
  { code: "SUI", name: "Switzerland" },    { code: "CMR", name: "Cameroon" },
  { code: "POR", name: "Portugal" },       { code: "GHA", name: "Ghana" },
  { code: "URU", name: "Uruguay" },        { code: "KOR", name: "South Korea" },
]

const GROUPS = [
  { id: "A", teams: ["NED", "SEN", "ECU", "QAT"] },
  { id: "B", teams: ["ENG", "USA", "IRN", "WAL"] },
  { id: "C", teams: ["ARG", "POL", "MEX", "KSA"] },
  { id: "D", teams: ["FRA", "AUS", "TUN", "DEN"] },
  { id: "E", teams: ["JPN", "ESP", "GER", "CRC"] },
  { id: "F", teams: ["MAR", "CRO", "BEL", "CAN"] },
  { id: "G", teams: ["BRA", "SUI", "CMR", "SRB"] },
  { id: "H", teams: ["POR", "KOR", "URU", "GHA"] },
]

// Compact match table.
// Tuple form keeps the source readable — one match per row.
// [id, stage, group, matchday, date, kickoffUtc, home, away, hScore, aScore, hPens, aPens]
type Row = readonly [
  string, "group" | "r16" | "qf" | "sf" | "3rd" | "final",
  string | null, number, string, string,
  string, string,
  number, number,
  (number | null)?, (number | null)?,
]

const ROWS: Row[] = [
  // Group A
  ["m001", "group", "A", 1, "2022-11-20", "2022-11-20T16:00:00Z", "QAT", "ECU", 0, 2],
  ["m002", "group", "A", 1, "2022-11-21", "2022-11-21T13:00:00Z", "SEN", "NED", 0, 2],
  ["m015", "group", "A", 2, "2022-11-25", "2022-11-25T13:00:00Z", "QAT", "SEN", 1, 3],
  ["m016", "group", "A", 2, "2022-11-25", "2022-11-25T16:00:00Z", "NED", "ECU", 1, 1],
  ["m033", "group", "A", 3, "2022-11-29", "2022-11-29T19:00:00Z", "ECU", "SEN", 1, 2],
  ["m034", "group", "A", 3, "2022-11-29", "2022-11-29T19:00:00Z", "NED", "QAT", 2, 0],

  // Group B
  ["m003", "group", "B", 1, "2022-11-21", "2022-11-21T16:00:00Z", "ENG", "IRN", 6, 2],
  ["m004", "group", "B", 1, "2022-11-21", "2022-11-21T22:00:00Z", "USA", "WAL", 1, 1],
  ["m017", "group", "B", 2, "2022-11-25", "2022-11-25T10:00:00Z", "WAL", "IRN", 0, 2],
  ["m018", "group", "B", 2, "2022-11-25", "2022-11-25T19:00:00Z", "ENG", "USA", 0, 0],
  ["m035", "group", "B", 3, "2022-11-29", "2022-11-29T22:00:00Z", "WAL", "ENG", 0, 3],
  ["m036", "group", "B", 3, "2022-11-29", "2022-11-29T22:00:00Z", "IRN", "USA", 0, 1],

  // Group C
  ["m005", "group", "C", 1, "2022-11-22", "2022-11-22T10:00:00Z", "ARG", "KSA", 1, 2],
  ["m006", "group", "C", 1, "2022-11-22", "2022-11-22T16:00:00Z", "MEX", "POL", 0, 0],
  ["m019", "group", "C", 2, "2022-11-26", "2022-11-26T13:00:00Z", "POL", "KSA", 2, 0],
  ["m020", "group", "C", 2, "2022-11-26", "2022-11-26T19:00:00Z", "ARG", "MEX", 2, 0],
  ["m037", "group", "C", 3, "2022-11-30", "2022-11-30T19:00:00Z", "POL", "ARG", 0, 2],
  ["m038", "group", "C", 3, "2022-11-30", "2022-11-30T19:00:00Z", "KSA", "MEX", 1, 2],

  // Group D
  ["m007", "group", "D", 1, "2022-11-22", "2022-11-22T13:00:00Z", "DEN", "TUN", 0, 0],
  ["m008", "group", "D", 1, "2022-11-22", "2022-11-22T19:00:00Z", "FRA", "AUS", 4, 1],
  ["m021", "group", "D", 2, "2022-11-26", "2022-11-26T10:00:00Z", "TUN", "AUS", 0, 1],
  ["m022", "group", "D", 2, "2022-11-26", "2022-11-26T16:00:00Z", "FRA", "DEN", 2, 1],
  ["m039", "group", "D", 3, "2022-11-30", "2022-11-30T15:00:00Z", "TUN", "FRA", 1, 0],
  ["m040", "group", "D", 3, "2022-11-30", "2022-11-30T15:00:00Z", "AUS", "DEN", 1, 0],

  // Group E
  ["m009", "group", "E", 1, "2022-11-23", "2022-11-23T13:00:00Z", "GER", "JPN", 1, 2],
  ["m010", "group", "E", 1, "2022-11-23", "2022-11-23T16:00:00Z", "ESP", "CRC", 7, 0],
  ["m023", "group", "E", 2, "2022-11-27", "2022-11-27T10:00:00Z", "JPN", "CRC", 0, 1],
  ["m024", "group", "E", 2, "2022-11-27", "2022-11-27T19:00:00Z", "ESP", "GER", 1, 1],
  ["m041", "group", "E", 3, "2022-12-01", "2022-12-01T19:00:00Z", "JPN", "ESP", 2, 1],
  ["m042", "group", "E", 3, "2022-12-01", "2022-12-01T19:00:00Z", "CRC", "GER", 2, 4],

  // Group F
  ["m011", "group", "F", 1, "2022-11-23", "2022-11-23T10:00:00Z", "MAR", "CRO", 0, 0],
  ["m012", "group", "F", 1, "2022-11-23", "2022-11-23T19:00:00Z", "BEL", "CAN", 1, 0],
  ["m025", "group", "F", 2, "2022-11-27", "2022-11-27T13:00:00Z", "BEL", "MAR", 0, 2],
  ["m026", "group", "F", 2, "2022-11-27", "2022-11-27T16:00:00Z", "CRO", "CAN", 4, 1],
  ["m043", "group", "F", 3, "2022-12-01", "2022-12-01T15:00:00Z", "CRO", "BEL", 0, 0],
  ["m044", "group", "F", 3, "2022-12-01", "2022-12-01T15:00:00Z", "CAN", "MAR", 1, 2],

  // Group G
  ["m013", "group", "G", 1, "2022-11-24", "2022-11-24T10:00:00Z", "SUI", "CMR", 1, 0],
  ["m014", "group", "G", 1, "2022-11-24", "2022-11-24T19:00:00Z", "BRA", "SRB", 2, 0],
  ["m027", "group", "G", 2, "2022-11-28", "2022-11-28T10:00:00Z", "CMR", "SRB", 3, 3],
  ["m028", "group", "G", 2, "2022-11-28", "2022-11-28T16:00:00Z", "BRA", "SUI", 1, 0],
  ["m045", "group", "G", 3, "2022-12-02", "2022-12-02T15:00:00Z", "SRB", "SUI", 2, 3],
  ["m046", "group", "G", 3, "2022-12-02", "2022-12-02T15:00:00Z", "CMR", "BRA", 1, 0],

  // Group H
  ["m029", "group", "H", 1, "2022-11-24", "2022-11-24T13:00:00Z", "URU", "KOR", 0, 0],
  ["m030", "group", "H", 1, "2022-11-24", "2022-11-24T16:00:00Z", "POR", "GHA", 3, 2],
  ["m031", "group", "H", 2, "2022-11-28", "2022-11-28T13:00:00Z", "KOR", "GHA", 2, 3],
  ["m032", "group", "H", 2, "2022-11-28", "2022-11-28T19:00:00Z", "POR", "URU", 2, 0],
  ["m047", "group", "H", 3, "2022-12-02", "2022-12-02T19:00:00Z", "GHA", "URU", 0, 2],
  ["m048", "group", "H", 3, "2022-12-02", "2022-12-02T19:00:00Z", "KOR", "POR", 2, 1],

  // Round of 16
  ["m049", "r16", null, 4, "2022-12-03", "2022-12-03T15:00:00Z", "NED", "USA", 3, 1],
  ["m050", "r16", null, 4, "2022-12-03", "2022-12-03T19:00:00Z", "ARG", "AUS", 2, 1],
  ["m051", "r16", null, 4, "2022-12-04", "2022-12-04T15:00:00Z", "FRA", "POL", 3, 1],
  ["m052", "r16", null, 4, "2022-12-04", "2022-12-04T19:00:00Z", "ENG", "SEN", 3, 0],
  ["m053", "r16", null, 4, "2022-12-05", "2022-12-05T15:00:00Z", "JPN", "CRO", 1, 1, 1, 3],
  ["m054", "r16", null, 4, "2022-12-05", "2022-12-05T19:00:00Z", "BRA", "KOR", 4, 1],
  ["m055", "r16", null, 4, "2022-12-06", "2022-12-06T15:00:00Z", "MAR", "ESP", 0, 0, 3, 0],
  ["m056", "r16", null, 4, "2022-12-06", "2022-12-06T19:00:00Z", "POR", "SUI", 6, 1],

  // Quarter-finals
  ["m057", "qf", null, 5, "2022-12-09", "2022-12-09T15:00:00Z", "CRO", "BRA", 1, 1, 4, 2],
  ["m058", "qf", null, 5, "2022-12-09", "2022-12-09T19:00:00Z", "NED", "ARG", 2, 2, 3, 4],
  ["m059", "qf", null, 5, "2022-12-10", "2022-12-10T15:00:00Z", "MAR", "POR", 1, 0],
  ["m060", "qf", null, 5, "2022-12-10", "2022-12-10T19:00:00Z", "ENG", "FRA", 1, 2],

  // Semi-finals
  ["m061", "sf", null, 6, "2022-12-13", "2022-12-13T19:00:00Z", "ARG", "CRO", 3, 0],
  ["m062", "sf", null, 6, "2022-12-14", "2022-12-14T19:00:00Z", "FRA", "MAR", 2, 0],

  // 3rd place + Final
  ["m063", "3rd",   null, 7, "2022-12-17", "2022-12-17T15:00:00Z", "CRO", "MAR", 2, 1],
  ["m064", "final", null, 8, "2022-12-18", "2022-12-18T15:00:00Z", "ARG", "FRA", 3, 3, 4, 2],
]

const matches = ROWS.map(([id, stage, group, matchday, date, kickoffUtc, home, away, hs, as, hp, ap]) => ({
  id,
  stage,
  group: group ?? undefined,
  matchday,
  date,
  kickoffUtc,
  homeCode: home,
  awayCode: away,
  homeScore: hs,
  awayScore: as,
  homeShootoutScore: hp ?? null,
  awayShootoutScore: ap ?? null,
  status: "ft" as const,
}))

// Bracket structure — children identify the source matches that fed
// each slot, so the UI can draw the "X beat Y in R16" connector lines.
const BRACKET = [
  // R16
  { matchId: "m049", stage: "r16",   feedFromMatchIds: [undefined, undefined] },
  { matchId: "m050", stage: "r16",   feedFromMatchIds: [undefined, undefined] },
  { matchId: "m051", stage: "r16",   feedFromMatchIds: [undefined, undefined] },
  { matchId: "m052", stage: "r16",   feedFromMatchIds: [undefined, undefined] },
  { matchId: "m053", stage: "r16",   feedFromMatchIds: [undefined, undefined] },
  { matchId: "m054", stage: "r16",   feedFromMatchIds: [undefined, undefined] },
  { matchId: "m055", stage: "r16",   feedFromMatchIds: [undefined, undefined] },
  { matchId: "m056", stage: "r16",   feedFromMatchIds: [undefined, undefined] },
  // QF
  { matchId: "m057", stage: "qf",    feedFromMatchIds: ["m053", "m054"] },
  { matchId: "m058", stage: "qf",    feedFromMatchIds: ["m049", "m050"] },
  { matchId: "m059", stage: "qf",    feedFromMatchIds: ["m055", "m056"] },
  { matchId: "m060", stage: "qf",    feedFromMatchIds: ["m052", "m051"] },
  // SF
  { matchId: "m061", stage: "sf",    feedFromMatchIds: ["m058", "m057"] },
  { matchId: "m062", stage: "sf",    feedFromMatchIds: ["m060", "m059"] },
  // 3rd + Final
  { matchId: "m063", stage: "3rd",   feedFromMatchIds: ["m061", "m062"] },
  { matchId: "m064", stage: "final", feedFromMatchIds: ["m061", "m062"] },
] as const

export const WC2022_BUNDLE: TournamentBundle = {
  tournament: {
    id: "wc2022",
    name: "FIFA World Cup 2022",
    shortName: "World Cup '22",
    startDate: "2022-11-20",
    endDate: "2022-12-18",
    season: "2022",
    phase: "complete",
    groupStageMatchdays: 3,
  },
  teams: TEAMS,
  groups: GROUPS,
  matches,
  bracket: BRACKET.map((n) => ({
    matchId: n.matchId,
    stage: n.stage as TournamentBundle["bracket"][number]["stage"],
    feedFromMatchIds: n.feedFromMatchIds as [string?, string?],
  })),
}
