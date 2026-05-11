// Curated player rating overrides — applied on top of the api-football
// seed when scripts/apply-star-overrides.ts runs. Use when bulk
// enrichment (sofifa scrape) is blocked or hasn't run yet.
//
// Why hand-curate: only ~30-50 players are recognizable enough that a
// wrong rating is jarring to users. Bench / rotation players inherit
// the heuristic rating from seed:api-football — close enough for
// practice mode and most users won't scrutinise.
//
// Key format: normalised player name (lowercase, diacritics stripped,
// dots/hyphens/apostrophes → spaces, whitespace collapsed). The
// applier normalises both sides so "Vinícius Júnior" matches
// "Vinicius Junior", "K. Mbappé" matches "Kylian Mbappe", etc.
//
// Source: EA FC 26 / FIFA 23-25 official ratings, lightly adjusted
// for current form. Best-effort — operator should override these as
// they see fit before launch.

export interface StarOverride {
  rating: number       // 1-99 overall
  // Optional 6-stat block. When omitted, the applier scales the
  // existing position-shaped placeholder stats up to the new rating.
  stats?: {
    pace: number
    shooting: number
    passing: number
    dribbling: number
    defending: number
    physical: number
  }
  // Optional shortName override — applied when the auto-derived
  // shortName (last token after suffix strip) reads wrong. Notable
  // cases: Brazilian players whose famous handle is the first name
  // (Vinicius, Neymar, Casemiro), or where api-football's full name
  // produces an ugly shortName.
  shortName?: string
}

/** Normalise a name to the same shape the applier uses for matching.
 *  Exported so tests / debug scripts can spot collisions. */
