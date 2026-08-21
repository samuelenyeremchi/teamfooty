/**
 * Deploy TeamFootyRewardsPool.sol to Robinhood Chain.
 *
 * Same pattern as deploy-prize-pool.ts. Constructor is (token, owner) —
 * the season-end timestamp from the legacy PrizePool isn't part of
 * this contract; cycle settlement is owner-driven via settleCycle().
 *
 * Run:
 *   npm run compile
 *   npm run deploy:rewards-pool
 *
 * Required env (.env.local):
 *   ADMIN_PRIVATE_KEY              — wallet that pays gas to deploy.
 *   NEXT_PUBLIC_USDG_CONTRACT — token the pool holds + pays out
 *                                 (USDG — not deployed by us
 *                                    MockUSDC).
 *   PRIZE_POOL_OWNER               — Safe multi-sig that owns the pool.
 *                                    Reused from the legacy deploy
 *                                    config; the new pool is designed
 *                                    around the same trust model.
 *
 * After deploy, paste the printed address into NEXT_PUBLIC_REWARDS_POOL_CONTRACT
 * in .env.local + Vercel and redeploy the Next app.
 */
import { createWalletClient, createPublicClient, http, isHex, isAddress, getAddress } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { ACTIVE_CHAIN } from "../src/lib/contracts"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import * as dotenv from "dotenv"

dotenv.config({ path: resolve(process.cwd(), ".env.local") })
dotenv.config({ path: resolve(process.cwd(), "env.local") })

async function main() {
  const raw = process.env.ADMIN_PRIVATE_KEY
  if (!raw) throw new Error("ADMIN_PRIVATE_KEY not set (add to .env.local or export it)")
  const key = (raw.startsWith("0x") ? raw : `0x${raw}`) as `0x${string}`
  if (!isHex(key) || key.length !== 66) throw new Error("ADMIN_PRIVATE_KEY must be 32 bytes of hex")

  const tokenAddr = process.env.NEXT_PUBLIC_USDG_CONTRACT
  if (!tokenAddr || !isAddress(tokenAddr) || tokenAddr === "0x0000000000000000000000000000000000000000") {
    throw new Error("NEXT_PUBLIC_USDG_CONTRACT must be set to the USDG token address on this chain")
  }

  const ownerAddr = process.env.PRIZE_POOL_OWNER
  if (!ownerAddr || !isAddress(ownerAddr)) {
    throw new Error(
      "PRIZE_POOL_OWNER must be a valid address — set this to your Safe multi-sig, " +
      "NOT the admin EOA. The whole point of this contract is to remove single-key risk.",
    )
  }

  const account = privateKeyToAccount(key)
  const publicClient = createPublicClient({ chain: ACTIVE_CHAIN, transport: http() })
  const walletClient = createWalletClient({ account, chain: ACTIVE_CHAIN, transport: http() })

  const artifactPath = resolve("artifacts/contracts/TeamFootyRewardsPool.sol/TeamFootyRewardsPool.json")
  let artifact: { abi: unknown[]; bytecode: `0x${string}` }
  try {
    artifact = JSON.parse(readFileSync(artifactPath, "utf-8"))
  } catch (e) {
    throw new Error(`Failed to read ${artifactPath} — did you run \`npm run compile\` first?\n${(e as Error).message}`)
  }
  if (!artifact.bytecode || artifact.bytecode === "0x") {
    throw new Error("Compiled bytecode is empty. Check contracts/TeamFootyRewardsPool.sol for compile errors.")
  }

  console.log("▸ TeamFootyRewardsPool deploy")
  console.log("  network        :", ACTIVE_CHAIN.name)
  console.log("  deployer       :", account.address)
  console.log("  token (USDC)   :", getAddress(tokenAddr))
  console.log("  owner (Safe)   :", getAddress(ownerAddr))
  console.log("")

  const balance = await publicClient.getBalance({ address: account.address })
  if (balance === BigInt(0)) {
    throw new Error("Deployer wallet has 0 ETH — top up before deploying.")
  }

  const hash = await walletClient.deployContract({
    abi: artifact.abi as never,
    bytecode: artifact.bytecode,
    args: [getAddress(tokenAddr), getAddress(ownerAddr)],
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
  console.log("Deployed TeamFootyRewardsPool")
  console.log("  address        :", receipt.contractAddress)
  console.log("  block          :", receipt.blockNumber.toString())
  console.log("  gas used       :", receipt.gasUsed.toString())
  console.log("")
  console.log("Next steps:")
  console.log(`  1. Set NEXT_PUBLIC_REWARDS_POOL_CONTRACT=${receipt.contractAddress} in .env.local + Vercel`)
  console.log("  2. Redeploy the Next app so the marketplace routes the pool slice here")
  console.log("  3. (Optional) Verify on Blockscout for public source visibility:")
  console.log(`     npx hardhat verify --network robinhood ${receipt.contractAddress} ` +
    `${getAddress(tokenAddr)} ${getAddress(ownerAddr)}`)
}

main().catch((err) => {
  console.error("✖ deploy failed:", err)
  process.exit(1)
})
