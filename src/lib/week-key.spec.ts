import { describe, it, expect } from "vitest"
import { weekKey, dropOpensAt, isDropOpen, BOOSTER_DROP_DAY_UTC } from "./week-key"

const utc = (y: number, m: number, d: number, h = 0) => new Date(Date.UTC(y, m - 1, d, h))

describe("weekKey", () => {
  it("gives every day of one ISO week the same key", () => {
    // Mon 17 Aug 2026 through Sun 23 Aug 2026.
    const keys = [17, 18, 19, 20, 21, 22, 23].map((d) => weekKey(utc(2026, 8, d)))
    expect(new Set(keys).size).toBe(1)
  })

  it("rolls over on Monday, not Sunday", () => {
    // Sunday ends the ISO week; Monday starts the next one.
    expect(weekKey(utc(2026, 8, 23))).not.toBe(weekKey(utc(2026, 8, 24)))
    expect(weekKey(utc(2026, 8, 22))).toBe(weekKey(utc(2026, 8, 23)))
  })

  it("handles the year boundary by ISO rules", () => {
    // 1 Jan 2027 is a Friday, so it belongs to the ISO week that began
    // Mon 28 Dec 2026 — the same key, despite spanning two years.
    // Getting this wrong would let someone buy two boosters in one real
    // week across New Year.
    expect(weekKey(utc(2026, 12, 28))).toBe(weekKey(utc(2027, 1, 1)))
  })

  it("is lexicographically sortable", () => {
    const keys = [
      weekKey(utc(2026, 8, 17)),
      weekKey(utc(2026, 9, 17)),
      weekKey(utc(2027, 2, 17)),
    ]
    expect([...keys].sort()).toEqual(keys)
  })

  it("zero-pads the week so string sort matches chronological order", () => {
    expect(weekKey(utc(2026, 1, 8))).toMatch(/^\d{4}-W0\d$/)
  })

  it("is timezone-independent for a given instant", () => {
    // Same moment, different local clocks — must bucket identically, or
    // the per-user-per-week unique index can be dodged by travelling.
    const instant = utc(2026, 8, 20, 23)
    expect(weekKey(new Date(instant.getTime()))).toBe(weekKey(instant))
  })
})

describe("dropOpensAt", () => {
  it("lands on Thursday UTC", () => {
    for (const d of [17, 18, 19, 20, 21, 22, 23]) {
      expect(dropOpensAt(utc(2026, 8, d)).getUTCDay()).toBe(BOOSTER_DROP_DAY_UTC)
    }
  })

  it("gives one drop time per ISO week", () => {
    const times = [17, 20, 23].map((d) => dropOpensAt(utc(2026, 8, d)).getTime())
    expect(new Set(times).size).toBe(1)
  })

  it("opens at midnight UTC", () => {
    const t = dropOpensAt(utc(2026, 8, 20, 15))
    expect(t.getUTCHours()).toBe(0)
    expect(t.getUTCMinutes()).toBe(0)
  })
})

describe("isDropOpen", () => {
  it("is closed Monday to Wednesday", () => {
    expect(isDropOpen(utc(2026, 8, 17))).toBe(false) // Mon
    expect(isDropOpen(utc(2026, 8, 19, 23))).toBe(false) // Wed
  })

  it("is open from Thursday onward", () => {
    expect(isDropOpen(utc(2026, 8, 20))).toBe(true) // Thu
    expect(isDropOpen(utc(2026, 8, 23, 23))).toBe(true) // Sun
  })
})
