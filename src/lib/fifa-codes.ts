import { normalizeName } from "./player-ratings"

// FIFA 3-letter team codes ↔ ISO 3166-1 alpha-2 country codes.
//
// Used by /fixtures: tournament data is keyed on FIFA codes (ARG,
// FRA, ENG…) but the existing flag-emoji helper takes ISO codes.
// Centralised here so any new comp data can lean on the same map.
//
// Edge cases:
//   ENG / SCO / WAL / NIR — UK home nations have no ISO entry. We
//   emit the Unicode regional-indicator tag sequence ("subdivision
//   flag") for ENG and SCO since both feature in WC '26; WAL/NIR
//   fall through to GB.

const FIFA_TO_ISO: Record<string, string> = {
  // Confirmed WC '26 qualifiers (December 2025 draw)
  ALG: "DZ", ARG: "AR", AUS: "AU", AUT: "AT",
  BEL: "BE", BIH: "BA", BRA: "BR", CAN: "CA",
  CIV: "CI", COD: "CD", COL: "CO", CPV: "CV",
  CRO: "HR", CUW: "CW", CZE: "CZ", ECU: "EC",
  EGY: "EG", ENG: "GB", ESP: "ES", FRA: "FR",
  GER: "DE", GHA: "GH", HAI: "HT", IRN: "IR",
  IRQ: "IQ", JOR: "JO", JPN: "JP", KOR: "KR",
  KSA: "SA", MAR: "MA", MEX: "MX", NED: "NL",
  NOR: "NO", NZL: "NZ", PAN: "PA", PAR: "PY",
  POR: "PT", QAT: "QA", RSA: "ZA", SCO: "GB-SCT",
  SEN: "SN", SUI: "CH", SWE: "SE", TUN: "TN",
  TUR: "TR", URU: "UY", USA: "US", UZB: "UZ",
  // Other nations we still encounter in legacy fixtures / WC '22 ref
  CMR: "CM", CRC: "CR", DEN: "DK", ITA: "IT",
  NIR: "GB", POL: "PL", SRB: "RS", WAL: "GB",
}

export function fifaToIso(fifaCode: string): string | null {
  return FIFA_TO_ISO[fifaCode.toUpperCase()] ?? null
}

// Unicode subdivision-flag tag sequences for UK home nations. Encoded
// as "🏴" + tag-ASCII letters of the ISO 3166-2 subdivision code +
// cancel tag. Modern renderers (iOS / macOS / Android 11+ / Win11)
// resolve these to the St George cross, Saltire, etc.
const ENGLAND_TAG  = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}"
const SCOTLAND_TAG = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}"
const WALES_TAG    = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}"
const FALLBACK_FLAG = "\u{1F3F3}\u{FE0F}"

export function flagFromFifa(fifaCode: string): string {
  const code = fifaCode.toUpperCase()
  if (code === "ENG") return ENGLAND_TAG
  if (code === "SCO") return SCOTLAND_TAG
  if (code === "WAL") return WALES_TAG
  const iso = fifaToIso(code)
  if (!iso || !/^[A-Z]{2}$/.test(iso)) return FALLBACK_FLAG
  const base = 0x1f1e6
  const a = "A".charCodeAt(0)
  return String.fromCodePoint(base + iso.charCodeAt(0) - a, base + iso.charCodeAt(1) - a)
}

// SVG-asset path for a FIFA-style team code. Flags are scraped from
// lipis/flag-icons (MIT) and dropped into /public/flags/.
//
// Accepts both:
//   * 3-letter FIFA TLAs ("BEL", "BRA", "ARG") — translated via
//     FIFA_TO_ISO before lookup.
//   * 2-letter ISO 3166-1 alpha-2 codes ("BE", "BR", "AR") — used
//     directly. Some data sources (and some of our older practice
//     matches) carry alpha-2 instead of TLAs.
//
// UK home nations get their own subdivision-flag SVGs (gb-eng / gb-
// sct / gb-wls / gb-nir) — the lipis pack ships them alongside the
// iso-3166-1 set.
//
// Unknown codes fall back to /flags/placeholder.svg — a neutral grey
// flag with a "?" — NOT /flags/gb.svg, which previously caused every
// unrecognised team to render as the UK flag.
export function flagSvgUrl(code: string): string {
  const upper = code.toUpperCase()
  if (upper === "ENG") return "/flags/gb-eng.svg"
  if (upper === "SCO") return "/flags/gb-sct.svg"
  if (upper === "WAL") return "/flags/gb-wls.svg"
  if (upper === "NIR") return "/flags/gb-nir.svg"
  // 2-letter ISO codes — use directly when the file exists.
  if (/^[A-Z]{2}$/.test(upper)) return `/flags/${upper.toLowerCase()}.svg`
  // 3-letter FIFA codes — translate.
  const iso = fifaToIso(upper)
  if (iso) return `/flags/${iso.toLowerCase()}.svg`
  return "/flags/placeholder.svg"
}

