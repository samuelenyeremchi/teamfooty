import { describe, it, expect } from "vitest"
import {
  normalizeClubName,
  namesReferToSameClub,
  clubMatchStrength,
  matchClubs,
  type ApiClub,
} from "./club-matching"

const EPL = 39
const LIGA = 140
const BUN = 78
const SERIE = 135
const L1 = 61

describe("normalizeClubName", () => {
  it("drops corporate noise tokens", () => {
    expect(normalizeClubName("Liverpool FC")).toBe("liverpool")
    expect(normalizeClubName("AC Milan")).toBe("milan")
    expect(normalizeClubName("SSC Napoli")).toBe("napoli")
  })

  it("does not eat letters out of a real name", () => {
    // Substring removal of "ss" would turn Sassuolo into "auolo".
    expect(normalizeClubName("Sassuolo")).toBe("sassuolo")
    expect(normalizeClubName("Ascoli")).toBe("ascoli")
  })

  it("strips accents", () => {
    expect(normalizeClubName("Atlético Madrid")).toBe("atletico madrid")
    expect(normalizeClubName("Bayern München")).toBe("bayern munich")
  })

  it("expands abbreviations", () => {
    expect(normalizeClubName("Man Utd")).toBe("manchester united")
    expect(normalizeClubName("Man City")).toBe("manchester city")
  })

  it("resolves nicknames that share no token with the real name", () => {
    expect(normalizeClubName("Spurs")).toBe("tottenham hotspur")
    expect(normalizeClubName("Wolves")).toBe("wolverhampton wanderers")
  })
})

describe("namesReferToSameClub", () => {
  it("matches the real disagreements between the two datasets", () => {
    const pairs: Array<[string, string]> = [
      ["Man Utd", "Manchester United"],
      ["Man City", "Manchester City"],
      ["Spurs", "Tottenham Hotspur"],
      ["Wolves", "Wolverhampton Wanderers"],
      ["Milan", "AC Milan"],
      ["Roma", "AS Roma"],
      ["Napoli", "SSC Napoli"],
      ["Dortmund", "Borussia Dortmund"],
      ["Leverkusen", "Bayer Leverkusen"],
      ["Bayern München", "Bayern Munich"],
      ["Atlético Madrid", "Atletico Madrid"],
      ["Paris SG", "Paris Saint Germain"],
      ["Marseille", "Olympique Marseille"],
      ["Liverpool FC", "Liverpool"],
    ]
    for (const [ea, api] of pairs) {
      expect(namesReferToSameClub(ea, api), `${ea} ↔ ${api}`).toBe(true)
    }
  })

  it("keeps clubs that share a city or a prefix apart", () => {
    const pairs: Array<[string, string]> = [
      ["Borussia Dortmund", "Borussia Mönchengladbach"],
      ["Union Berlin", "Hertha Berlin"],
      ["Real Madrid", "Real Sociedad"],
      ["Manchester United", "Manchester City"],
      ["AC Milan", "Inter"],
      ["Atlético Madrid", "Real Madrid"],
      ["West Ham", "West Brom"],
    ]
    for (const [a, b] of pairs) {
      expect(namesReferToSameClub(a, b), `${a} ↮ ${b}`).toBe(false)
    }
  })

  it("ranks an exact match above a contained one", () => {
    expect(clubMatchStrength("Paris FC", "Paris FC")).toBe(2)
    expect(clubMatchStrength("Paris FC", "Paris Saint Germain")).toBe(1)
    expect(clubMatchStrength("Paris FC", "Lyon")).toBe(0)
    // Single-token containment stays available — it is what makes
    // "Dortmund" and "Borussia Dortmund" the same club.
    expect(clubMatchStrength("Dortmund", "Borussia Dortmund")).toBe(1)
  })

  it("is symmetric", () => {
    expect(namesReferToSameClub("Dortmund", "Borussia Dortmund")).toBe(
      namesReferToSameClub("Borussia Dortmund", "Dortmund"),
    )
  })

  it("does not match a name that normalizes to nothing", () => {
    // "FC" alone is all noise. Without the guard it becomes the empty
    // set, which is a subset of everything.
    expect(namesReferToSameClub("FC", "Liverpool")).toBe(false)
    expect(namesReferToSameClub("", "Liverpool")).toBe(false)
  })
})

