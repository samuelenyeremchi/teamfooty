#!/usr/bin/env tsx
/**
 * Deploy TeamFootyMarket.sol to Robinhood Chain.
 *
 * The marketplace escrow: atomic card-for-USDG swaps with the fee split
 * enforced on-chain. Replaces the DB-brokered settlement path that
 * relied on the cards contract's owner-only adminTransfer.
 *
 * Run:
 *   npm run deploy:market
 *
 * Required env:
 *   ADMIN_PRIVATE_KEY               deployer (pays gas)
 *   NEXT_PUBLIC_USDG_CONTRACT       settlement token
 *   NEXT_PUBLIC_CARDS_CONTRACT      cards contract this market trades
 *   NEXT_PUBLIC_REWARDS_POOL_CONTRACT  fee recipient (pool share)
 *   PLATFORM_TREASURY_ADDRESS       fee recipient (operator share)
 *   MARKET_OWNER                    contract owner — use a multi-sig
 *
 * Post-deploy, in order:
 *   1. Set NEXT_PUBLIC_MARKET_CONTRACT in Vercel.
 *   2. Users approve the market on the cards contract
 *      (setApprovalForAll) before they can list. The app should prompt
 *      for this on first listing, not at signup.
 *
 * MAX_FEE_BPS is immutable once deployed. It is the number users can
 * check to know the fee will never exceed it — pick it deliberately,
 * because raising it later means a new contract and migrating every
 * live listing.
 */

import { createWalletClient, createPublicClient, http, getAddress } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import * as fs from "node:fs"
import * as path from "node:path"
import * as dotenv from "dotenv"
import { ACTIVE_CHAIN } from "../src/lib/contracts"
import { FEE_BPS, POOL_SHARE_BPS, MAX_FEE_BPS } from "../src/lib/trade-fees"

dotenv.config({ path: ".env.local" })

const ARTIFACT = path.resolve(
  process.cwd(),
  "artifacts/contracts/TeamFootyMarket.sol/TeamFootyMarket.json",
)

function requireEnv(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`${name} must be set`)
  return v
}

async function main() {
  const rawKey = requireEnv("ADMIN_PRIVATE_KEY")
  const key = (rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`) as `0x${string}`
  const account = privateKeyToAccount(key)

  const currency = getAddress(requireEnv("NEXT_PUBLIC_USDG_CONTRACT"))
  const cards = getAddress(requireEnv("NEXT_PUBLIC_CARDS_CONTRACT"))
  const rewardsPool = getAddress(requireEnv("NEXT_PUBLIC_REWARDS_POOL_CONTRACT"))
  const treasury = getAddress(requireEnv("PLATFORM_TREASURY_ADDRESS"))
  const owner = getAddress(requireEnv("MARKET_OWNER"))

  if (!fs.existsSync(ARTIFACT)) {
    throw new Error(`Artifact missing at ${ARTIFACT} — run \`npm run compile\` first`)
  }
  const artifact = JSON.parse(fs.readFileSync(ARTIFACT, "utf8"))

  const publicClient = createPublicClient({ chain: ACTIVE_CHAIN, transport: http(process.env.RPC_URL) })
  const walletClient = createWalletClient({ account, chain: ACTIVE_CHAIN, transport: http(process.env.RPC_URL) })

  const balance = await publicClient.getBalance({ address: account.address })

  console.log("Deploying TeamFootyMarket")
  console.log("  network      :", ACTIVE_CHAIN.name, `(${ACTIVE_CHAIN.id})`)
  console.log("  deployer     :", account.address)
  console.log("  balance      :", Number(balance) / 1e18, "ETH")
  console.log("  currency     :", currency)
  console.log("  cards        :", cards)
  console.log("  rewards pool :", rewardsPool)
  console.log("  treasury     :", treasury)
  console.log("  owner        :", owner)
  console.log("  fee          :", `${FEE_BPS / 100}%`, `(ceiling ${MAX_FEE_BPS / 100}% — IMMUTABLE)`)
  console.log("  pool share   :", `${POOL_SHARE_BPS / 100}% of the fee`)

  if (owner.toLowerCase() === account.address.toLowerCase()) {
    console.warn(
      "\n  ⚠ owner is the deployer EOA. The owner can pause trading and\n" +
      "    retarget fee recipients, and admin keys live in CI env. Use a\n" +
      "    multi-sig before this holds real volume.\n",
    )
  }

  const hash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode as `0x${string}`,
    args: [currency, cards, rewardsPool, treasury, MAX_FEE_BPS, FEE_BPS, POOL_SHARE_BPS, owner],
  })

  console.log("\n  tx           :", hash)
  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error(`Deploy failed — status ${receipt.status}`)
  }

  console.log("  deployed at  :", receipt.contractAddress)
  console.log("  explorer     :", `${ACTIVE_CHAIN.blockExplorers.default.url}/address/${receipt.contractAddress}`)
  console.log("\nNext:")
  console.log(`  NEXT_PUBLIC_MARKET_CONTRACT=${receipt.contractAddress}`)
  console.log("  Then prompt users for setApprovalForAll on the cards contract before their first listing.")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
