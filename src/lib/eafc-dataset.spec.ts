import { describe, it, expect } from "vitest"
import { parseCsvLine, parseEaCsv, parseEaJson, toPosition } from "./eafc-dataset"
import { leagueIdFromEaName, normalizeLeagueName } from "@/data/leagues"

describe("parseCsvLine", () => {
  it("splits a plain line", () => {
    expect(parseCsvLine("a,b,c")).toEqual(["a", "b", "c"])
  })

  it("keeps commas inside quoted fields", () => {
    expect(parseCsvLine('a,"b,c",d')).toEqual(["a", "b,c", "d"])
  })

  it("handles the height column, which is quotes inside quotes", () => {
    // The real EA export ships `"175cm / 5'9"""`. A naive split shifts
    // every column after it, which surfaces as ratings attached to the
    // wrong players rather than as an error.
    const line = `209331,Mohamed Salah,91,"175cm / 5'9""",Egypt`
    expect(parseCsvLine(line)).toEqual(["209331", "Mohamed Salah", "91", `175cm / 5'9"`, "Egypt"])
  })

  it("preserves empty trailing fields", () => {
    expect(parseCsvLine("a,,")).toEqual(["a", "", ""])
  })
})

describe("toPosition", () => {
  it("buckets EA's granular codes", () => {
    expect(toPosition("GK")).toBe("GK")
    expect(toPosition("LWB")).toBe("DEF")
    expect(toPosition("CDM")).toBe("MID")
    expect(toPosition("RM")).toBe("MID")
    expect(toPosition("ST")).toBe("FWD")
  })

  it("is case- and whitespace-insensitive", () => {
    expect(toPosition(" cb ")).toBe("DEF")
  })

  it("falls back to MID for anything unrecognised", () => {
    expect(toPosition("SW")).toBe("MID")
    expect(toPosition("")).toBe("MID")
  })

  it("round-trips its own output", () => {
    // fetch-eafc-ratings writes already-bucketed positions. Without
    // identity entries every one of them would re-read as MID.
    for (const p of ["GK", "DEF", "MID", "FWD"] as const) expect(toPosition(p)).toBe(p)
  })
})

describe("parseEaCsv", () => {
  const header = "ID,Name,OVR,Position,Nation,League,Team"
  const csv = [
    header,
    "1,Mohamed Salah,91,RM,Egypt,Premier League,Liverpool",
    "2,Alisson,89,GK,Brazil,Premier League,Liverpool",
    "3,Nobody,,ST,Nowhere,Premier League,Nowhere FC",
  ].join("\n")

  it("parses rows and reports skips", () => {
    const { players, report } = parseEaCsv(csv)
    expect(report.parsed).toBe(2)
    expect(report.skipped).toBe(1) // no rating
    expect(players[0]).toMatchObject({ name: "Mohamed Salah", ovr: 91, position: "MID" })
    expect(players[1].position).toBe("GK")
  })

  it("refuses a file missing a required column rather than half-parsing it", () => {
    const noClub = ["ID,Name,OVR", "1,Salah,91"].join("\n")
    const { players, report } = parseEaCsv(noClub)
    expect(players).toHaveLength(0)
    expect(report.missingColumns).toContain("team")
  })

  it("accepts alternative header names", () => {
    const alt = ["player_id,long_name,overall,best_position,country,competition,club_name",
      "1,Mohamed Salah,91,RM,Egypt,Premier League,Liverpool"].join("\n")
    const { players, report } = parseEaCsv(alt)
    expect(report.missingColumns).toEqual([])
    expect(players[0].ovr).toBe(91)
    expect(players[0].club).toBe("Liverpool")
  })

  it("takes the primary position from a multi-position column", () => {
    const multi = ["ID,Name,OVR,player_positions,Nation,League,Team",
      "1,Someone,80,ST LW,Brazil,Premier League,X"].join("\n")
    const { players } = parseEaCsv(multi)
    expect(players[0].position).toBe("FWD")
    expect(players[0].rawPosition).toBe("ST")
  })

  it("keeps the first row when a player appears twice", () => {
    const dupe = [header,
      "1,Salah,91,RM,Egypt,Premier League,Liverpool",
      "1,Salah,70,RM,Egypt,Premier League,Old Club"].join("\n")
    const { players } = parseEaCsv(dupe)
    expect(players).toHaveLength(1)
    expect(players[0].ovr).toBe(91)
  })

  it("counts positions it could not map", () => {
    const odd = [header, "1,Someone,80,SW,Brazil,Premier League,X"].join("\n")
    const { report } = parseEaCsv(odd)
    expect(report.unmappedPositions.SW).toBe(1)
  })

  it("returns empty for a header-only file", () => {
    expect(parseEaCsv(header).players).toHaveLength(0)
  })
})

