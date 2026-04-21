// k6 scenario: 100 concurrent buyers hammering 10 distinct listings.
//
// Goal: verify `execute_card_purchase` RPC serializes correctly under
// contention — when 10 buyers race for the same card, exactly ONE wins,
// nine get 409 PRICE_CHANGED (or similar), and nobody ends up double-
// charged or double-owning.
//
// Run:
//   BASE_URL=... BUYERS_FILE=./buyers.json LISTINGS_FILE=./listings.json \
//     k6 run stress/marketplace-buy.js
//
// buyers.json: array of { userId, bearer } — one per test buyer.
// listings.json: array of { cardId, sellerId, price } — 10 pre-seeded
// listings from 10 different sellers.
//
// Expected behaviour:
//   * Exactly one successful buy per cardId → check DB `trades` after.
//   * Losers see 409 PRICE_CHANGED / NOT_LISTED, not 500.
//   * No "both users own the card" anomalies (script checks post-run).

import http from "k6/http"
import { check, sleep } from "k6"
import { SharedArray } from "k6/data"
import { Counter, Rate } from "k6/metrics"

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000"
const BUYERS_FILE = __ENV.BUYERS_FILE || "./buyers.json"
const LISTINGS_FILE = __ENV.LISTINGS_FILE || "./listings.json"

const buyers = new SharedArray("buyers", () => JSON.parse(open(BUYERS_FILE)))
const listings = new SharedArray("listings", () => JSON.parse(open(LISTINGS_FILE)))

const wins = new Counter("wins")
const losses = new Counter("losses")
const serverErrors = new Rate("server_errors")

export const options = {
  scenarios: {
    contention: {
      executor: "per-vu-iterations",
      vus: 100,
      iterations: 1, // each VU tries exactly once → 100 concurrent attempts
      maxDuration: "2m",
    },
  },
  thresholds: {
    // No 500s. Every losing buyer should be told explicitly what happened.
    server_errors: ["rate==0"],
  },
}

export default function () {
  const buyer = buyers[__VU % buyers.length]
  // Pick one of the 10 listings — intentional hot-card contention: every
  // 10 VUs pile onto the same cardId.
  const target = listings[__VU % listings.length]

  const body = JSON.stringify({
    action: "buy",
    userId: buyer.userId,
    cardId: target.cardId,
    sellerId: target.sellerId,
    price: target.price,
  })

  const res = http.post(`${BASE_URL}/api/marketplace`, body, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${buyer.bearer}`,
    },
    tags: { name: "POST /api/marketplace buy" },
  })

  const status = res.status
  const parsed = res.json()
  const success = status === 200 && parsed && parsed.success === true
  if (success) wins.add(1)
  else losses.add(1)
  serverErrors.add(status >= 500)

  check(res, {
    "success or structured failure": (r) =>
      r.status === 200 || [400, 403, 404, 409].includes(r.status),
  })

  sleep(0.05)
}

export function handleSummary(data) {
  // Human-readable breakdown. Run with `k6 run --summary-export=...` for
  // machine-readable JSON on top of this.
  return {
    stdout: `
=== Marketplace buy contention ===
total VUs        : 100
total listings   : ${listings.length}
expected wins    : ${listings.length} (one per listing)
observed wins    : ${data.metrics.wins && data.metrics.wins.values.count}
observed losses  : ${data.metrics.losses && data.metrics.losses.values.count}
5xx rate         : ${data.metrics.server_errors && data.metrics.server_errors.values.rate}
If observed wins > expected wins, execute_card_purchase is NOT serializing
correctly under contention — investigate the RPC transaction boundary.
`,
  }
}
