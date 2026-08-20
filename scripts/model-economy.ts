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

// ── Assumptions ──────────────────────────────────────────────────────

/** Per-card max supply by class. Permanent once a player is
 *  registered on-chain — registerPlayer() rejects re-registration. */
const CAP = {
  "world-class": 20,
  "elite": 80,
  "first-team": 250,
  "squad-player": 650,
} as const

/** Pull rates per card. Deliberately proportional to CAP (each is
 *  rate x 1000), which is what makes every class exhaust together
 *  when player counts per class are equal. */
const PULL = {
  "world-class": 0.02,
  "elite": 0.08,
  "first-team": 0.25,
  "squad-player": 0.65,
} as const

type Klass = keyof typeof CAP
const CLASSES = Object.keys(CAP) as Klass[]

/** Pack SKUs. Prices are pre-launch placeholders. */
const PACKS = {
  starter:  { label: "Starter Pack",     cards: 11, eth: 0.0025, oncePerUser: true },
  ucl:      { label: "UCL Pack",         cards: 11, eth: 0.0025, oncePerUser: true },
  transfer: { label: "Transfer Booster", cards: 4,  eth: 0.0015, oncePerUser: false },
} as const

/** Season shape + how often a given user actually lands a booster.
 *  Weekly booster supply is capped at ~10% of actives, so in
 *  expectation a user wins one every ten weeks. */
const WEEKS_PER_SEASON = 38
const BOOSTER_WIN_RATE = 0.10

/** Marketplace fee on secondary trades. Currently routed 100% to the
 *  rewards pool — see the note this script prints at the end. */
const MARKETPLACE_FEE = 0.05

/** Growth steps we're designing against. */
const GROWTH_STEPS = [100, 500, 1_000, 5_000, 10_000]

/** Assumed secondary-market churn: times per season an average card
 *  changes hands, and the average sale price in ETH. Both are guesses
 *  until there's real data — they only drive the pool projection. */
const CARD_TURNOVER_PER_SEASON = 0.5
const AVG_SALE_ETH = 0.004

// ── Derived ──────────────────────────────────────────────────────────

const ethUsdArg = process.argv.indexOf("--eth-usd")
const ETH_USD = ethUsdArg > -1 ? Number(process.argv[ethUsdArg + 1]) : 2000

/** Cards a single user takes in over one season. */
const boosterPacksPerUser = WEEKS_PER_SEASON * BOOSTER_WIN_RATE
const cardsPerUser =
  PACKS.starter.cards + PACKS.ucl.cards + PACKS.transfer.cards * boosterPacksPerUser

/** Spend by a single user over one season. */
const ethPerUser =
  PACKS.starter.eth + PACKS.ucl.eth + PACKS.transfer.eth * boosterPacksPerUser

/** Total cards mintable from a pool of N players per class. */
const cardsPerPlayerSet = CLASSES.reduce((sum, c) => sum + CAP[c], 0)

const usd = (eth: number) => `$${Math.round(eth * ETH_USD).toLocaleString()}`
const n = (x: number) => Math.round(x).toLocaleString()

// ── Report ───────────────────────────────────────────────────────────

console.log(`\nTeamFooty economy model   (ETH = $${ETH_USD.toLocaleString()})`)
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
console.log(`   ${n(cardsPerUser)} cards · ${ethPerUser.toFixed(4)} ETH (${usd(ethPerUser)})`)
console.log(
  `   = ${PACKS.starter.cards} starter + ${PACKS.ucl.cards} UCL` +
  ` + ${PACKS.transfer.cards}x${boosterPacksPerUser.toFixed(1)} booster` +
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
console.log(`   ${"users".padStart(7)}${"ETH".padStart(10)}${"USD".padStart(12)}`)
for (const users of GROWTH_STEPS) {
  const eth = users * ethPerUser
  console.log(`   ${n(users).padStart(7)}${eth.toFixed(2).padStart(10)}${usd(eth).padStart(12)}`)
}
console.log("\n   Split by SKU at each step:")
for (const users of GROWTH_STEPS) {
  const starter = users * PACKS.starter.eth
  const ucl = users * PACKS.ucl.eth
  const booster = users * PACKS.transfer.eth * boosterPacksPerUser
  console.log(
    `   ${n(users).padStart(7)}  starter ${usd(starter).padStart(9)}` +
    `  ucl ${usd(ucl).padStart(9)}  boosters ${usd(booster).padStart(9)}`,
  )
}

console.log("\n6. REWARDS POOL FROM MARKETPLACE FEES (per season)")
console.log(
  `   Assumes each card changes hands ${CARD_TURNOVER_PER_SEASON}x/season` +
  ` at ${AVG_SALE_ETH} ETH avg.`,
)
console.log(`   ${"users".padStart(7)}${"volume ETH".padStart(12)}${"fees ETH".padStart(11)}${"pool USD".padStart(11)}`)
for (const users of GROWTH_STEPS) {
  const volume = users * cardsPerUser * CARD_TURNOVER_PER_SEASON * AVG_SALE_ETH
  const fees = volume * MARKETPLACE_FEE
  console.log(
    `   ${n(users).padStart(7)}${volume.toFixed(1).padStart(12)}` +
    `${fees.toFixed(2).padStart(11)}${usd(fees).padStart(11)}`,
  )
}

console.log("\n7. NOTE ON OPERATOR REVENUE")
console.log(`   The ${(MARKETPLACE_FEE * 100).toFixed(0)}% marketplace fee currently routes 100% to the`)
console.log("   rewards pool (REWARDS_FEE_SHARE = 1 in src/lib/utils.ts).")
console.log("   That split existed to keep the operator out of pool-betting")
console.log("   territory under the old $TF framing. With that constraint")
console.log("   gone, primary pack sales are the ONLY operator revenue —")
console.log("   and starter/UCL packs are once-per-user, so recurring")
console.log("   revenue is boosters alone. Worth revisiting the split.\n")
