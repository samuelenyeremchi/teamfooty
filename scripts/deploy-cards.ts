/**
 * Deploy TeamFootyCards.sol to Robinhood Chain with the admin wallet.
 *
 * Run:
 *   npm run compile
 *   npm run deploy:cards
 *
 * Requires ADMIN_PRIVATE_KEY in .env.local (or exported in your shell).
 *
 * Does NOT register players or migrate existing cards — that's a follow-up
 * step via the admin HTTP endpoints after you've updated the Vercel env var
 * and redeployed the Next app. See DEPLOY.md for the full walkthrough.
 */
import { createWalletClient, createPublicClient, http, isHex } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { ACTIVE_CHAIN } from "../src/lib/contracts"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import * as dotenv from "dotenv"

// Load env from .env.local (Next's local env file) so the same key the Vercel
// deployment uses also drives this deploy script.
dotenv.config({ path: resolve(process.cwd(), ".env.local") })
dotenv.config({ path: resolve(process.cwd(), "env.local") })

const BASE_URI = process.env.NEXT_PUBLIC_BASE_URI ?? "https://teamfooty.vercel.app/api/nft-metadata/"

async function main() {
  const raw = process.env.ADMIN_PRIVATE_KEY
  if (!raw) throw new Error("ADMIN_PRIVATE_KEY not set (add to .env.local or export it)")
  const key = (raw.startsWith("0x") ? raw : `0x${raw}`) as `0x${string}`
  if (!isHex(key) || key.length !== 66) throw new Error("ADMIN_PRIVATE_KEY must be 32 bytes of hex")

  const account = privateKeyToAccount(key)
  const publicClient = createPublicClient({ chain: ACTIVE_CHAIN, transport: http() })
  const walletClient = createWalletClient({ account, chain: ACTIVE_CHAIN, transport: http() })

  // Load the Hardhat build output. Fails loudly if you forgot `npm run compile`.
  const artifactPath = resolve("artifacts/contracts/TeamFootyCards.sol/TeamFootyCards.json")
  let artifact: { abi: unknown[]; bytecode: `0x${string}` }
  try {
    artifact = JSON.parse(readFileSync(artifactPath, "utf-8"))
  } catch (e) {
    throw new Error(`Missing build artifact at ${artifactPath}. Run: npm run compile\n${e instanceof Error ? e.message : String(e)}`)
  }
  if (!artifact.bytecode || artifact.bytecode === "0x") {
    throw new Error("Compiled bytecode is empty. Check contracts/TeamFootyCards.sol for compile errors.")
  }

  const balance = await publicClient.getBalance({ address: account.address })
  console.log(`Deployer:       ${account.address}`)
  console.log(`Balance:        ${Number(balance) / 1e18} ETH (${ACTIVE_CHAIN.name})`)
  console.log(`Base URI:       ${BASE_URI}`)
  console.log(`Royalty recv:   ${account.address} (deployer — change later via setRoyalty)`)
  console.log(`Bytecode size:  ${(artifact.bytecode.length - 2) / 2} bytes`)
  console.log()

  console.log("Submitting deployment transaction...")
  const hash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    args: [BASE_URI, account.address],
  })
  console.log(`Tx: ${hash}`)
  console.log("Waiting for receipt...")

  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error(`Deploy failed. Receipt status: ${receipt.status}`)
  }

  console.log()
  console.log(`Deployed to:    ${receipt.contractAddress}`)
  console.log(`Block:          ${receipt.blockNumber}`)
  console.log(`Gas used:       ${receipt.gasUsed}`)
  console.log(`Explorer:       ${ACTIVE_CHAIN.blockExplorers.default.url}/address/${receipt.contractAddress}`)
  console.log()
  console.log("==================================================================")
  console.log("NEXT STEPS")
  console.log("==================================================================")
  console.log()
  console.log(`1. Update Vercel env var:`)
  console.log(`     NEXT_PUBLIC_CARDS_CONTRACT=${receipt.contractAddress}`)
  console.log(`   (Vercel will auto-redeploy on save.)`)
  console.log()
  console.log(`2. Once deploy finishes, register all players on the new contract:`)
  console.log(`     curl -X POST https://teamfooty.vercel.app/api/admin/register-players \\`)
  console.log(`       -H 'content-type: application/json' \\`)
  console.log(`       -d '{"secret":"<CRON_SECRET>"}'`)
  console.log()
  console.log(`3. Then mint every DB-tracked card to its owner on the new contract:`)
  console.log(`     curl -X POST https://teamfooty.vercel.app/api/admin/remint-cards \\`)
  console.log(`       -H 'content-type: application/json' \\`)
  console.log(`       -d '{"secret":"<CRON_SECRET>"}'`)
  console.log()
  console.log("After step 3, new trades will actually transfer on-chain instead of")
  console.log("falling back to mint-to-buyer.")
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
