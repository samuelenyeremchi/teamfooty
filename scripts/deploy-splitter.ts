/**
 * Deploy TeamFootyRoyaltySplitter to Robinhood Chain.
 *
 * This is the EIP-2981 royalty recipient for TeamFootyCards. It splits
 * every off-platform royalty 90/10 to pool/treasury — the same split
 * TeamFootyMarket applies to its in-app fee — so a card trading on
 * OpenSea funds the rewards pool exactly as much as one trading here.
 *
 * Deploy order:
 *   1. npm run deploy:rewards-pool   → NEXT_PUBLIC_REWARDS_POOL_CONTRACT
 *   2. npm run deploy:splitter       → ROYALTY_RECEIVER_ADDRESS   ← this
 *   3. npm run deploy:cards          → NEXT_PUBLIC_CARDS_CONTRACT
 *   4. npm run deploy:market
 *
 * The splitter needs the pool's address, and the cards contract needs
 * the splitter's, which is what fixes the order.
 *
 * Requires in .env.local:
 *   ADMIN_PRIVATE_KEY
 *   NEXT_PUBLIC_USDG_CONTRACT
 *   NEXT_PUBLIC_REWARDS_POOL_CONTRACT
 *   PLATFORM_TREASURY_ADDRESS
 *
 * There is no owner and nothing is configurable after deployment. If a
 * recipient is wrong, deploy a new splitter and repoint
 * TeamFootyCards.setRoyalty — do not try to fix it here.
 */
import { createWalletClient, createPublicClient, http, isHex, getAddress } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { ACTIVE_CHAIN } from "../src/lib/contracts"
import { POOL_SHARE_BPS } from "../src/lib/trade-fees"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import * as dotenv from "dotenv"

dotenv.config({ path: resolve(process.cwd(), ".env.local") })
dotenv.config({ path: resolve(process.cwd(), "env.local") })

function requireEnv(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`${name} not set (add to .env.local or export it)`)
  return v
}

async function main() {
  const raw = requireEnv("ADMIN_PRIVATE_KEY")
  const key = (raw.startsWith("0x") ? raw : `0x${raw}`) as `0x${string}`
  if (!isHex(key) || key.length !== 66) throw new Error("ADMIN_PRIVATE_KEY must be 32 bytes of hex")

  const usdg = getAddress(requireEnv("NEXT_PUBLIC_USDG_CONTRACT"))
  const pool = getAddress(requireEnv("NEXT_PUBLIC_REWARDS_POOL_CONTRACT"))
  const treasury = getAddress(requireEnv("PLATFORM_TREASURY_ADDRESS"))

  const account = privateKeyToAccount(key)
  const publicClient = createPublicClient({ chain: ACTIVE_CHAIN, transport: http() })
  const walletClient = createWalletClient({ account, chain: ACTIVE_CHAIN, transport: http() })

  const artifactPath = resolve(
    "artifacts/contracts/TeamFootyRoyaltySplitter.sol/TeamFootyRoyaltySplitter.json",
  )
  let artifact: { abi: unknown[]; bytecode: `0x${string}` }
  try {
    artifact = JSON.parse(readFileSync(artifactPath, "utf-8"))
  } catch (e) {
    throw new Error(
      `Missing build artifact at ${artifactPath}. Run: npm run compile\n` +
      `${e instanceof Error ? e.message : String(e)}`,
    )
  }
  if (!artifact.bytecode || artifact.bytecode === "0x") {
    throw new Error("Compiled bytecode is empty. Check contracts/TeamFootyRoyaltySplitter.sol.")
  }

  const balance = await publicClient.getBalance({ address: account.address })
  console.log(`Deployer:       ${account.address}`)
  console.log(`Balance:        ${Number(balance) / 1e18} ETH (${ACTIVE_CHAIN.name})`)
  console.log(`Settlement:     ${usdg} (USDG)`)
  console.log(`Rewards pool:   ${pool}`)
  console.log(`Treasury:       ${treasury}`)
  console.log(`Pool share:     ${POOL_SHARE_BPS / 100}% of every royalty`)
  console.log()

  console.log("Submitting deployment transaction...")
  const hash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    args: [usdg, pool, treasury, POOL_SHARE_BPS],
  })
  console.log(`Tx: ${hash}`)
  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error(`Deployment failed: status=${receipt.status}`)
  }

  console.log()
  console.log("✓ TeamFootyRoyaltySplitter deployed")
  console.log("  address        :", receipt.contractAddress)
  console.log("  gas used       :", receipt.gasUsed.toString())
  console.log("  explorer       :", `${ACTIVE_CHAIN.blockExplorers.default.url}/address/${receipt.contractAddress}`)
  console.log()
  console.log("Next steps:")
  console.log(`  1. Set ROYALTY_RECEIVER_ADDRESS=${receipt.contractAddress} in .env.local`)
  console.log("  2. npm run deploy:cards — it reads that variable and will refuse without it")
  console.log("  3. On OpenSea, set Creator Earnings to 10% and point it at this address")
  console.log("     (or split it across the pool + treasury wallets directly — OpenSea")
  console.log("      supports multiple payout wallets, which skips this contract entirely")
  console.log("      for OpenSea sales while it still catches every other marketplace)")
}

main().catch((err) => {
  console.error("✖ deploy failed:", err)
  process.exit(1)
})
