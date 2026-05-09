// FIFA 3-letter team codes ↔ ISO 3166-1 alpha-2 country codes.
//
// Used by /fixtures: tournament data is keyed on FIFA codes (ARG,
// FRA, ENG…) but the existing flag-emoji helper takes ISO codes.
// Centralised here so any new comp data can lean on the same map.
//
// Edge cases:
//   ENG / WAL / SCO / NIR — UK home nations all map to "GB" because
//   ISO doesn't model them; getFlagEmoji() in player-card has a
//   regional tag for England specifically.

const FIFA_TO_ISO: Record<string, string> = {
  // WC '22 set
  QAT: "QA", ECU: "EC", SEN: "SN", NED: "NL",
  ENG: "GB", IRN: "IR", USA: "US", WAL: "GB",
  ARG: "AR", KSA: "SA", MEX: "MX", POL: "PL",
  FRA: "FR", AUS: "AU", DEN: "DK", TUN: "TN",
  ESP: "ES", CRC: "CR", GER: "DE", JPN: "JP",
  BEL: "BE", CAN: "CA", MAR: "MA", CRO: "HR",
  BRA: "BR", SRB: "RS", SUI: "CH", CMR: "CM",
  POR: "PT", GHA: "GH", URU: "UY", KOR: "KR",
  // Extras WC '26 will introduce — populate as the draw confirms
  ITA: "IT", NED2: "NL",
}

export function fifaToIso(fifaCode: string): string | null {
  return FIFA_TO_ISO[fifaCode.toUpperCase()] ?? null
}

const ENGLAND_TAG = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}"
const FALLBACK_FLAG = "\u{1F3F3}\u{FE0F}"

export function flagFromFifa(fifaCode: string): string {
  const code = fifaCode.toUpperCase()
  if (code === "ENG") return ENGLAND_TAG
  const iso = fifaToIso(code)
  if (!iso || !/^[A-Z]{2}$/.test(iso)) return FALLBACK_FLAG
  const base = 0x1f1e6
  const a = "A".charCodeAt(0)
  return String.fromCodePoint(base + iso.charCodeAt(0) - a, base + iso.charCodeAt(1) - a)
}
