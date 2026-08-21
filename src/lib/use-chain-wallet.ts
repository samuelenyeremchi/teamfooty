"use client"

// Sending transactions from the user's own wallet.
//
// Until now nothing in the app did this. Every on-chain write went
// through the admin wallet on the server — minting, and an
// `adminTransfer` that could move anyone's cards. That function is
// gone, and it had to be: users hold their own cards, and no amount of
// backend convenience justifies a contract that can seize them.
//
// The consequence is that buying is a signature, not an API call. Two
// flows need it:
//
//   packs        USDG transfer to the treasury, then the server
//                verifies the hash and deals the cards
//   marketplace  approve the market, then one call that swaps the card
//                and the payment atomically
//
// ── Why viem over the raw provider ──
//
// Privy hands back an EIP-1193 provider. Encoding an ERC-20 transfer
// by hand against it is the kind of thing that works until a decimal
// changes. Wrapping it in a viem WalletClient means the same ABIs the
// server uses, the same encoding, and decoded revert reasons instead
// of "execution reverted".
//
// ── Gas ──
//
// Sponsored via the paymaster Privy applies from the dashboard, so the
// user never needs ETH. Nothing here configures that; it is a property
// of the wallet, not of the call. What this file does care about is
// the CHAIN: a connected external wallet can be on anything, and
// sending a payment on the wrong network is an irreversible way to
// lose money. Every write goes through `ensureChain` first.

import { useCallback } from "react"
import { useWallets } from "@privy-io/react-auth"
import {
  createWalletClient,
  createPublicClient,
  custom,
  http,
  type WalletClient,
  type PublicClient,
} from "viem"
import { CONTRACTS, ACTIVE_CHAIN } from "./contracts"

/** Anything the caller can show a user without translating. */
export class WalletError extends Error {
  constructor(
    message: string,
    readonly code:
      | "no_wallet"
      | "wrong_chain"
      | "rejected"
      | "insufficient_funds"
      | "failed",
  ) {
    super(message)
    this.name = "WalletError"
  }
}

/**
 * Turn a provider error into something worth showing.
 *
 * Wallets report a user closing the prompt as an error, and it is not
 * one — surfacing "execution reverted" for a cancelled signature makes
 * the app look broken when the user simply changed their mind.
 */
export function toWalletError(err: unknown): WalletError {
  const raw = err instanceof Error ? err.message : String(err)
  const lower = raw.toLowerCase()

  if (
    lower.includes("user rejected") ||
    lower.includes("user denied") ||
    lower.includes("rejected the request")
  ) {
    return new WalletError("Cancelled.", "rejected")
  }
  if (lower.includes("insufficient funds") || lower.includes("exceeds balance")) {
    return new WalletError("Not enough USDG in your wallet.", "insufficient_funds")
  }
  if (lower.includes("chain") && lower.includes("match")) {
    return new WalletError(`Switch your wallet to ${ACTIVE_CHAIN.name}.`, "wrong_chain")
  }
  return new WalletError(raw, "failed")
}

export interface ChainWallet {
  address: `0x${string}` | null
  ready: boolean
  /** A viem WalletClient on the active chain, switching the wallet
   *  there first. Exposed for the calls this file doesn't wrap —
   *  card approvals and the market's own methods. */
  getWalletClientForWrite: () => Promise<WalletClient>
  /** Read-only client against the active chain. Available even with no
   *  wallet connected — balances and allowances are public. */
  publicClient: PublicClient
  /** Move USDG. Returns the transaction hash once mined. */
  payUsdg: (to: `0x${string}`, amountUnits: bigint) => Promise<`0x${string}`>
  /** Current USDG allowance granted to `spender`. */
  usdgAllowance: (spender: `0x${string}`) => Promise<bigint>
  /** Approve `spender` for at least `amountUnits`, skipping the
   *  transaction when the allowance already covers it. */
  approveUsdg: (spender: `0x${string}`, amountUnits: bigint) => Promise<`0x${string}` | null>
  usdgBalance: () => Promise<bigint>
}

let cachedPublicClient: PublicClient | null = null
function getReadClient(): PublicClient {
  if (!cachedPublicClient) {
    cachedPublicClient = createPublicClient({
      chain: ACTIVE_CHAIN,
      transport: http(ACTIVE_CHAIN.rpcUrls.default.http[0]),
    }) as PublicClient
  }
  return cachedPublicClient
}

