// Foundation layer for server-side on-chain operations on Base Sepolia.
//
// This file owns:
//   - Admin account caching (so viem's nonceManager keeps state across
//     concurrent requests inside the same serverless instance)
//   - The serial admin-wallet tx queue (belt-and-braces over viem's
//     per-account nonceManager — see the runOnAdminWallet block below)
//   - Helpers to get the wallet client, the public client, and the
//     admin address.
//
// Domain operations live in sibling files and re-export through this
// barrel so existing callers (`from "@/lib/chain"`) don't have to change:
//
//   chain-usdc.ts    — MockUSDC mint + transfer
//   chain-cards.ts   — ERC-1155 player card transfer/mint/batch
//   chain-rewards.ts — TeamFootyRewardsPool settle/claim/read

import { createWalletClient, createPublicClient, http } from "viem"
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts"
import { nonceManager as viemNonceManager } from "viem/nonce"
import { BASE_SEPOLIA } from "./contracts"
import { logger } from "./logger"

function getAdminKey(): `0x${string}` | null {
  const key = process.env.ADMIN_PRIVATE_KEY
  if (!key) return null
  return key.startsWith("0x") ? (key as `0x${string}`) : (`0x${key}` as `0x${string}`)
}

// Cache the admin account at module scope so viem's nonceManager preserves
// state across concurrent requests inside the same serverless instance.
// Without this, every getAdminWalletClient() call would build a fresh account
// with no nonce history, and two parallel requests would both fetch the same
// nonce via eth_getTransactionCount → "replacement transaction underpriced".
let _adminAccount: PrivateKeyAccount | null = null
function getAdminAccount(): PrivateKeyAccount | null {
  if (_adminAccount) return _adminAccount
  const key = getAdminKey()
  if (!key) return null
  _adminAccount = privateKeyToAccount(key, { nonceManager: viemNonceManager })
  return _adminAccount
}

// ============================================
// Serial admin-wallet transaction queue
// ============================================
//
// Belt-and-braces over viem's per-account nonceManager. Even though
// the cached account has its own internal nonce mutex, stress tests
// have flagged "replacement transaction underpriced" / "nonce too
// low" under concurrent load. This queue serializes every admin-wallet
// writeContract call through a single process-wide promise chain — the
// next submit waits for the prior one to broadcast before fetching its
// nonce.
//
// We wrap the SUBMIT only (writeContract), not the receipt wait:
// once a tx is in mempool, viem already has the next nonce queued;
// blocking the next submit on an unmined receipt would force every
// admin op to a ~5s critical path on Sepolia. Mempool conflicts
// (one of two concurrent submits racing for the same nonce) are
// what bite us, and serial submission eliminates that.
//
// A single failure doesn't poison the chain — the catch on `prev`
// lets subsequent tasks run regardless of upstream outcome.
//
// This is per-serverless-instance. Multiple Lambda instances each
// have their own queue; for true cross-instance correctness on
// mainnet we'd need a Redis lock or move to a dedicated tx relayer.
// For Sepolia + WC scale it's enough.

let _adminTxQueue: Promise<unknown> = Promise.resolve()
let _adminTxInflight = 0

export async function runOnAdminWallet<T>(
  label: string,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = _adminTxQueue
  _adminTxInflight++
  let release!: () => void
  const done = new Promise<void>((r) => { release = r })
  _adminTxQueue = done
  try {
    await prev
  } catch {
    // Prior task's failure shouldn't block this one; chain continues.
  }
  if (_adminTxInflight > 3) {
    logger.info("admin-wallet queue: high depth", { inflight: _adminTxInflight, label })
  }
  try {
    return await fn()
  } finally {
    _adminTxInflight--
    release()
  }
}

export function getAdminWalletClient() {
  const account = getAdminAccount()
  if (!account) return null
  return createWalletClient({
    account,
    chain: BASE_SEPOLIA,
    transport: http(process.env.BASE_SEPOLIA_RPC_URL),
  })
}

/** Get the admin wallet address (deployer/fee recipient) */
export function getAdminAddress(): string | null {
  const account = getAdminAccount()
  return account?.address ?? null
}

export function getPublicClient() {
  return createPublicClient({
    chain: BASE_SEPOLIA,
    transport: http(process.env.BASE_SEPOLIA_RPC_URL),
  })
}

// ============================================
// Domain re-exports
// ============================================
//
// Existing callers import from "@/lib/chain" directly — keep that
// working without sweeping every import site by re-exporting here.

export { mintMockUsdc, transferMockUsdc } from "./chain-usdc"
export { transferCard, mintCardToUser, mintCardsForUser, transferCardsBatch } from "./chain-cards"
export {
  simulateClaim,
  settleRewardsCycle,
  claimRewardsOnBehalf,
  readRewardsPoolBalance,
  readCompAlloc,
} from "./chain-rewards"