describe("parseEaJson", () => {
  it("reads EA's label-wrapped shape", () => {
    const body = {
      items: [
        {
          id: 209331,
          firstName: { label: "Mohamed" },
          lastName: { label: "Salah" },
          overallRating: 91,
          position: { shortLabel: "RM" },
          nationality: { label: "Egypt" },
          team: { label: "Liverpool" },
          leagueName: { label: "Premier League" },
        },
      ],
    }
    const { players, report } = parseEaJson(body)
    expect(report.missingColumns).toEqual([])
    expect(players[0]).toMatchObject({
      eaId: "209331",
      name: "Mohamed Salah",
      ovr: 91,
      position: "MID",
      club: "Liverpool",
    })
  })

  it("prefers a common name over first + last", () => {
    const { players } = parseEaJson({
      items: [{ id: 1, firstName: { label: "Rodrigo" }, lastName: { label: "Hernández" }, commonName: { label: "Rodri" }, overallRating: 90, team: { label: "Man City" } }],
    })
    expect(players[0].name).toBe("Rodri")
  })

  it("reads a flat shape too", () => {
    const { players } = parseEaJson([
      { id: 1, name: "Someone", ovr: 80, position: "ST", club: "X", league: "Premier League", nation: "Brazil" },
    ])
    expect(players[0]).toMatchObject({ ovr: 80, position: "FWD", club: "X", nation: "Brazil" })
  })

  it("reports an empty club across the board rather than returning clubless players", () => {
    // The API is undocumented. If EA moves the field, every player
    // matches nothing — which looks exactly like a bad squad list
    // unless the parser says so.
    const { report } = parseEaJson({
      items: [{ id: 1, name: "A", overallRating: 80, position: { shortLabel: "ST" } }],
    })
    expect(report.missingColumns).toContain("club")
  })

  it("skips entries with no name or no rating", () => {
    const { players, report } = parseEaJson({
      items: [
        { id: 1, overallRating: 80, team: { label: "X" } },
        { id: 2, name: "B", team: { label: "X" } },
      ],
    })
    expect(players).toHaveLength(0)
    expect(report.skipped).toBe(2)
  })
})

describe("leagueIdFromEaName", () => {
  it("resolves the sponsored names EA actually ships", () => {
    expect(leagueIdFromEaName("Premier League")).toBe(39)
    expect(leagueIdFromEaName("LALIGA EA SPORTS")).toBe(140)
    expect(leagueIdFromEaName("Serie A Enilive")).toBe(135)
    expect(leagueIdFromEaName("Ligue 1 McDonald's")).toBe(61)
    expect(leagueIdFromEaName("Bundesliga")).toBe(78)
  })

  it("does not match the Austrian Bundesliga to the German one", () => {
    // Stripping non-ASCII outright turns "Ö. Bundesliga" into
    // "bundesliga", and 300-odd Austrian players join the top five.
    expect(normalizeLeagueName("Ö. Bundesliga")).not.toBe("bundesliga")
    expect(leagueIdFromEaName("Ö. Bundesliga")).toBeNull()
  })

  it("does not match second divisions to their top flights", () => {
    expect(leagueIdFromEaName("LALIGA HYPERMOTION")).toBeNull()
    expect(leagueIdFromEaName("Bundesliga 2")).toBeNull()
    expect(leagueIdFromEaName("EFL Championship")).toBeNull()
  })

  it("returns null for the sixty-odd leagues we don't use", () => {
    expect(leagueIdFromEaName("MLS")).toBeNull()
    expect(leagueIdFromEaName("")).toBeNull()
  })
})
