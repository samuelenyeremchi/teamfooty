/**
 * Deploy TeamFootyPrizePool.sol to Base Sepolia.
 *
 * The prize-pool contract is the on-chain escrow that holds marketplace
 * fees (the 2.5% prize-pool share of each trade) and pays winners out via
 * a merkle-published distribution at season end. `owner` MUST be a Safe
 * multi-sig — do NOT deploy with the admin EOA as owner; the whole point
 * of routing through this contract is to remove the single-key risk.
 *
 * Run:
 *   npm run compile
 *   npx tsx scripts/deploy-prize-pool.ts
 *
 * Required env (.env.local):
 *   ADMIN_PRIVATE_KEY            — wallet that pays gas to deploy (kept off-chain after).
 *   NEXT_PUBLIC_MOCK_USDC_CONTRACT — token the pool holds + pays out.
 *   PRIZE_POOL_OWNER             — Safe multi-sig address that will own the pool.
 *
 * Optional env:
 *   PRIZE_POOL_SEASON_END        — UNIX timestamp (seconds). Defaults to 2026-07-20 00:00 UTC,
 *                                  i.e. one day after the WC 2026 final on July 19.
 *
 * After deploy, paste the printed address into NEXT_PUBLIC_PRIZE_POOL_CONTRACT in
 * .env.local + Vercel and redeploy the Next app.
 */
import { createWalletClient, createPublicClient, http, isHex, isAddress, getAddress } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { baseSepolia } from "viem/chains"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import * as dotenv from "dotenv"

dotenv.config({ path: resolve(process.cwd(), ".env.local") })
dotenv.config({ path: resolve(process.cwd(), "env.local") })

// Default season-end: 2026-07-20 00:00 UTC (day after WC final).
// Stays a constant so a fat-fingered env doesn't accidentally let payouts run
// during the tournament — the user has to override deliberately.
const DEFAULT_SEASON_END_ISO = "2026-07-20T00:00:00Z"

async function main() {
  const raw = process.env.ADMIN_PRIVATE_KEY
  if (!raw) throw new Error("ADMIN_PRIVATE_KEY not set (add to .env.local or export it)")
  const key = (raw.startsWith("0x") ? raw : `0x${raw}`) as `0x${string}`
  if (!isHex(key) || key.length !== 66) throw new Error("ADMIN_PRIVATE_KEY must be 32 bytes of hex")

  const tokenAddr = process.env.NEXT_PUBLIC_MOCK_USDC_CONTRACT
  if (!tokenAddr || !isAddress(tokenAddr) || tokenAddr === "0x0000000000000000000000000000000000000000") {
    throw new Error("NEXT_PUBLIC_MOCK_USDC_CONTRACT must be set to the deployed MockUSDC address")
  }

  const ownerAddr = process.env.PRIZE_POOL_OWNER
  if (!ownerAddr || !isAddress(ownerAddr)) {
    throw new Error(
      "PRIZE_POOL_OWNER must be a valid address — set this to your Safe multi-sig, " +
      "NOT the admin EOA. The whole point of this contract is to remove single-key risk.",
    )
  }

  const seasonEndOverride = process.env.PRIZE_POOL_SEASON_END
  const seasonEnd = seasonEndOverride
    ? BigInt(seasonEndOverride)
    : BigInt(Math.floor(new Date(DEFAULT_SEASON_END_ISO).getTime() / 1000))
  const nowSec = BigInt(Math.floor(Date.now() / 1000))
  if (seasonEnd <= nowSec) {
    throw new Error(`PRIZE_POOL_SEASON_END (${seasonEnd}) must be in the future (now=${nowSec})`)
  }

  const account = privateKeyToAccount(key)
  const publicClient = createPublicClient({ chain: baseSepolia, transport: http() })
  const walletClient = createWalletClient({ account, chain: baseSepolia, transport: http() })

  // Load the Hardhat build output. Fails loudly if you forgot `npm run compile`.
  const artifactPath = resolve("artifacts/contracts/TeamFootyPrizePool.sol/TeamFootyPrizePool.json")
  let artifact: { abi: unknown[]; bytecode: `0x${string}` }
  try {
    artifact = JSON.parse(readFileSync(artifactPath, "utf8"))
  } catch (e) {
    throw new Error(`Failed to read ${artifactPath} — did you run \`npm run compile\` first?\n${(e as Error).message}`)
  }

  console.log("▸ TeamFooty Prize Pool deploy")
  console.log("  network        :", baseSepolia.name)
  console.log("  deployer       :", account.address)
  console.log("  token (USDC)   :", getAddress(tokenAddr))
  console.log("  season end     :", new Date(Number(seasonEnd) * 1000).toISOString(), `(${seasonEnd})`)
  console.log("  owner (Safe)   :", getAddress(ownerAddr))
  console.log("")

  // Sanity: deployer must have some ETH for gas.
  const balance = await publicClient.getBalance({ address: account.address })
  if (balance === BigInt(0)) {
    throw new Error("Deployer wallet has 0 ETH — top up before deploying.")
  }

  const hash = await walletClient.deployContract({
    abi: artifact.abi as never,
    bytecode: artifact.bytecode,
    args: [getAddress(tokenAddr), seasonEnd, getAddress(ownerAddr)],
  })

  console.log("▸ deploy tx :", hash)
  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status !== "success") {
    throw new Error("Deploy transaction reverted on-chain")
  }
  if (!receipt.contractAddress) {
    throw new Error("No contractAddress in receipt")
  }

  console.log("")
  console.log("✔ Deployed TeamFootyPrizePool")
  console.log("  address        :", receipt.contractAddress)
  console.log("  block          :", receipt.blockNumber.toString())
  console.log("  gas used       :", receipt.gasUsed.toString())
  console.log("")
  console.log("Next steps:")
  console.log("  1. Set NEXT_PUBLIC_PRIZE_POOL_CONTRACT=" + receipt.contractAddress + " in .env.local + Vercel")
  console.log("  2. Redeploy the Next app so settleTrade routes the 2.5% pool share here")
  console.log("  3. Verify on Basescan if you want public source visibility:")
  console.log("     npx hardhat verify --network baseSepolia " + receipt.contractAddress + " " +
    `${getAddress(tokenAddr)} ${seasonEnd} ${getAddress(ownerAddr)}`)
}

main().catch((err) => {
  console.error("✖ deploy failed:", err)
  process.exit(1)
})