export function normalizeForOverride(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.\-']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

// Several entries appear twice — once under the full normalized name
// ("kylian mbappe") and once under the iconic single-token form
// ("mbappe"). api-football sometimes ships players as just their
// surname (especially globally-known stars), so both keys are
// needed to catch every variant. Ambiguous surnames (silva, dias,
// martinez, fernandes…) are NOT given single-token aliases — those
// stay full-name-only so we don't mis-rank a different player who
// happens to share the surname.
export const STAR_OVERRIDES: Record<string, StarOverride> = {
  // ===== Forwards =====
  "kylian mbappe":     { rating: 91, stats: { pace: 97, shooting: 90, passing: 80, dribbling: 92, defending: 36, physical: 78 } },
  "erling haaland":    { rating: 91, stats: { pace: 89, shooting: 94, passing: 65, dribbling: 80, defending: 45, physical: 88 } },
  "vinicius junior":   { rating: 90, shortName: "Vinicius",  stats: { pace: 95, shooting: 86, passing: 78, dribbling: 91, defending: 29, physical: 68 } },
  "vinicius jr":       { rating: 90, shortName: "Vinicius",  stats: { pace: 95, shooting: 86, passing: 78, dribbling: 91, defending: 29, physical: 68 } },
  "lionel messi":      { rating: 88, stats: { pace: 78, shooting: 87, passing: 90, dribbling: 93, defending: 33, physical: 64 } },
  "harry kane":        { rating: 90, stats: { pace: 70, shooting: 93, passing: 82, dribbling: 81, defending: 50, physical: 84 } },
  "lautaro martinez":  { rating: 88, stats: { pace: 82, shooting: 89, passing: 73, dribbling: 84, defending: 35, physical: 79 } },
  "robert lewandowski":{ rating: 87, stats: { pace: 73, shooting: 91, passing: 74, dribbling: 84, defending: 41, physical: 81 } },
  "mohamed salah":     { rating: 89, stats: { pace: 89, shooting: 87, passing: 81, dribbling: 89, defending: 45, physical: 76 } },
  "sadio mane":        { rating: 85, stats: { pace: 88, shooting: 82, passing: 78, dribbling: 86, defending: 44, physical: 76 } },
  "victor osimhen":    { rating: 88, stats: { pace: 88, shooting: 88, passing: 70, dribbling: 80, defending: 40, physical: 84 } },
  "rafael leao":       { rating: 86, stats: { pace: 94, shooting: 80, passing: 73, dribbling: 87, defending: 32, physical: 76 } },
  "rafael leão":       { rating: 86, stats: { pace: 94, shooting: 80, passing: 73, dribbling: 87, defending: 32, physical: 76 } },
  "raphinha":          { rating: 86, stats: { pace: 87, shooting: 82, passing: 81, dribbling: 86, defending: 47, physical: 71 } },
  "rodrygo":           { rating: 85, stats: { pace: 88, shooting: 81, passing: 78, dribbling: 86, defending: 33, physical: 65 } },
  "cristiano ronaldo": { rating: 84, stats: { pace: 73, shooting: 90, passing: 73, dribbling: 81, defending: 35, physical: 75 } },
  "bukayo saka":       { rating: 87, stats: { pace: 86, shooting: 81, passing: 83, dribbling: 88, defending: 47, physical: 70 } },
  "phil foden":        { rating: 88, stats: { pace: 81, shooting: 82, passing: 86, dribbling: 89, defending: 50, physical: 65 } },
  "marcus rashford":   { rating: 83, stats: { pace: 90, shooting: 80, passing: 74, dribbling: 83, defending: 41, physical: 75 } },
  "lamine yamal":      { rating: 86, stats: { pace: 87, shooting: 79, passing: 81, dribbling: 89, defending: 36, physical: 64 } },
  "nico williams":     { rating: 84, stats: { pace: 92, shooting: 76, passing: 76, dribbling: 86, defending: 36, physical: 68 } },
  "khvicha kvaratskhelia": { rating: 86, stats: { pace: 87, shooting: 81, passing: 80, dribbling: 89, defending: 39, physical: 70 } },
  "antoine griezmann": { rating: 86, stats: { pace: 75, shooting: 84, passing: 86, dribbling: 86, defending: 56, physical: 67 } },
  "darwin nunez":      { rating: 81, stats: { pace: 88, shooting: 82, passing: 65, dribbling: 79, defending: 35, physical: 81 } },
  "alvaro morata":     { rating: 82, stats: { pace: 75, shooting: 84, passing: 70, dribbling: 78, defending: 40, physical: 80 } },

  // ===== Midfielders =====
  "kevin de bruyne":   { rating: 89, stats: { pace: 70, shooting: 86, passing: 93, dribbling: 87, defending: 64, physical: 74 } },
  "jude bellingham":   { rating: 90, stats: { pace: 80, shooting: 84, passing: 86, dribbling: 87, defending: 76, physical: 84 } },
  "rodri":             { rating: 91, stats: { pace: 60, shooting: 78, passing: 88, dribbling: 82, defending: 87, physical: 85 } },
  "pedri":             { rating: 88, stats: { pace: 75, shooting: 75, passing: 88, dribbling: 89, defending: 64, physical: 65 } },
  "gavi":              { rating: 84, stats: { pace: 77, shooting: 73, passing: 82, dribbling: 86, defending: 71, physical: 73 } },
  "federico valverde": { rating: 89, stats: { pace: 84, shooting: 84, passing: 85, dribbling: 82, defending: 79, physical: 86 } },
  "bruno fernandes":   { rating: 88, stats: { pace: 73, shooting: 87, passing: 88, dribbling: 84, defending: 70, physical: 75 } },
  "bernardo silva":    { rating: 87, stats: { pace: 78, shooting: 79, passing: 86, dribbling: 89, defending: 67, physical: 65 } },
  "florian wirtz":     { rating: 87, stats: { pace: 80, shooting: 80, passing: 85, dribbling: 89, defending: 52, physical: 65 } },
  "jamal musiala":     { rating: 86, stats: { pace: 82, shooting: 78, passing: 82, dribbling: 89, defending: 53, physical: 65 } },
  "declan rice":       { rating: 86, stats: { pace: 73, shooting: 76, passing: 81, dribbling: 79, defending: 84, physical: 86 } },
  "ilkay gundogan":    { rating: 84, stats: { pace: 65, shooting: 80, passing: 86, dribbling: 84, defending: 70, physical: 70 } },
  "frenkie de jong":   { rating: 86, stats: { pace: 75, shooting: 73, passing: 86, dribbling: 88, defending: 76, physical: 76 } },
  "luka modric":       { rating: 84, stats: { pace: 68, shooting: 77, passing: 88, dribbling: 87, defending: 70, physical: 65 } },
  "joshua kimmich":    { rating: 87, stats: { pace: 72, shooting: 78, passing: 88, dribbling: 80, defending: 84, physical: 76 } },

  // ===== Defenders =====
  "virgil van dijk":   { rating: 89, stats: { pace: 73, shooting: 60, passing: 73, dribbling: 73, defending: 91, physical: 88 } },
  "ruben dias":        { rating: 89, stats: { pace: 65, shooting: 40, passing: 75, dribbling: 71, defending: 90, physical: 87 } },
  "william saliba":    { rating: 86, stats: { pace: 84, shooting: 45, passing: 71, dribbling: 73, defending: 87, physical: 86 } },
  "antonio rudiger":   { rating: 87, stats: { pace: 82, shooting: 40, passing: 72, dribbling: 72, defending: 88, physical: 86 } },
  "achraf hakimi":     { rating: 87, stats: { pace: 91, shooting: 76, passing: 82, dribbling: 85, defending: 81, physical: 75 } },
  "joao cancelo":      { rating: 86, stats: { pace: 86, shooting: 73, passing: 85, dribbling: 87, defending: 78, physical: 70 } },
  "theo hernandez":    { rating: 85, stats: { pace: 91, shooting: 74, passing: 79, dribbling: 81, defending: 81, physical: 80 } },
  "alphonso davies":   { rating: 84, stats: { pace: 96, shooting: 70, passing: 76, dribbling: 84, defending: 78, physical: 75 } },
  "marquinhos":        { rating: 86, stats: { pace: 78, shooting: 47, passing: 78, dribbling: 72, defending: 87, physical: 79 } },
  "kyle walker":       { rating: 83, stats: { pace: 90, shooting: 55, passing: 73, dribbling: 73, defending: 81, physical: 79 } },

  // ===== Goalkeepers =====
  // GK stats: pace=diving, shooting=handling, passing=kicking,
  // dribbling=reflexes, defending=speed, physical=positioning.
  "thibaut courtois":  { rating: 90, stats: { pace: 88, shooting: 86, passing: 80, dribbling: 90, defending: 55, physical: 92 } },
  "alisson becker":    { rating: 89, stats: { pace: 86, shooting: 84, passing: 88, dribbling: 89, defending: 54, physical: 89 } },
  "alisson":           { rating: 89, stats: { pace: 86, shooting: 84, passing: 88, dribbling: 89, defending: 54, physical: 89 } },
  "emiliano martinez": { rating: 88, stats: { pace: 86, shooting: 83, passing: 75, dribbling: 89, defending: 54, physical: 88 } },
  "marc-andre ter stegen": { rating: 87, stats: { pace: 86, shooting: 84, passing: 88, dribbling: 88, defending: 50, physical: 88 } },
  "jordan pickford":   { rating: 84, stats: { pace: 82, shooting: 81, passing: 78, dribbling: 86, defending: 48, physical: 84 } },
  "manuel neuer":      { rating: 86, stats: { pace: 86, shooting: 82, passing: 91, dribbling: 88, defending: 60, physical: 86 } },
  "diogo costa":       { rating: 85, stats: { pace: 84, shooting: 82, passing: 79, dribbling: 88, defending: 50, physical: 84 } },
}

// Surnames that appear on multiple players across the WC 26 roster —
// never auto-alias these as single-token keys, since the wrong player
// would pick up an iconic star's rating (e.g. "fernandes" could land
// on Bruno Fernandes OR Mateus Fernandes OR Tomás Fernandes).
const AMBIGUOUS_SURNAMES = new Set([
  "silva", "santos", "costa", "alves", "souza", "lima", "pereira",
  "oliveira", "rocha", "carvalho", "ribeiro", "mendes", "fernandes",
  "dias", "ferreira", "rodrigues", "martins", "gomes", "lopes",
  "garcia", "rodriguez", "martinez", "lopez", "gonzalez", "perez",
  "sanchez", "ramirez", "torres", "diaz", "hernandez", "ruiz",
  "morales", "ortiz", "alvarez", "romero", "kim", "lee", "park",
  "choi", "yamamoto", "tanaka", "suzuki", "smith", "jones",
  "williams", "brown", "johnson",
])

// Auto-generate single-token aliases for every multi-word entry whose
// last token isn't on the AMBIGUOUS_SURNAMES list. Lets api-football
// short forms ("Haaland", "Bellingham", "Mbappé") hit the same
// override without needing each entry duplicated by hand. Particle
// surnames (Van Dijk, De Bruyne) skip auto-aliasing because their
// "last token" is just the second word and would mis-key — those
// stay full-name-only and the seed's shortName logic keeps them
// intact ("Van Dijk", "De Bruyne") anyway.
;(function autoAliasSingles() {
  const PARTICLES = new Set([
    "van", "von", "de", "der", "den", "do", "da", "dos", "des",
    "le", "la", "el", "al", "bin", "ibn", "ten", "ter", "di",
  ])
  for (const key of Object.keys(STAR_OVERRIDES)) {
    const tokens = key.split(/\s+/).filter(Boolean)
    if (tokens.length < 2) continue
    // Skip compound-particle surnames — their first surname token IS
    // a particle, so the compound stays the iconic form.
    if (PARTICLES.has(tokens[tokens.length - 2])) continue
    const last = tokens[tokens.length - 1]
    if (AMBIGUOUS_SURNAMES.has(last)) continue
    if (STAR_OVERRIDES[last]) continue   // already explicitly defined
    STAR_OVERRIDES[last] = STAR_OVERRIDES[key]
  }
})()

/** Rank for a given rating — kept in sync with the merge.ts heuristic. */
export function rankForRating(r: number): "world-class" | "elite" | "first-team" | "squad-player" {
  if (r >= 87) return "world-class"
  if (r >= 82) return "elite"
  if (r >= 75) return "first-team"
  return "squad-player"
}
