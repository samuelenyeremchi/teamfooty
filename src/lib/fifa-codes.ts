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
  POR: "PT", QAT: "QA", RSA: "ZA", SCO: "GB",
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

// SVG-asset path for a FIFA code. Flags are scraped from lipis/flag-
// icons (MIT) and dropped into /public/flags/. Component layer prefers
// these over the emoji helper above because Unicode flag rendering is
// inconsistent across operating systems (Windows shows two-letter
// boxes by default) and the regional-indicator tag sequences for ENG/
// SCO/WAL only resolve on ~half of consumer devices.
//
// UK home nations get their own subdivision-flag SVGs (gb-eng / gb-sct
// / gb-wls / gb-nir) — the lipis pack ships them alongside iso-3166-1.
// Falls back to a generic flag asset if the FIFA code is unmapped.
export function flagSvgUrl(fifaCode: string): string {
  const code = fifaCode.toUpperCase()
  if (code === "ENG") return "/flags/gb-eng.svg"
  if (code === "SCO") return "/flags/gb-sct.svg"
  if (code === "WAL") return "/flags/gb-wls.svg"
  if (code === "NIR") return "/flags/gb-nir.svg"
  const iso = fifaToIso(code)
  if (!iso) return "/flags/gb.svg"        // generic placeholder — rarely hit
  return `/flags/${iso.toLowerCase()}.svg`
}
