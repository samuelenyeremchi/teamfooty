import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { getAdminAddress, getAdminWalletClient, getPublicClient } from "@/lib/chain"
import { CONTRACTS, BASE_SEPOLIA } from "@/lib/contracts"
import { BaseError, ContractFunctionRevertedError, encodeFunctionData, toFunctionSelector } from "viem"
import { isAdminSecretValid, logAdminAction, auditAdminCall } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"

export const maxDuration = 60

/**
 * POST /api/admin/diagnose-transfer
 *
 * Snapshot everything relevant to why an adminTransfer is reverting on-chain.
 * Gated on ADMIN_API_SECRET (or legacy CRON_SECRET). Pass `{ cardId, buyerId }`
 * to run a full simulation; pass nothing to just report global contract state.
 *
 * Returns contract owner, paused flag, balances on both sides, a raw eth_call
 * with the encoded adminTransfer calldata, and the simulated error (with raw
 * selector + hex data) when it reverts. Admin wallet address is intentionally
 * redacted from the response to limit blast radius if the secret leaks.
 */
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  const body = await req.json().catch(() => ({}))
  const secret = body?.secret
  const endpoint = "/api/admin/diagnose-transfer"

  if (!isAdminSecretValid(secret)) {
    await logAdminAction({ req, endpoint, payload: null, secret, status: 401, error: "Unauthorized" })
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  return auditAdminCall({ req, endpoint, body, secret }, async () => {
  const db = getServiceClient()
  const publicClient = getPublicClient()
  const adminAddress = getAdminAddress()

  const result: Record<string, unknown> = {
    chain: BASE_SEPOLIA.name,
    chainId: BASE_SEPOLIA.id,
    cardsContract: CONTRACTS.playerCards.address,
    adminIsConfigured: Boolean(adminAddress),
  }

  // 1. Contract code + selector presence check. The leading hypothesis for
  // zero-byte reverts is that adminTransfer isn't in the deployed contract's
  // dispatcher (older deployment, source added later). Search the bytecode
  // for each selector we care about. If a selector is missing, any call to
  // that function hits Solidity's default "no match" revert → empty data.
  try {
    const code = await publicClient.getCode({ address: CONTRACTS.playerCards.address })
    result.contractCodeBytes = code ? (code.length - 2) / 2 : 0
    result.contractDeployed = Boolean(code && code.length > 2)

    if (code) {
      const signatures = [
        "adminTransfer(address,address,uint256,uint256)",
        "adminBatchTransfer(address,address,uint256[],uint256[])",
        "adminMint(address,uint256,uint256)",
        "mintPack(address,uint256[])",
        "registerPlayers(uint256[],uint256[])",
        "balanceOf(address,uint256)",
        "owner()",
        "paused()",
      ]
      const selectorPresence: Record<string, { selector: string; inBytecode: boolean }> = {}
      for (const sig of signatures) {
        const selector = toFunctionSelector(sig) // 0x + 8 hex chars
        const needle = selector.slice(2).toLowerCase()
        selectorPresence[sig] = { selector, inBytecode: code.toLowerCase().includes(needle) }
      }
      result.selectorPresence = selectorPresence
    }
  } catch (e) {
    result.contractCodeError = e instanceof Error ? e.message : String(e)
  }

  // 2. owner() — must equal admin, else every admin call reverts with OwnableUnauthorizedAccount
  try {
    const owner = await publicClient.readContract({
      address: CONTRACTS.playerCards.address,
      abi: [{ name: "owner", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] }],
      functionName: "owner",
    })
    result.contractOwner = owner
    result.adminIsOwner = adminAddress?.toLowerCase() === (owner as string).toLowerCase()
  } catch (e) {
    result.ownerError = e instanceof Error ? e.message : String(e)
  }

  // 3. paused() — blocks all adminTransfer / adminMint calls
  try {
    const paused = await publicClient.readContract({
      address: CONTRACTS.playerCards.address,
      abi: [{ name: "paused", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "bool" }] }],
      functionName: "paused",
    })
    result.paused = paused
  } catch (e) {
    result.pausedError = e instanceof Error ? e.message : String(e)
  }

  // 4. Per-trade diagnosis. Accepts either DB IDs (cardId + buyerId — the
  // endpoint resolves wallets via the users table) OR raw overrides
  // (tokenId + sellerWallet + buyerWallet) when you just want to probe the
  // chain directly without DB joins.
  const cardId: string | undefined = body?.cardId
  const buyerId: string | undefined = body?.buyerId
  let tokenId: number | undefined = typeof body?.tokenId === "number" ? body.tokenId : undefined
  let sellerWallet: string | undefined = typeof body?.sellerWallet === "string" ? body.sellerWallet : undefined
  let buyerWallet: string | undefined = typeof body?.buyerWallet === "string" ? body.buyerWallet : undefined

  if (db && cardId) {
    const { data: card } = await db.from("player_cards").select("id, token_id, owner_id, player_id").eq("id", cardId).single()
    if (!card) {
      result.cardLookup = "not found"
    } else {
      const { data: users } = await db.from("users").select("id, wallet_address").in(
        "id",
        [card.owner_id, buyerId].filter(Boolean) as string[],
      )
      sellerWallet ??= users?.find((u) => u.id === card.owner_id)?.wallet_address ?? undefined
      buyerWallet ??= buyerId ? users?.find((u) => u.id === buyerId)?.wallet_address : undefined
      tokenId ??= card.token_id ?? undefined

      result.card = { id: card.id, tokenId: card.token_id, playerId: card.player_id }
    }
  }

  result.sellerWallet = sellerWallet
  result.buyerWallet = buyerWallet
  result.tokenId = tokenId

  if (tokenId != null) {
    try {
      const exists = await publicClient.readContract({
        address: CONTRACTS.playerCards.address,
        abi: [{ name: "playerExists", type: "function", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "bool" }] }],
        functionName: "playerExists",
        args: [BigInt(tokenId)],
      })
      result.playerRegisteredOnChain = exists
    } catch (e) {
      result.playerExistsError = e instanceof Error ? e.message : String(e)
    }

    try {
      const supply = await publicClient.readContract({
        address: CONTRACTS.playerCards.address,
        abi: [{ name: "remainingSupply", type: "function", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256" }] }],
        functionName: "remainingSupply",
        args: [BigInt(tokenId)],
      })
      result.remainingSupply = Number(supply)
    } catch (e) {
      result.remainingSupplyError = e instanceof Error ? e.message : String(e)
    }

    if (sellerWallet?.startsWith("0x")) {
      try {
        const bal = await publicClient.readContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "balanceOf",
          args: [sellerWallet as `0x${string}`, BigInt(tokenId)],
        })
        result.sellerBalance = Number(bal)
      } catch (e) {
        result.sellerBalanceError = e instanceof Error ? e.message : String(e)
      }
    }

    if (buyerWallet?.startsWith("0x")) {
      try {
        const bal = await publicClient.readContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "balanceOf",
          args: [buyerWallet as `0x${string}`, BigInt(tokenId)],
        })
        result.buyerBalance = Number(bal)
      } catch (e) {
        result.buyerBalanceError = e instanceof Error ? e.message : String(e)
      }
    }

    // 5. Raw eth_call with the adminTransfer calldata — this tells us
    // directly whether the function exists and what it reverts with.
    if (sellerWallet?.startsWith("0x") && buyerWallet?.startsWith("0x") && adminAddress) {
      const data = encodeFunctionData({
        abi: CONTRACTS.playerCards.abi,
        functionName: "adminTransfer",
        args: [sellerWallet as `0x${string}`, buyerWallet as `0x${string}`, BigInt(tokenId), BigInt(1)],
      })
      result.adminTransferCalldata = data

      try {
        await publicClient.call({
          account: adminAddress as `0x${string}`,
          to: CONTRACTS.playerCards.address,
          data,
        })
        result.rawCallResult = "would succeed"
      } catch (e) {
        result.rawCallResult = "reverted"
        if (e instanceof BaseError) {
          result.rawShortMessage = e.shortMessage
          const reverted = e.walk((err) => err instanceof ContractFunctionRevertedError)
          if (reverted instanceof ContractFunctionRevertedError) {
            result.rawRevertSignature = reverted.signature
            result.rawRevertData = reverted.raw
            result.rawErrorName = reverted.data?.errorName
            result.rawErrorArgs = reverted.data?.args?.map((a) => (typeof a === "bigint" ? a.toString() : a))
          }
          const meta = (e as BaseError & { metaMessages?: string[] }).metaMessages
          if (meta) result.rawMetaMessages = meta
        } else {
          result.rawRawError = e instanceof Error ? e.message : String(e)
        }
      }

      // 6. Same thing via viem's simulateContract (what our decoder uses)
      try {
        await publicClient.simulateContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "adminTransfer",
          args: [sellerWallet as `0x${string}`, buyerWallet as `0x${string}`, BigInt(tokenId), BigInt(1)],
          account: adminAddress as `0x${string}`,
        })
        result.simulateResult = "would succeed"
      } catch (e) {
        result.simulateResult = "reverted"
        if (e instanceof BaseError) {
          result.simulateShortMessage = e.shortMessage
          const reverted = e.walk((err) => err instanceof ContractFunctionRevertedError)
          if (reverted instanceof ContractFunctionRevertedError) {
            result.simulateRevertSignature = reverted.signature
            result.simulateRevertData = reverted.raw
            result.simulateErrorName = reverted.data?.errorName
            result.simulateErrorArgs = reverted.data?.args?.map((a) => (typeof a === "bigint" ? a.toString() : a))
            result.simulateReason = reverted.reason
          }
        }
      }
    }
  }

  // Walletaddress health check (no db required)
  if (adminAddress) {
    try {
      const balance = await publicClient.getBalance({ address: adminAddress as `0x${string}` })
      result.adminBalanceWei = balance.toString()
      result.adminBalanceEth = Number(balance) / 1e18
    } catch (e) {
      result.adminBalanceError = e instanceof Error ? e.message : String(e)
    }
  }

  // Consume wallet client so the nonceManager stays warm (doesn't affect anything)
  void getAdminWalletClient()

  return NextResponse.json(result, { status: 200 })
  })
}
