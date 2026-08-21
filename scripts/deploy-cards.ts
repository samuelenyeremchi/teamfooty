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

/**
 * EIP-2981 royalty recipient.
 *
 * This used to default to the deployer's own address, with a console
 * line saying "change later via setRoyalty". Nobody changes anything
 * later. The result would have been every off-platform royalty landing
 * in the hot key that holds deploy rights — nothing to the pool,
 * nothing to the treasury.
 *
 * It is now required, and it wants TeamFootyRoyaltySplitter's address:
 * that contract applies the same 90/10 pool/treasury split the in-app
 * marketplace applies to its fee, which is what makes a sale on
 * OpenSea worth the same to the pool as a sale at home.
 *
 * Deploy order is pool → splitter → cards, because the splitter needs
 * the pool's address and this needs the splitter's.
 */
function requireRoyaltyReceiver(): `0x${string}` {
  const addr = process.env.ROYALTY_RECEIVER_ADDRESS
  if (!addr) {
    throw new Error(
      "ROYALTY_RECEIVER_ADDRESS not set.\n" +
      "  Deploy TeamFootyRoyaltySplitter first (npm run deploy:splitter) and set\n" +
      "  its address here. Defaulting this to the deployer sends every\n" +
      "  off-platform royalty to the deploy key instead of the rewards pool.",
    )
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
    throw new Error(`ROYALTY_RECEIVER_ADDRESS is not an address: ${addr}`)
  }
  return addr as `0x${string}`
}

async function main() {
  const raw = process.env.ADMIN_PRIVATE_KEY
  if (!raw) throw new Error("ADMIN_PRIVATE_KEY not set (add to .env.local or export it)")
  const key = (raw.startsWith("0x") ? raw : `0x${raw}`) as `0x${string}`
  if (!isHex(key) || key.length !== 66) throw new Error("ADMIN_PRIVATE_KEY must be 32 bytes of hex")

  const royaltyReceiver = requireRoyaltyReceiver()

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
  console.log(`Royalty recv:   ${royaltyReceiver}`)
  console.log(`Bytecode size:  ${(artifact.bytecode.length - 2) / 2} bytes`)
  console.log()

  console.log("Submitting deployment transaction...")
  const hash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    args: [BASE_URI, royaltyReceiver],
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
