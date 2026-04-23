// k6 scenario: marketplace-buy — scaled-down diagnostic run.
//
// Designed for the same 5-account fixture scale as pack-claim. Peaks at
// 15 VUs across 3 listings → ~5 concurrent buyers per cardId, enough
// contention to exercise the `execute_card_purchase` serialization path
// without needing 100 pre-funded throwaway accounts.
//
// Invariant: exactly ONE 200-with-success per cardId. Every other VU
// contending on that card should return a structured 409 PRICE_CHANGED /
// NOT_LISTED — never a 500. `handleSummary` compares observed wins
// against `listings.length` so a double-win (RPC not serializing) jumps
// out of the run output.
//
// Instruments per-status counters + first-body-per-status logging so
// "0 wins" doesn't silently hide behind a Vercel ACM intercept or an
// auth misconfiguration.
//
// Run:
//   BASE_URL=https://teamfooty.vercel.app \
//   BUYERS_FILE=./buyers.json LISTINGS_FILE=./listings.json \
//     k6 run stress/marketplace-buy.js
//
// buyers.json: array of { userId, bearer } — 5 pre-funded buyers.
// listings.json: array of { cardId, sellerId, price } — 3 live listings
// from 3 different sellers.

import http from "k6/http"
import { sleep } from "k6"
import { SharedArray } from "k6/data"
import { Counter, Trend } from "k6/metrics"

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000"
const BUYERS_FILE = __ENV.BUYERS_FILE || "./buyers.json"
const LISTINGS_FILE = __ENV.LISTINGS_FILE || "./listings.json"

const buyers = new SharedArray("buyers", () => JSON.parse(open(BUYERS_FILE)))
const listings = new SharedArray("listings", () => JSON.parse(open(LISTINGS_FILE)))

// Per-status buckets. 200_won is the happy path (exactly one per card);
// 200_lost catches the RPC returning `{success:false}` at 200 rather
// than the preferred 409. Both are "app reached", neither is a 5xx.
const s200_won = new Counter("status_200_won")
const s200_lost = new Counter("status_200_lost")
const s400 = new Counter("status_400")
const s401 = new Counter("status_401")
const s403 = new Counter("status_403")
const s404 = new Counter("status_404")
const s409 = new Counter("status_409")
const s429 = new Counter("status_429")
const s500 = new Counter("status_500")
const sOther = new Counter("status_other")

// Log one sample body per distinct status — same diagnostic trick as
// pack-claim. Tells us in the first 3 seconds whether we're talking to
// the app or bouncing off Vercel's security checkpoint.
const seenBodies = new Set()

const latency = new Trend("buy_latency_ms", true)

export const options = {
  scenarios: {
    contention: {
      executor: "per-vu-iterations",
      vus: 15,
      iterations: 1, // each VU tries exactly once → 15 concurrent attempts
      maxDuration: "1m",
    },
  },
}

export default function () {
  if (buyers.length === 0) throw new Error("no buyers loaded")
  if (listings.length === 0) throw new Error("no listings loaded")

  const buyer = buyers[__VU % buyers.length]
  // Pile multiple VUs onto the same cardId — hot contention is the whole
  // point of this scenario.
  const target = listings[__VU % listings.length]

  const res = http.post(
    `${BASE_URL}/api/marketplace`,
    JSON.stringify({
      action: "buy",
      userId: buyer.userId,
      cardId: target.cardId,
      sellerId: target.sellerId,
      price: target.price,
    }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${buyer.bearer}`,
      },
      tags: { name: "POST /api/marketplace buy" },
    },
  )
  latency.add(res.timings.duration)

  const body = String(res.body || "")
  let parsed = null
  try { parsed = res.json() } catch { /* non-JSON body, e.g. Vercel intercept */ }

  if (res.status === 200) {
    if (parsed && parsed.success === true) s200_won.add(1)
    else s200_lost.add(1)
  } else if (res.status === 400) s400.add(1)
  else if (res.status === 401) s401.add(1)
  else if (res.status === 403) s403.add(1)
  else if (res.status === 404) s404.add(1)
  else if (res.status === 409) s409.add(1)
  else if (res.status === 429) s429.add(1)
  else if (res.status === 500) s500.add(1)
  else sOther.add(1)

  if (!seenBodies.has(res.status)) {
    seenBodies.add(res.status)
    console.log(`[first_${res.status}] buyer=${buyer.userId.slice(0, 8)} card=${target.cardId.slice(0, 8)} body=${body.slice(0, 300)}`)
  }

  sleep(0.05)
}

export function handleSummary(data) {
  const wins = data.metrics.status_200_won?.values?.count ?? 0
  const expected = listings.length
  return {
    stdout: `
=== Marketplace buy contention (diagnostic) ===
buyers           : ${buyers.length}
listings         : ${listings.length}
total VUs        : 15
expected wins    : ${expected} (one per listing)
observed wins    : ${wins}
${wins > expected ? "FAIL: observed > expected — execute_card_purchase is NOT serializing. Check the RPC transaction boundary + FOR UPDATE locks." : "OK: wins ≤ expected. Post-run sanity: SELECT card_id, COUNT(*) FROM trades GROUP BY card_id HAVING COUNT(*) > 1;"}
`,
  }
}
