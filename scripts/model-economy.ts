#!/usr/bin/env tsx
// scripts/model-economy.ts
//
// Economy model for the S26/27 rebuild. Answers three questions that
// keep coming up while the design is still moving:
//
//   1. How big does the player pool need to be for N users?
//   2. When does each card class run dry?
//   3. What does primary pack revenue look like at each growth step?
//
// Everything is driven by the constants below. Change a price, a cap,
// a pull rate or the growth steps and re-run — that's the point of it
// being a script rather than a table in a doc that goes stale.
//
// Run:
//   npx tsx scripts/model-economy.ts
//   npx tsx scripts/model-economy.ts --eth-usd 3000
//
// No I/O, no network, no DB. Pure arithmetic over the constants.
// See docs/REBUILD_S2627.md for the decisions these encode.

// ── Assumptions ──
//
// Supply caps, pull rates and pack SKUs are imported rather than
// restated — src/lib/packs.ts is the single source of truth, and a
// model that drifts from the code it models is worse than no model.
// Only the behavioural guesses (turnover, sale price, season length)
// live here, because they are guesses.

import {
  CLASS_MAX_SUPPLY as CAP,
  CLASS_PULL_RATE as PULL,
  CARDS_PER_PLAYER_SET,
  RANKS,
  PACK_SKUS,
} from "../src/lib/packs"
import { MARKETPLACE_FEE_RATE, REWARDS_FEE_SHARE } from "../src/lib/utils"

const CLASSES = RANKS

/** Season shape + how often a given user actually lands a booster.
 *  Weekly booster supply is capped at ~10% of actives, so in
 *  expectation a user wins one every ten weeks. */
const WEEKS_PER_SEASON = 38
const BOOSTER_WIN_RATE = 0.10


/** Growth steps we're designing against. */
const GROWTH_STEPS = [100, 500, 1_000, 5_000, 10_000]

/** Assumed secondary-market churn: times per season an average card
 *  changes hands, and the average sale price in ETH. Both are guesses
 *  until there's real data — they only drive the pool projection. */
const CARD_TURNOVER_PER_SEASON = 0.5
const AVG_SALE_USDG = 8

// ── Derived ──────────────────────────────────────────────────────────

/** Cards a single user takes in over one season. */
const boosterPacksPerUser = WEEKS_PER_SEASON * BOOSTER_WIN_RATE
const cardsPerUser =
  PACK_SKUS.starter.cards + PACK_SKUS.ucl.cards + PACK_SKUS.transfer.cards * boosterPacksPerUser

/** Spend by a single user over one season, in USDG. */
const usdgPerUser =
  PACK_SKUS.starter.price + PACK_SKUS.ucl.price + PACK_SKUS.transfer.price * boosterPacksPerUser

/** Total cards mintable from a pool of N players per class. */
const cardsPerPlayerSet = CARDS_PER_PLAYER_SET

const usd = (v: number) => `$${Math.round(v).toLocaleString()}`
const n = (x: number) => Math.round(x).toLocaleString()

// ── Report ───────────────────────────────────────────────────────────

console.log("\nTeamFooty economy model   (all values USDG; 1 USDG = $1)")
console.log("=".repeat(64))

console.log("\n1. SUPPLY CONSISTENCY")
console.log("   A class runs dry after (cap / pull) x N cards dealt.")
console.log("   Equal ratios => every class exhausts on the same card.\n")
for (const c of CLASSES) {
  console.log(
    `   ${c.padEnd(14)} cap ${String(CAP[c]).padStart(3)}` +
    ` / pull ${(PULL[c] * 100).toFixed(0).padStart(2)}%` +
    ` = ${n(CAP[c] / PULL[c]).padStart(5)}`,
  )
}
const ratios = new Set(CLASSES.map((c) => CAP[c] / PULL[c]))
console.log(
  ratios.size === 1
    ? "\n   ✓ balanced — all classes exhaust together at equal counts"
    : `\n   ✗ UNBALANCED — ${ratios.size} distinct ratios; some class dies early`,
)

console.log("\n2. PER-USER INTAKE (one season)")
console.log(`   ${n(cardsPerUser)} cards · ${usd(usdgPerUser)}`)
console.log(
  `   = ${PACK_SKUS.starter.cards} starter + ${PACK_SKUS.ucl.cards} UCL` +
  ` + ${PACK_SKUS.transfer.cards}x${boosterPacksPerUser.toFixed(1)} booster` +
  `  (${WEEKS_PER_SEASON}wk x ${(BOOSTER_WIN_RATE * 100).toFixed(0)}%)`,
)

console.log("\n3. POOL SIZE REQUIRED PER GROWTH STEP")
console.log(`   ${"users".padStart(7)}${"cards".padStart(11)}${"per class".padStart(11)}${"players".padStart(9)}`)
for (const users of GROWTH_STEPS) {
  const cards = users * cardsPerUser
  const perClass = Math.ceil(cards / cardsPerPlayerSet)
  console.log(
    `   ${n(users).padStart(7)}${n(cards).padStart(11)}` +
    `${n(perClass).padStart(11)}${n(perClass * CLASSES.length).padStart(9)}`,
  )
}