export function useChainWallet(): ChainWallet {
  const { wallets, ready } = useWallets()

  // The first connected wallet. Privy orders embedded wallets first,
  // which is what we want: a user who signed in with email and also
  // has MetaMask installed should pay from the wallet their cards are
  // in, not from whatever the browser injected.
  const wallet = wallets[0] ?? null
  const address = (wallet?.address as `0x${string}` | undefined) ?? null

  const getWalletClient = useCallback(async (): Promise<WalletClient> => {
    if (!wallet) throw new WalletError("Connect a wallet first.", "no_wallet")

    // Switching before building the client, not after. A client built
    // against the wrong chain will happily broadcast there.
    try {
      await wallet.switchChain(ACTIVE_CHAIN.id)
    } catch {
      throw new WalletError(
        `Your wallet needs to be on ${ACTIVE_CHAIN.name} (chain ${ACTIVE_CHAIN.id}).`,
        "wrong_chain",
      )
    }

    const provider = await wallet.getEthereumProvider()
    return createWalletClient({
      account: wallet.address as `0x${string}`,
      chain: ACTIVE_CHAIN,
      transport: custom(provider),
    })
  }, [wallet])

  const payUsdg = useCallback(
    async (to: `0x${string}`, amountUnits: bigint): Promise<`0x${string}`> => {
      if (amountUnits <= 0n) throw new WalletError("Nothing to pay.", "failed")
      const client = await getWalletClient()
      try {
        const hash = await client.writeContract({
          address: CONTRACTS.usdg.address,
          abi: CONTRACTS.usdg.abi,
          functionName: "transfer",
          args: [to, amountUnits],
          account: client.account!,
          chain: ACTIVE_CHAIN,
        })
        // Waiting for the receipt before handing the hash back. The
        // server will verify it anyway, but returning early means the
        // first claim attempt almost always races the block and comes
        // back "not confirmed yet" — which reads as a failure.
        const receipt = await getReadClient().waitForTransactionReceipt({ hash })
        if (receipt.status !== "success") {
          throw new WalletError("The payment transaction reverted.", "failed")
        }
        return hash
      } catch (err) {
        if (err instanceof WalletError) throw err
        throw toWalletError(err)
      }
    },
    [getWalletClient],
  )

  const usdgAllowance = useCallback(
    async (spender: `0x${string}`): Promise<bigint> => {
      if (!address) return 0n
      return (await getReadClient().readContract({
        address: CONTRACTS.usdg.address,
        abi: CONTRACTS.usdg.abi,
        functionName: "allowance",
        args: [address, spender],
      })) as bigint
    },
    [address],
  )

  const approveUsdg = useCallback(
    async (spender: `0x${string}`, amountUnits: bigint): Promise<`0x${string}` | null> => {
      // Skip the round trip when the existing allowance already covers
      // it. An approval the user doesn't need is a signature prompt
      // that makes the app feel like it's asking for something.
      const current = await usdgAllowance(spender)
      if (current >= amountUnits) return null

      const client = await getWalletClient()
      try {
        // Approving the exact amount rather than the usual infinite
        // allowance. This is a game, the amounts are small, and a
        // standing unlimited approval to a contract this young is a
        // worse trade than one extra prompt per purchase.
        const hash = await client.writeContract({
          address: CONTRACTS.usdg.address,
          abi: CONTRACTS.usdg.abi,
          functionName: "approve",
          args: [spender, amountUnits],
          account: client.account!,
          chain: ACTIVE_CHAIN,
        })
        await getReadClient().waitForTransactionReceipt({ hash })
        return hash
      } catch (err) {
        throw toWalletError(err)
      }
    },
    [getWalletClient, usdgAllowance],
  )

  const usdgBalance = useCallback(async (): Promise<bigint> => {
    if (!address) return 0n
    return (await getReadClient().readContract({
      address: CONTRACTS.usdg.address,
      abi: CONTRACTS.usdg.abi,
      functionName: "balanceOf",
      args: [address],
    })) as bigint
  }, [address])

  return {
    address,
    ready: ready && !!wallet,
    getWalletClientForWrite: getWalletClient,
    publicClient: getReadClient(),
    payUsdg,
    usdgAllowance,
    approveUsdg,
    usdgBalance,
  }
}
