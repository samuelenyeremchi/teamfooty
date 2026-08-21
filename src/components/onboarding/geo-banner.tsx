"use client"

import { useEffect, useState } from "react"

/**
 * Informational geo-aware banner. One-time per browser (localStorage-backed
 * dismissal). Covers three high-sensitivity regions where a fantasy /
 * trading-card mechanic can draw regulatory attention:
 *
 *   - DE / UK: national gambling frameworks cover "prize competitions"
 *     broadly; we're explicit that WC 2026 pays out cards, not cash.
 *   - US: some state legislatures (GA, AZ, NY) treat fantasy-adjacent
 *     games more cautiously. Same disclaimer.
 *
 * No hard block — purely informational per the sprint plan. Legal review
 * is post-sprint; this just ensures nobody signs up thinking there's a
 * cash jackpot.
 */

const FLAGGED_COUNTRIES = new Set(["DE", "GB", "UK"])
const FLAGGED_US_REGIONS = new Set(["GA", "AZ", "NY"])

const DISMISS_KEY = "teamfooty.geoBannerDismissed.v1"

type GeoResponse = {
  country: string | null
  region: string | null
  city: string | null
}

/**
 * Preview-only override. Skips both the /api/geo fetch and the
 * localStorage dismiss flag so /dev/preview can surface the banner
 * for any of the flagged regions on demand. Production callers
 * leave this undefined and the live geo path runs unchanged.
 */
export type GeoBannerPreview = { country: "DE" | "GB" | "UK" } | { country: "US"; region: "GA" | "AZ" | "NY" }

export function GeoBanner({ previewMode }: { previewMode?: GeoBannerPreview } = {}) {
  const [visible, setVisible] = useState(Boolean(previewMode))
  const [regionCopy, setRegionCopy] = useState<string | null>(() => {
    // Lazy init from previewMode so the banner mounts already-open
    // in the preview without a setState-in-effect.
    if (!previewMode) return null
    if (previewMode.country === "US") return copyForUsRegion(previewMode.region)
    return copyForCountry(previewMode.country)
  })

  useEffect(() => {
    if (previewMode) return  // preview drives both flags via state init
    // Skip entirely if the user already dismissed it once. Dismissal is
    // intentionally sticky per browser/device — we don't want to re-nag
    // on every visit.
    if (typeof window === "undefined") return
    if (localStorage.getItem(DISMISS_KEY) === "1") return

    let cancelled = false

    fetch("/api/geo")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: GeoResponse | null) => {
        if (cancelled || !data) return
        const country = data.country?.toUpperCase() ?? null
        const region = data.region?.toUpperCase() ?? null

        if (country && FLAGGED_COUNTRIES.has(country)) {
          setRegionCopy(copyForCountry(country))
          setVisible(true)
          return
        }

        if (country === "US" && region && FLAGGED_US_REGIONS.has(region)) {
          setRegionCopy(copyForUsRegion(region))
          setVisible(true)
        }
      })
      .catch(() => {
        // Geo check is best-effort; failing silently is correct here.
      })

    return () => { cancelled = true }
  }, [previewMode])

  const handleDismiss = () => {
    // Preview mode skips localStorage so a dismissed preview banner
    // can be re-launched from the onboarding-gates screen.
    if (!previewMode) {
      try { localStorage.setItem(DISMISS_KEY, "1") } catch {}
    }
    setVisible(false)
  }

  if (!visible || !regionCopy) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-16 left-1/2 -translate-x-1/2 z-40 max-w-lg w-[calc(100%-2rem)] bg-card border border-amber-500/40 rounded-xl px-4 py-3 shadow-xl text-left"
    >
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-foreground text-xs font-semibold mb-0.5">Regional notice</p>
          <p className="text-muted text-[12px] leading-snug">{regionCopy}</p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          className="shrink-0 text-muted hover:text-foreground text-xs transition-colors"
          aria-label="Dismiss regional notice"
        >
          Got it
        </button>
      </div>
    </div>
  )
}

// ── These strings say what is true, and nothing more ──
//
// They used to read "TeamFooty is free-to-play and awards no cash
// prizes during WC 2026 — rewards are exclusive packs + Elite cards."
// Every clause of that is now false: packs are bought with USDG,
// prize pools pay out in USDG, and there is no WC 2026 season.
//
// A stale disclaimer is worse than none. It is the one piece of copy a
// user in a regulated market is entitled to rely on, and it was
// telling them the opposite of how the product works.
//
// So these are now a plain statement of the model — packs cost money,
// competitions pay money — with no claim about how any particular
// jurisdiction classifies that. Describing the product accurately is
// something this file can do; deciding whether it is a lottery in
// Lower Saxony is not.

function copyForCountry(country: string): string {
  if (country === "DE") {
    return "Germany: prize competitions are regulated and may require age verification. TeamFooty sells card packs for USDG, and competitions pay out in USDG from a pool funded by marketplace fees. Check your local rules before playing."
  }
  if (country === "GB" || country === "UK") {
    return "UK: prize competitions are regulated under the Gambling Act 2005. TeamFooty sells card packs for USDG, and competitions pay out in USDG from a pool funded by marketplace fees. Check your local rules before playing."
  }
  return ""
}

function copyForUsRegion(region: string): string {
  const names: Record<string, string> = { GA: "Georgia", AZ: "Arizona", NY: "New York" }
  const name = names[region] || region
  return `${name}: fantasy-game rules vary by state. TeamFooty sells card packs for USDG, and competitions pay out in USDG from a pool funded by marketplace fees. Check your state's rules before playing.`
}
