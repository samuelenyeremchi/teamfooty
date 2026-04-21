// k6 scenario: 200 concurrent offer creations across ~50 players.
//
// Goal: exercise `create_open_offer` RPC under write pressure and verify
// the uniqueness constraint (one open offer per buyer × player) holds
// without spurious 500s. Also tests Upstash rate-limit behaviour: the
// trade preset is 20/min, so we expect some 429s at this volume — they
// should come back with a clean Retry-After header, not a stack trace.
//
// Run:
//   BASE_URL=... BUYERS_FILE=./buyers.json PLAYERS_FILE=./players.json \
//     k6 run stress/offer-create.js
//
// buyers.json: array of { userId, bearer }
// players.json: array of player_id strings to offer on

import http from "k6/http"
import { check, sleep } from "k6"
import { SharedArray } from "k6/data"
import { Counter, Rate } from "k6/metrics"

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000"
const BUYERS_FILE = __ENV.BUYERS_FILE || "./buyers.json"
const PLAYERS_FILE = __ENV.PLAYERS_FILE || "./players.json"

const buyers = new SharedArray("buyers", () => JSON.parse(open(BUYERS_FILE)))
const players = new SharedArray("players", () => JSON.parse(open(PLAYERS_FILE)))

const rateLimited = new Counter("rate_limited")
const accepted = new Counter("accepted")
const serverErrors = new Rate("server_errors")

export const options = {
  scenarios: {
    write_pressure: {
      executor: "ramping-vus",
      startVUs: 10,
      stages: [
        { duration: "15s", target: 200 },
        { duration: "45s", target: 200 },
        { duration: "15s", target: 0 },
      ],
    },
  },
  thresholds: {
    server_errors: ["rate==0"],
  },
}

export default function () {
  const buyer = buyers[__VU % buyers.length]
  // Distribute offers across the player pool so we stress uniqueness on a
  // subset (collisions) while still exercising the insert path broadly.
  const player = players[(__VU + __ITER) % players.length]

  const body = JSON.stringify({
    action: "create-open-offer",
    userId: buyer.userId,
    playerId: player,
    pricePerCard: 1 + (__VU % 5), // $1–$5 spread
    quantity: 1,
  })

  const res = http.post(`${BASE_URL}/api/marketplace`, body, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${buyer.bearer}`,
    },
    tags: { name: "POST /api/marketplace create-open-offer" },
  })

  if (res.status === 429) rateLimited.add(1)
  else if (res.status === 200) accepted.add(1)
  serverErrors.add(res.status >= 500)

  check(res, {
    "clean outcome (200 / 400 / 429)": (r) =>
      r.status === 200 || r.status === 400 || r.status === 429,
  })

  sleep(0.1)
}
