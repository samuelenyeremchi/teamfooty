import { NextRequest, NextResponse, after } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"
import { balanceFaucetSchema, parseBody } from "@/lib/api-schemas"
import { FAUCET_AMOUNT, FAUCET_COOLDOWN_HOURS } from "@/lib/utils"
import { mintMockUsdc } from "@/lib/chain"

// GET /api/balance?userId=xxx — get own balance (auth required)
export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ balance: 0 })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ balance: 0 })

  // Verify the userId belongs to the authenticated user
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  const { data } = await db.from("users").select("balance").eq("id", userId).single()
  return NextResponse.json({ balance: Number(data?.balance || 0) })
}

// POST /api/balance — claim faucet (auth required)
export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    const { action, userId } = body
    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

    if (action === "faucet") {
      const v = parseBody(balanceFaucetSchema, body)
      if (v.error) return v.error
    }

    // Verify ownership — userId must belong to the authenticated user
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }
    }

    if (action === "faucet") {
      // Try atomic RPC first, fall back to direct query if RPC not deployed
      const { data: rpcResult, error: rpcErr } = await db.rpc("claim_faucet", {
        p_user_id:       userId,
        p_amount:        FAUCET_AMOUNT,
        p_cooldown_hours: FAUCET_COOLDOWN_HOURS,
      })

      if (rpcErr) {
        // RPC function may not exist yet — fall back to direct query
        logger.warn("claim_faucet RPC unavailable, using direct query", { error: rpcErr.message })

        const { data: user } = await db.from("users").select("balance").eq("id", userId).single()
        if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 })

        // Check cooldown via balance_transactions
        const { data: lastClaim } = await db.from("balance_transactions")
          .select("created_at").eq("user_id", userId).eq("type", "faucet")
          .order("created_at", { ascending: false }).limit(1).single()

        if (lastClaim) {
          const hoursSince = (Date.now() - new Date(lastClaim.created_at).getTime()) / (1000 * 60 * 60)
          if (hoursSince < FAUCET_COOLDOWN_HOURS) {
            const hoursLeft = Math.ceil(FAUCET_COOLDOWN_HOURS - hoursSince)
            return NextResponse.json({ error: `Faucet cooldown: try again in ${hoursLeft} hour${hoursLeft === 1 ? "" : "s"}` }, { status: 429 })
          }
        }

        const newBalance = Number(user.balance || 0) + FAUCET_AMOUNT
        await db.from("users").update({ balance: newBalance }).eq("id", userId)
        await db.from("balance_transactions").insert({
          user_id: userId, type: "faucet", amount: FAUCET_AMOUNT,
          description: `Claimed $${FAUCET_AMOUNT} from faucet`,
        })

        // Mint MockUSDC on-chain — use after() so Vercel keeps function alive
        const { data: userWallet } = await db.from("users").select("wallet_address").eq("id", userId).single()
        if (userWallet?.wallet_address) {
          after(async () => {
            try { const r = await mintMockUsdc(userWallet.wallet_address, FAUCET_AMOUNT); if (!r.success) logger.warn("Faucet on-chain mint failed", { error: r.error }) }
            catch (e) { logger.warn("Faucet on-chain mint error", { error: String(e) }) }
          })
        }

        return NextResponse.json({ success: true, balance: newBalance })
      }

      const result = rpcResult as { success?: boolean; error?: string; code?: string; balance?: number; hoursLeft?: number }

      if (!result?.success) {
        const status = result?.code === "COOLDOWN" ? 429 : 400
        return NextResponse.json({ error: result?.error || "Faucet claim failed" }, { status })
      }

      // Mint MockUSDC on-chain (fire-and-forget — DB is source of truth)
      const { data: userWallet } = await db.from("users").select("wallet_address").eq("id", userId).single()
      if (userWallet?.wallet_address) {
        mintMockUsdc(userWallet.wallet_address, FAUCET_AMOUNT)
          .then((r) => { if (!r.success) logger.warn("Faucet on-chain mint failed", { error: r.error }) })
          .catch((e) => logger.warn("Faucet on-chain mint error", { error: String(e) }))
      }

      return NextResponse.json({ success: true, balance: result.balance })
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  } catch (err) {
    logger.error("Balance API error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}
