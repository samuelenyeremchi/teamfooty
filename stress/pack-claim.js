// k6 scenario: 500 concurrent pack claims.
//
// Goal: find the breakpoint where Supabase connection-pool exhaustion,
// admin-wallet nonce collisions (on-chain mint), or the pack rate-limit
// (3/hr/user preset, bucketed by userId) start dominating errors.
//
// Run:
//   BASE_URL=https://teamfooty-xxx.vercel.app TOKENS_FILE=./tokens.json \
//     k6 run stress/pack-claim.js
//
// tokens.json: array of { userId, bearer } objects. One row per pre-
// provisioned test account. The script rotates through them so each
// VU claims as a distinct user (pack claim is one-per-account, so with
// the same token you'd just hit "Pack already claimed").
//
// Expected behaviour:
//   * 2xx rate ~100% as long as infra holds
//   * First failures typically: 429 (rate limit) or 500 (pool exhausted)
//   * Tail latency spike on wallet sync + on-chain mint — watch p95/p99

import http from "k6/http"
import { check, sleep } from "k6"
import { SharedArray } from "k6/data"
import { Rate, Trend } from "k6/metrics"

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000"
const TOKENS_FILE = __ENV.TOKENS_FILE || "./tokens.json"

const tokens = new SharedArray("tokens", () => JSON.parse(open(TOKENS_FILE)))

const errorRate = new Rate("errors")
const claimLatency = new Trend("claim_latency_ms", true)

export const options = {
  scenarios: {
    burst: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: 100 },   // warm-up
        { duration: "30s", target: 500 },   // burst
        { duration: "60s", target: 500 },   // sustained
        { duration: "30s", target: 0 },     // cool-down
      ],
      gracefulRampDown: "10s",
    },
  },
  thresholds: {
    // Record floors. Fail the run if these breach — real breakpoints to
    // lift in a subsequent fix pass.
    errors: ["rate<0.05"],                   // <5% errors
    "http_req_duration{status:200}": ["p(95)<5000"], // p95 <5s for happy path
  },
}

export default function () {
  if (tokens.length === 0) throw new Error("no tokens loaded")
  const row = tokens[__VU % tokens.length]

  const payload = JSON.stringify({ userId: row.userId })
  const params = {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${row.bearer}`,
    },
    tags: { name: "POST /api/pack" },
  }

  const res = http.post(`${BASE_URL}/api/pack`, payload, params)
  claimLatency.add(res.timings.duration)

  const ok = check(res, {
    "2xx or 400 Pack already claimed": (r) =>
      r.status === 200 || (r.status === 400 && String(r.body).includes("already claimed")),
  })
  errorRate.add(!ok)

  // Short think-time between claim attempts per VU.
  sleep(0.25)
}