describe("matchClubs", () => {
  const api: ApiClub[] = [
    { id: 33, name: "Manchester United", leagueId: EPL },
    { id: 50, name: "Manchester City", leagueId: EPL },
    { id: 47, name: "Tottenham", leagueId: EPL },
    { id: 40, name: "Liverpool", leagueId: EPL },
    { id: 505, name: "Inter", leagueId: SERIE },
    { id: 489, name: "AC Milan", leagueId: SERIE },
    { id: 541, name: "Real Madrid", leagueId: LIGA },
    { id: 157, name: "Bayern Munich", leagueId: BUN },
    { id: 85, name: "Paris Saint Germain", leagueId: L1 },
  ]

  it("matches across the naming conventions", () => {
    const { matched, unmatchedEa } = matchClubs(
      [
        { name: "Man Utd", leagueId: EPL, players: 30 },
        { name: "Spurs", leagueId: EPL, players: 28 },
        { name: "Milan", leagueId: SERIE, players: 27 },
        { name: "Paris SG", leagueId: L1, players: 26 },
        { name: "Bayern München", leagueId: BUN, players: 29 },
      ],
      api,
    )
    expect(unmatchedEa).toHaveLength(0)
    expect(matched.get(normalizeClubName("Man Utd"))?.id).toBe(33)
    expect(matched.get(normalizeClubName("Spurs"))?.id).toBe(47)
    expect(matched.get(normalizeClubName("Milan"))?.id).toBe(489)
    expect(matched.get(normalizeClubName("Paris SG"))?.id).toBe(85)
  })

  it("scopes matching to the league, so same-named clubs elsewhere can't bind", () => {
    // "Inter" is Milan, Miami and Turku. Inside Serie A it's one club;
    // asked for in the Premier League it is nothing.
    const { matched, unmatchedEa } = matchClubs(
      [{ name: "Inter", leagueId: EPL, players: 25 }],
      api,
    )
    expect(matched.size).toBe(0)
    expect(unmatchedEa[0].name).toBe("Inter")
  })

  it("reports ambiguity instead of picking one", () => {
    const twoBorussias: ApiClub[] = [
      { id: 1, name: "Borussia Dortmund", leagueId: BUN },
      { id: 2, name: "Borussia Verein", leagueId: BUN },
    ]
    const { matched, ambiguous } = matchClubs(
      [{ name: "Borussia", leagueId: BUN, players: 25 }],
      twoBorussias,
    )
    expect(matched.size).toBe(0)
    expect(ambiguous).toHaveLength(1)
    expect(ambiguous[0].candidates).toHaveLength(2)
  })

  it("keeps the distinctive token when one name contains the other", () => {
    // Rewriting "Newcastle United" to "Newcastle" would throw away the
    // token that tells it apart from every other United.
    const uniteds: ApiClub[] = [
      { id: 33, name: "Manchester United", leagueId: EPL },
      { id: 34, name: "Newcastle United", leagueId: EPL },
    ]
    const { matched } = matchClubs(
      [
        { name: "Man Utd", leagueId: EPL, players: 30 },
        { name: "Newcastle", leagueId: EPL, players: 29 },
      ],
      uniteds,
    )
    expect(matched.get(normalizeClubName("Man Utd"))?.id).toBe(33)
    expect(matched.get(normalizeClubName("Newcastle"))?.id).toBe(34)
  })

  it("prefers an exact match over a containment match in the same league", () => {
    // The one real collision in the top five: Paris Saint-Germain and
    // Paris FC are both in Ligue 1, and "Paris FC" normalizes to the
    // single token "paris" — a subset of every Parisian club. Only
    // exactness separates them.
    const paris: ApiClub[] = [
      { id: 85, name: "Paris Saint Germain", leagueId: L1 },
      { id: 116, name: "Paris FC", leagueId: L1 },
    ]
    const { matched, ambiguous } = matchClubs(
      [
        { name: "Paris SG", leagueId: L1, players: 30 },
        { name: "Paris FC", leagueId: L1, players: 28 },
      ],
      paris,
    )
    expect(ambiguous).toHaveLength(0)
    expect(matched.get(normalizeClubName("Paris SG"))?.id).toBe(85)
    expect(matched.get(normalizeClubName("Paris FC"))?.id).toBe(116)
  })

  it("honours an override", () => {
    const { matched } = matchClubs(
      [{ name: "Some Rebrand FC", leagueId: EPL, players: 25 }],
      api,
      { "some rebrand": 40 },
    )
    expect(matched.get("some rebrand")?.id).toBe(40)
  })

  it("reports rather than trusts an override pointing at a club that isn't there", () => {
    // A stale mapping left behind after a promotion or relegation.
    const { matched, unmatchedEa } = matchClubs(
      [{ name: "Some Rebrand FC", leagueId: EPL, players: 25 }],
      api,
      { "some rebrand": 999999 },
    )
    expect(matched.size).toBe(0)
    expect(unmatchedEa).toHaveLength(1)
  })

  it("lists API clubs nothing matched, which is what has to be fixed", () => {
    const { unmatchedApi } = matchClubs([{ name: "Liverpool", leagueId: EPL, players: 30 }], api)
    expect(unmatchedApi.map((c) => c.id)).not.toContain(40)
    expect(unmatchedApi.length).toBe(api.length - 1)
  })

  it("sorts unmatched EA clubs by squad size, biggest problem first", () => {
    const { unmatchedEa } = matchClubs(
      [
        { name: "Nowhere A", leagueId: EPL, players: 3 },
        { name: "Nowhere B", leagueId: EPL, players: 30 },
      ],
      api,
    )
    expect(unmatchedEa[0].players).toBe(30)
  })
})
