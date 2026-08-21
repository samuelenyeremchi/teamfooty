// The launch gate.
//
// `LAUNCH_AT` is 1 September and every countdown in the product reads
// from it — the landing page, the dashboard, the leaderboard's empty
// state. All three tell a visitor the doors open then.
//
// Nothing enforced it. `isLaunched()` was defined in utils.ts and
// called from exactly zero places, so the countdowns were decoration
// over endpoints that would happily take someone's USDG today. This
// closes that.
//
// ── Why the date is load-bearing ──
//
// It isn't a marketing date. The top-five leagues' summer transfer
// window shuts at the end of August, and the roster is built from a
// squad list. Selling a pack on 30 August means selling cards for
// players who sign somewhere else on the 31st — a card whose club is
// wrong, in a competition it is no longer eligible for, bought with
// real money. The gate is what stops that being possible rather than
// merely unlikely.
//
// ── What is gated, and what deliberately isn't ──
//
// Gated: anything that takes money or moves a card. Pack quotes, pack
// claims, listings, purchases.
//
// Not gated: signing up, funding a wallet, browsing the catalogue,
// reading fixtures. Someone who arrives on 28 August should be able to
// create an account and have USDG sitting ready — arriving early is
// what we want, and a wall in front of the funnel throws it away.

import { isLaunched, LAUNCH_AT } from "./utils"

/**
 * Bypass for pre-launch testing against production data.
 *
 * Deliberately an environment variable rather than an admin header:
 * flipping it is a deploy, which is visible, rather than a request
 * anyone holding a stale admin secret can make. Unset in production
 * until launch day, when it becomes irrelevant.
 */
function bypassEnabled(): boolean {
  return process.env.LAUNCH_GATE_BYPASS === "1"
}

/** Are the money paths open? */
export function isOpenForBusiness(now: Date = new Date()): boolean {
  return bypassEnabled() || isLaunched(now)
}

export interface ClosedResponse {
  error: string
  code: "PRE_LAUNCH"
  opensAt: string
}

/**
 * The refusal body, or null when we're open.
 *
 * Returns data rather than a NextResponse so the callers stay in
 * charge of their own status codes and logging shape, and so this
 * stays testable without a request object.
 *
 * 503 is the right status for the callers to use: the capability
 * exists and is coming back, which is what a client should tell the
 * user. 403 would read as "you specifically may not", and 404 as
 * "this was never here".
 */
export function launchGate(now: Date = new Date()): ClosedResponse | null {
  if (isOpenForBusiness(now)) return null
  return {
    error:
      "TeamFooty opens on 1 September. Packs and the marketplace go live then — the squads aren't final until the transfer window shuts, and we're not selling you a card for a player who's about to move.",
    code: "PRE_LAUNCH",
    opensAt: LAUNCH_AT.toISOString(),
  }
}