// Reverse lookup: ISO 3166-1 alpha-2 → FIFA TLA. Used by the team
// name resolver in fixture/leaderboard surfaces to canonicalise a
// data row's code before looking up its display name. Returns the
// input unchanged when already a 3-letter code (or unknown).
const ISO_TO_FIFA: Record<string, string> = (() => {
  const acc: Record<string, string> = {}
  // Iterate FIFA→ISO. Multiple TLAs may share an ISO (e.g. ENG/SCO/
  // WAL/NIR all → GB) — last write wins, which is fine because the
  // reverse-lookup callers handle UK subdivisions out-of-band.
  Object.entries(FIFA_TO_ISO).forEach(([fifa, iso]) => {
    acc[iso.toUpperCase()] = fifa
  })
  return acc
})()

/** Canonicalise any team code to the FIFA 3-letter TLA when possible.
 *  Accepts FIFA TLAs (returns as-is), ISO 2-letter codes (translates),
 *  or unknown codes (returns input upper-cased so consumers can still
 *  use it as a key). */
export function canonicaliseTeamCode(code: string): string {
  const upper = code.toUpperCase()
  if (upper.length === 3) return upper                // already FIFA TLA
  if (/^[A-Z]{2}$/.test(upper)) return ISO_TO_FIFA[upper] ?? upper
  return upper
}

// ── EA nation names → ISO 3166-1 alpha-2 ──
//
// EA ships full country names, and several of them are not the names
// anyone else uses: "Holland" for the Netherlands, "Korea Republic"
// for South Korea, "Cape Verde Islands", "Congo DR", "Côte d'Ivoire"
// with the circumflex. Flags are keyed on ISO codes, so an unmapped
// nation is a card with no flag.
//
// Covers the 105 nationalities present across the top five leagues in
// the FC 26 export. `nationNameToIso` normalises before lookup, so
// accents and punctuation don't have to match exactly.
const NATION_NAME_TO_ISO: Record<string, string> = {
  spain: "ES", france: "FR", germany: "DE", italy: "IT", england: "GB",
  brazil: "BR", holland: "NL", netherlands: "NL", argentina: "AR",
  portugal: "PT", belgium: "BE", denmark: "DK", morocco: "MA",
  senegal: "SN", switzerland: "CH",
  // Punctuation becomes a space, so both spellings are listed rather
  // than relying on which way the export writes it.
  "cote d ivoire": "CI", "cote divoire": "CI", "ivory coast": "CI", austria: "AT", sweden: "SE", croatia: "HR",
  norway: "NO", nigeria: "NG", "united states": "US", usa: "US",
  ghana: "GH", serbia: "RS", poland: "PL", turkey: "TR", turkiye: "TR",
  cameroon: "CM", uruguay: "UY", colombia: "CO", scotland: "GB-SCT",
  japan: "JP", algeria: "DZ", mali: "ML", "czech republic": "CZ",
  czechia: "CZ", ukraine: "UA", wales: "GB-WLS", greece: "GR",
  "republic of ireland": "IE", ireland: "IE", "congo dr": "CD",
  "dr congo": "CD", hungary: "HU", kosovo: "XK",
  "bosnia and herzegovina": "BA", georgia: "GE", slovakia: "SK",
  romania: "RO", albania: "AL", "korea republic": "KR",
  "south korea": "KR", iceland: "IS", ecuador: "EC", canada: "CA",
  "burkina faso": "BF", tunisia: "TN", slovenia: "SI", guinea: "GN",
  paraguay: "PY", angola: "AO", finland: "FI", mexico: "MX",
  montenegro: "ME", "northern ireland": "GB", chile: "CL", egypt: "EG",
  venezuela: "VE", gabon: "GA", indonesia: "ID", gambia: "GM",
  australia: "AU", armenia: "AM", russia: "RU", togo: "TG",
  zimbabwe: "ZW", "guinea bissau": "GW", "guineabissau": "GW", benin: "BJ",
  "north macedonia": "MK", jamaica: "JM",
  "central african republic": "CF", libya: "LY", israel: "IL",
  "equatorial guinea": "GQ", "dominican republic": "DO",
  suriname: "SR", bulgaria: "BG", estonia: "EE", comoros: "KM",
  luxembourg: "LU", "new zealand": "NZ", mozambique: "MZ",
  burundi: "BI", uzbekistan: "UZ", "cape verde islands": "CV",
  "cape verde": "CV", panama: "PA", "saudi arabia": "SA", jordan: "JO",
  honduras: "HN", malaysia: "MY", cyprus: "CY", "south africa": "ZA",
  tanzania: "TZ", "sierra leone": "SL", haiti: "HT", zambia: "ZM",
  peru: "PE", niger: "NE", lithuania: "LT", latvia: "LV",
  moldova: "MD",
}

/**
 * Country name → ISO alpha-2, or null.
 *
 * Normalised the same way club names are: accents decomposed,
 * punctuation dropped. "Côte d'Ivoire" and "Cote dIvoire" both land on
 * CI.
 *
 * Null means the flag falls back to nothing rather than to a wrong
 * country, and the ingest reports it — an unmapped nation is a card
 * with a blank flag, which is worth fixing but not worth dropping a
 * player over.
 */
export function nationNameToIso(name: string): string | null {
  // Reuses the player-name normaliser rather than re-deriving one.
  // Getting this wrong is subtle: NFD leaves a combining circumflex
  // behind, and a naive "drop non-alphanumerics" pass turns it into a
  // space, splitting "Côte" into "co te".
  return NATION_NAME_TO_ISO[normalizeName(name)] ?? null
}
