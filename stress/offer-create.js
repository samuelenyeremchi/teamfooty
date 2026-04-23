// k6 scenario: offer-create — scaled-down diagnostic run.
//
// Designed for the same 5-account fixture scale as pack-claim. Peaks at
// 20 VUs over ~10 players → each buyer issues far more than 20/min so
// the Upstash trade-preset rate limit should kick in partway through.
// 429s from that limiter are EXPECTED and healthy — the signal we care
// about is that they come back structured (with Retry-After), not as
// raw 5xx stack traces from the uniqueness index (23505).
//
// Instruments per-status counters so "most requests were 429" doesn't
// look like failure. 400_duplicate (uniqueness collision → structured)
// is separated from 400_other because the uniqueness path was the
// Day 9 sprint's #1 concern for this endpoint.
//
// Run:
//   BASE_URL=https://teamfooty.vercel.app \
//   BUYERS_FILE=./buyers.json PLAYERS_FILE=./players.json \
//     k6 run stress/offer-create.js
//
// buyers.json: array of { userId, bearer } — 5 pre-funded buyers.
// players.json: array of player_id strings — ~10 players to offer on.

import http from "k6/http"
import { sleep } from "k6"
import { SharedArray } from "k6/data"
import { Counter, Trend } from "k6/metrics"

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000"
const BUYERS_FILE = __ENV.BUYERS_FILE || "./buyers.json"
const PLAYERS_FILE = __ENV.PLAYERS_FILE || "./players.json"

const buyers = new SharedArray("buyers", () => JSON.parse(open(BUYERS_FILE)))
const players = new SharedArray("players", () => JSON.parse(open(PLAYERS_FILE)))

// Per-status buckets. 400_duplicate isolates the uniqueness-collision
// path — that one is what migration-013's create_open_offer is meant
// to return cleanly. A bubble-up of 23505 would land in s500.
const s200 = new Counter("status_200")
const s400_duplicate = new Counter("status_400_duplicate")
const s400_other = new Counter("status_400_other")
const s401 = new Counter("status_401")
const s403 = new Counter("status_403")
const s429 = new Counter("status_429")
const s500 = new Counter("status_500")
const sOther = new Counter("status_other")

// Retry-After presence on 429s is a separate concern from the count.
// Count them so we can assert "every 429 had Retry-After" post-run.
const s429_with_retry_after = new Counter("status_429_with_retry_after")

// Log one sample body per distinct status — same trick as pack-claim.
const seenBodies = new Set()

const latency = new Trend("offer_latency_ms", true)

export const options = {
  scenarios: {
    write_pressure: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "10s", target: 5 },   // 1 VU per buyer
        { duration: "30s", target: 20 },  // 4 concurrent per buyer — above the 20/min preset
        { duration: "10s", target: 0 },   // cool-down
      ],
      gracefulRampDown: "5s",
    },
  },
}

export default function () {
  if (buyers.length === 0) throw new Error("no buyers loaded")
  if (players.length === 0) throw new Error("no players loaded")

  const buyer = buyers[__VU % buyers.length]
  // Spread offers across the player pool so the uniqueness index gets
  // exercised (collisions on overlap) while still hitting the broader
  // insert path.
  const player = players[(__VU + __ITER) % players.length]

  const res = http.post(
    `${BASE_URL}/api/marketplace`,
    JSON.stringify({
      action: "create-open-offer",
      userId: buyer.userId,
      playerId: player,
      pricePerCard: 1 + (__VU % 5), // $1–$5 spread
      quantity: 1,
    }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${buyer.bearer}`,
      },
      tags: { name: "POST /api/marketplace create-open-offer" },
    },
  )
  latency.add(res.timings.duration)

  const body = String(res.body || "")
  const bodyLower = body.toLowerCase()

  if (res.status === 200) s200.add(1)
  else if (res.status === 400 && (bodyLower.includes("duplicate") || bodyLower.includes("already"))) s400_duplicate.add(1)
  else if (res.status === 400) s400_other.add(1)
  else if (res.status === 401) s401.add(1)
  else if (res.status === 403) s403.add(1)
  else if (res.status === 429) {
    s429.add(1)
    if (res.headers["Retry-After"] || res.headers["retry-after"]) s429_with_retry_after.add(1)
  } else if (res.status === 500) s500.add(1)
  else sOther.add(1)

  if (!seenBodies.has(res.status)) {
    seenBodies.add(res.status)
    console.log(`[first_${res.status}] buyer=${buyer.userId.slice(0, 8)} player=${player} body=${body.slice(0, 300)}`)
  }

  sleep(0.1)
}

export function handleSummary(data) {
  const all429 = data.metrics.status_429?.values?.count ?? 0
  const goodRA = data.metrics.status_429_with_retry_after?.values?.count ?? 0
  const s500 = data.metrics.status_500?.values?.count ?? 0
  return {
    stdout: `
=== Offer-create write pressure (diagnostic) ===
buyers              : ${buyers.length}
players             : ${players.length}
peak VUs            : 20
200 accepted        : ${data.metrics.status_200?.values?.count ?? 0}
400 duplicate       : ${data.metrics.status_400_duplicate?.values?.count ?? 0}
400 other           : ${data.metrics.status_400_other?.values?.count ?? 0}
429 rate-limited    : ${all429}${all429 > 0 ? ` (with Retry-After: ${goodRA}/${all429})` : ""}
500 server errors   : ${s500}
${s500 > 0 ? "FAIL: 500s present — a 23505 duplicate-key or similar may be bubbling up. Inspect the first_500 body above." : "OK: no 5xx."}
${all429 > 0 && goodRA < all429 ? "WARN: some 429s missing Retry-After — check src/lib/rate-limit.ts Upstash wrapper." : ""}
`,
  }
}
