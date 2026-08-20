// ISO week keys — the unit the Transfer Booster drop is bucketed by.
//
// Format: "2026-W34". Sortable as a string, readable in a log, and
// stable across timezones because everything is computed in UTC.
//
// UTC matters more than it looks. The drop opens Thursday, and a
// user-local week boundary would mean someone in Auckland and someone
// in Los Angeles disagree about which week a purchase belongs to —
// which, with a per-user-per-week unique index, means one of them can
// buy twice.

/** Day-of-week the booster drop opens, in UTC. 4 = Thursday. */
export const BOOSTER_DROP_DAY_UTC = 4

/**
 * ISO-8601 week key for a date, in UTC.
 *
 * ISO weeks start Monday and belong to the year containing their
 * Thursday — which is why a date in early January can land in week 52
 * of the previous year. Worth preserving rather than approximating: an
 * off-by-one at the year boundary would let someone buy two boosters in
 * the same real week.
 */
export function weekKey(date: Date = new Date()): string {
  // Work on a UTC copy shifted to the Thursday of this ISO week.
  const d = new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  ))
  // getUTCDay: Sunday = 0. Map to ISO where Monday = 1, Sunday = 7.
  const isoDay = d.getUTCDay() === 0 ? 7 : d.getUTCDay()
  d.setUTCDate(d.getUTCDate() + 4 - isoDay)

  const isoYear = d.getUTCFullYear()
  const yearStart = new Date(Date.UTC(isoYear, 0, 1))
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)

  return `${isoYear}-W${String(week).padStart(2, "0")}`
}

/**
 * When this week's booster drop opens — Thursday 00:00 UTC of the ISO
 * week containing `date`.
 */
export function dropOpensAt(date: Date = new Date()): Date {
  const d = new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  ))
  const isoDay = d.getUTCDay() === 0 ? 7 : d.getUTCDay()
  d.setUTCDate(d.getUTCDate() + (BOOSTER_DROP_DAY_UTC - isoDay))
  return d
}

/** Has this week's drop opened yet? */
export function isDropOpen(now: Date = new Date()): boolean {
  return now.getTime() >= dropOpensAt(now).getTime()
}
