// k6 scenario: pack-claim — scaled-down diagnostic run.
//
// Designed for 5 pre-provisioned test accounts. Peaks at 20 VUs so each
// account gets 3-4 concurrent claim attempts. The FIRST attempt per
// account succeeds (201 + 11 cards); subsequent attempts for that user
// return 400 "already claimed" — both count as healthy.
//
// Instruments a per-status counter so "99.86% failed" in aggregate doesn't
// hide the happy path behind one noisy denominator. Also logs the FIRST
// response body per distinct status code — that's our "are we reaching
// the app or getting 403'd by Vercel" signal.
//
// Run:
//   BASE_URL=https://teamfooty.vercel.app TOKENS_FILE=./tokens.json \
//     k6 run stress/pack-claim.js

import http from "k6/http"
import { sleep } from "k6"
import { SharedArray } from "k6/data"
import { Counter, Trend } from "k6/metrics"

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000"
const TOKENS_FILE = __ENV.TOKENS_FILE || "./tokens.json"

const tokens = new SharedArray("tokens", () => JSON.parse(open(TOKENS_FILE)))

// Per-status buckets so the final summary shows health at a glance.
const s200 = new Counter("status_200")
const s400_claimed = new Counter("status_400_already_claimed")
const s400_other = new Counter("status_400_other")
const s401 = new Counter("status_401")
const s403 = new Counter("status_403")
const s429 = new Counter("status_429")
const s500 = new Counter("status_500")
const sOther = new Counter("status_other")

// Log one sample body per distinct status — printed inline during the run
// so we see "is Vercel 403'ing us" in the first 3 seconds.
const seenBodies = new Set()

const latency = new Trend("claim_latency_ms", true)

export const options = {
  scenarios: {
    burst: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "10s", target: 5 },   // 1 VU per account
        { duration: "20s", target: 20 },  // 3-4 concurrent per account
        { duration: "10s", target: 0 },   // cool-down
      ],
      gracefulRampDown: "5s",
    },
  },
}

export default function () {
  if (tokens.length === 0) throw new Error("no tokens loaded")
  const row = tokens[__VU % tokens.length]

  const res = http.post(
    `${BASE_URL}/api/pack`,
    JSON.stringify({ userId: row.userId }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${row.bearer}`,
      },
      tags: { name: "POST /api/pack" },
    },
  )
  latency.add(res.timings.duration)

  const body = String(res.body || "")
  if (res.status === 200) s200.add(1)
  else if (res.status === 400 && body.includes("already claimed")) s400_claimed.add(1)
  else if (res.status === 400) s400_other.add(1)
  else if (res.status === 401) s401.add(1)
  else if (res.status === 403) s403.add(1)
  else if (res.status === 429) s429.add(1)
  else if (res.status === 500) s500.add(1)
  else sOther.add(1)

  // One sample body per status — helps detect Vercel ACM intercept
  // ("<!DOCTYPE html>Security Checkpoint") vs real app responses.
  if (!seenBodies.has(res.status)) {
    seenBodies.add(res.status)
    console.log(`[first_${res.status}] user=${row.userId.slice(0, 8)} body=${body.slice(0, 300)}`)
  }

  sleep(0.25)
}