console.log("\n4. USERS SUPPORTED BY A GIVEN POOL")
console.log(`   ${"per class".padStart(10)}${"players".padStart(9)}${"cards".padStart(11)}${"users".padStart(9)}`)
for (const perClass of [25, 50, 100, 200, 370]) {
  const cards = perClass * cardsPerPlayerSet
  console.log(
    `   ${n(perClass).padStart(10)}${n(perClass * CLASSES.length).padStart(9)}` +
    `${n(cards).padStart(11)}${n(cards / cardsPerUser).padStart(9)}`,
  )
}

console.log("\n5. PRIMARY PACK REVENUE (per season)")
console.log(`   ${"users".padStart(7)}${"revenue".padStart(12)}`)
for (const users of GROWTH_STEPS) {
  console.log(`   ${n(users).padStart(7)}${usd(users * usdgPerUser).padStart(12)}`)
}
console.log("\n   Split by SKU at each step:")
for (const users of GROWTH_STEPS) {
  const starter = users * PACK_SKUS.starter.price
  const ucl = users * PACK_SKUS.ucl.price
  const booster = users * PACK_SKUS.transfer.price * boosterPacksPerUser
  console.log(
    `   ${n(users).padStart(7)}  starter ${usd(starter).padStart(9)}` +
    `  ucl ${usd(ucl).padStart(9)}  boosters ${usd(booster).padStart(9)}`,
  )
}

console.log("\n6. SECONDARY MARKET + FEE SPLIT (per season)")
console.log(
  `   Assumes each card changes hands ${CARD_TURNOVER_PER_SEASON}x/season` +
  ` at ${usd(AVG_SALE_USDG)} avg.`,
)
console.log(
  `   Fee ${(MARKETPLACE_FEE_RATE * 100).toFixed(0)}% split` +
  ` ${(REWARDS_FEE_SHARE * 100).toFixed(0)}/${((1 - REWARDS_FEE_SHARE) * 100).toFixed(0)}` +
  ` pool/operator = ${(MARKETPLACE_FEE_RATE * REWARDS_FEE_SHARE * 100).toFixed(1)}% pool,` +
  ` ${(MARKETPLACE_FEE_RATE * (1 - REWARDS_FEE_SHARE) * 100).toFixed(1)}% operator of trade value.\n`,
)
console.log(`   ${"users".padStart(7)}${"volume".padStart(11)}${"pool".padStart(11)}${"operator".padStart(11)}`)
for (const users of GROWTH_STEPS) {
  const volume = users * cardsPerUser * CARD_TURNOVER_PER_SEASON * AVG_SALE_USDG
  const fees = volume * MARKETPLACE_FEE_RATE
  console.log(
    `   ${n(users).padStart(7)}${usd(volume).padStart(11)}` +
    `${usd(fees * REWARDS_FEE_SHARE).padStart(11)}${usd(fees * (1 - REWARDS_FEE_SHARE)).padStart(11)}`,
  )
}

console.log("\n7. FEE-RATE SENSITIVITY")
console.log("   Higher fee takes more per trade but suppresses trading.")
console.log("   Break-even: a 10% fee matches 5% only if volume holds")
console.log("   above half. Below that, 5% raises more for both sides.\n")
console.log(`   ${"fee".padStart(6)}${"volume held".padStart(13)}${"pool".padStart(11)}${"operator".padStart(11)}`)
const baseVolume = 1_000 * cardsPerUser * CARD_TURNOVER_PER_SEASON * AVG_SALE_USDG
for (const [fee, held] of [[0.05, 1.0], [0.10, 1.0], [0.10, 0.7], [0.10, 0.5], [0.10, 0.35]] as const) {
  const v = baseVolume * held
  const f = v * fee
  console.log(
    `   ${(fee * 100).toFixed(0).padStart(5)}%${`${(held * 100).toFixed(0)}%`.padStart(13)}` +
    `${usd(f * REWARDS_FEE_SHARE).padStart(11)}${usd(f * (1 - REWARDS_FEE_SHARE)).padStart(11)}`,
  )
}
console.log("   (at 1,000 users; 'volume held' = fraction of 5%-fee volume)")

console.log("\n8. POOL BOOTSTRAP FROM PACK SALES")
console.log("   Season 1 has no secondary market to speak of, so the pool")
console.log("   starts near empty. Diverting pack revenue seeds it.\n")
console.log(`   ${"users".padStart(7)}${"fees only".padStart(12)}${"+10% packs".padStart(12)}${"+25% packs".padStart(12)}`)
for (const users of GROWTH_STEPS) {
  const volume = users * cardsPerUser * CARD_TURNOVER_PER_SEASON * AVG_SALE_USDG
  const feePool = volume * MARKETPLACE_FEE_RATE * REWARDS_FEE_SHARE
  const packRev = users * usdgPerUser
  console.log(
    `   ${n(users).padStart(7)}${usd(feePool).padStart(12)}` +
    `${usd(feePool + packRev * 0.10).padStart(12)}${usd(feePool + packRev * 0.25).padStart(12)}`,
  )
}
console.log("")
