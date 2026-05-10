// Per-user notification category preferences.
//
// User-facing categories group the underlying notification types
// into four buckets so the settings UI doesn't have to surface a
// toggle per type:
//
//   trades      — trade_sold, trade_bought
//   offers      — offer_*, barter_offer_received, barter_counter_received,
//                 barter_update
//   matches     — match_starting, round_lock_approaching
//   settlements — settlement_paid, reward_queued
//
// Storage: users.notification_prefs JSONB (migration 059).
// Default-on: missing keys = true. Only explicit `false` gates push.

import { getServiceClient } from "./supabase-server"

export const NOTIFICATION_CATEGORIES = ["trades", "offers", "matches", "settlements"] as const
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]

export type NotificationPrefs = Partial<Record<NotificationCategory, boolean>>

/**
 * Map a notification type string to its user-facing category.
 * Unknown types fall through to "matches" — the least-spammy
 * bucket — so a future type doesn't accidentally route to the
 * highest-volume category.
 */
export function categoryForType(type: string): NotificationCategory {
  switch (type) {
    case "trade_sold":
    case "trade_bought":
      return "trades"
    case "offer_received":
    case "offer_accepted":
    case "offer_countered":
    case "offer_expiring_soon":
    case "barter_offer_received":
    case "barter_counter_received":
    case "barter_update":
      return "offers"
    case "match_starting":
    case "round_lock_approaching":
    case "captain_scored":
      return "matches"
    case "settlement_paid":
    case "reward_queued":
      return "settlements"
    default:
      return "matches"
  }
}

/**
 * Read prefs for a user. Returns an empty object on missing user /
 * DB outage / etc — the caller should treat empty as "all on".
 */
export async function getNotificationPrefs(userId: string): Promise<NotificationPrefs> {
  const db = getServiceClient()
  if (!db) return {}
  const { data } = await db
    .from("users")
    .select("notification_prefs")
    .eq("id", userId)
    .maybeSingle()
  return (data?.notification_prefs as NotificationPrefs) ?? {}
}

/**
 * Default-on check. Returns true unless the user has explicitly
 * disabled the category. Used by notifyUser to gate push dispatch
 * — in-app rows always write regardless.
 */
export function isCategoryEnabled(prefs: NotificationPrefs, category: NotificationCategory): boolean {
  return prefs[category] !== false
}

/**
 * Headline copy for each category — single source of truth so the
 * settings UI and any other surface (welcome-back, onboarding) read
 * the same names.
 */
export const NOTIFICATION_CATEGORY_LABEL: Record<NotificationCategory, { title: string; sub: string }> = {
  trades: {
    title: "Trades",
    sub: "Card sold, card bought",
  },
  offers: {
    title: "Offers & barters",
    sub: "Offers received, accepted, counter-offers, barter activity",
  },
  matches: {
    title: "Match alerts",
    sub: "Squad lock reminders + your match starting",
  },
  settlements: {
    title: "Settlements & rewards",
    sub: "Stage payouts + season-zero reward unlocks",
  },
}
