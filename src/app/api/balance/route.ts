import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"
import { balanceFaucetSchema, parseBody } from "@/lib/api-schemas"

const FAUCET_AMOUNT = 100 // $100 mock USDC per claim
const FAUCET_COOLDOWN_HOURS = 24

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
      // Atomic faucet claim via Postgres RPC — prevents double-claim race condition
      const { data: rpcResult, error: rpcErr } = await db.rpc("claim_faucet", {
        p_user_id:       userId,
        p_amount:        FAUCET_AMOUNT,
        p_cooldown_hours: FAUCET_COOLDOWN_HOURS,
      })

      if (rpcErr) {
        logger.error("claim_faucet RPC error", { error: rpcErr.message, userId })
        return NextResponse.json({ error: "Faucet claim failed. Please try again." }, { status: 500 })
      }

      const result = rpcResult as { success?: boolean; error?: string; code?: string; balance?: number; hoursLeft?: number }

      if (!result?.success) {
        const status = result?.code === "COOLDOWN" ? 429 : 400
        return NextResponse.json({ error: result?.error || "Faucet claim failed" }, { status })
      }

      return NextResponse.json({ success: true, balance: result.balance })
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  } catch (err) {
    logger.error("Balance API error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}
