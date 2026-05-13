// Geofence policy — single source of truth for which jurisdictions
// can access the Service. Imported by middleware.ts (edge runtime)
// for IP-based blocks at request time and surfaced in the ToS so
// the user-facing list and the runtime check can't drift.
//
// Three buckets of restrictions:
//
//   1. Active-enforcement gambling regulators (UK GC, French ANJ,
//      German GlüNeuRStV, Dutch KSA). Real-world fantasy with
//      collectible cards is being prosecuted as pool betting in
//      these jurisdictions (Sorare UK criminal trial). Blocking
//      at the edge keeps us out of their crosshairs entirely.
//
//   2. US DFS-restrictive states. Daily fantasy sports is banned
//      outright (Washington, Idaho, Montana, Hawaii) or
//      restricted in ways our product shape doesn't fit
//      (New York's 2024 prop-pick ban). Edge-block by region.
//
//   3. Sanctions regimes (UN / EU / US / UK). No service to
//      Cuba, Iran, North Korea, Syria, Crimea / Donetsk /
//      Luhansk, Russia, Belarus.
//
// Vercel sets x-vercel-ip-country and x-vercel-ip-country-region
// headers on the request. We trust those at the edge; spoofing
// them requires controlling our infrastructure.

/** Country codes (ISO 3166-1 alpha-2) blocked entirely. */
export const BLOCKED_COUNTRIES = new Set([
  // Active-enforcement gambling regulators
  "GB", // United Kingdom
  "FR", // France
  "DE", // Germany
  "NL", // Netherlands
  // Sanctions
  "CU", // Cuba
  "IR", // Iran
  "KP", // North Korea
  "SY", // Syria
  "RU", // Russia
  "BY", // Belarus
])

/** US state codes (ISO 3166-2:US, region part) blocked when country = US. */
export const BLOCKED_US_REGIONS = new Set([
  "NY", // New York — restricted prop pick-em contests (2024)
  "WA", // Washington — DFS classified as illegal sports wagering
  "ID", // Idaho — DFS prohibited
  "MT", // Montana — DFS prohibited
  "HI", // Hawaii — DFS prohibited
])

/** Ukraine occupied regions (ISO 3166-2:UA codes). Vercel returns
 *  these only when geolocation can pin a request to one of them;
 *  most Ukraine traffic falls through to UA without a region tag. */
export const BLOCKED_UA_REGIONS = new Set([
  "43", // Crimea
  "14", // Donetsk
  "09", // Luhansk
])

/** Resolve whether a request from the given country + region should
 *  be blocked. Returns the policy reason (for the response page) or
 *  null if access is allowed. */
export function geoPolicy(country: string | null, region: string | null): GeoPolicyResult {
  if (!country) return { blocked: false }
  const cc = country.toUpperCase()
  const rc = region?.toUpperCase() ?? ""

  if (BLOCKED_COUNTRIES.has(cc)) {
    return { blocked: true, reason: "country", country: cc }
  }
  if (cc === "US" && BLOCKED_US_REGIONS.has(rc)) {
    return { blocked: true, reason: "us-state", country: cc, region: rc }
  }
  if (cc === "UA" && BLOCKED_UA_REGIONS.has(rc)) {
    return { blocked: true, reason: "ua-region", country: cc, region: rc }
  }
  return { blocked: false }
}

export interface GeoPolicyResult {
  blocked: boolean
  /** "country" | "us-state" | "ua-region" — drives the message shown */
  reason?: string
  country?: string
  region?: string
}

/** Paths that should NEVER be blocked even from restricted regions —
 *  legal-compliance pages (so a blocked user can still read the
 *  Terms / Privacy / restricted-page itself), health checks, and
 *  static-asset routes (caught upstream by the matcher anyway but
 *  belt-and-suspenders). */
export function isExemptPath(pathname: string): boolean {
  return (
    pathname === "/restricted"
    || pathname === "/terms"
    || pathname === "/privacy"
    || pathname === "/api/health"
    || pathname.startsWith("/_next/")
    || pathname.startsWith("/api/og/")  // OG images for shared links
  )
}
