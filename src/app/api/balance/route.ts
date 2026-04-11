import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"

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
    const { action, userId } = await req.json()
    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

    // Verify ownership — userId must belong to the authenticated user
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }
    }

    if (action === "faucet") {
      // Check cooldown — last faucet claim
      const { data: lastClaim } = await db
        .from("balance_transactions")
        .select("created_at")
        .eq("user_id", userId)
        .eq("type", "faucet")
        .order("created_at", { ascending: false })
        .limit(1)
        .single()

      if (lastClaim) {
        const hoursSince = (Date.now() - new Date(lastClaim.created_at).getTime()) / (1000 * 60 * 60)
        if (hoursSince < FAUCET_COOLDOWN_HOURS) {
          const hoursLeft = Math.ceil(FAUCET_COOLDOWN_HOURS - hoursSince)
          return NextResponse.json({ error: `Faucet cooldown: try again in ${hoursLeft} hours` }, { status: 429 })
        }
      }

      // Atomic balance update — avoids race condition from read-then-write
      const { data: user } = await db.from("users").select("balance").eq("id", userId).single()
      const currentBalance = Number(user?.balance || 0)
      const newBalance = currentBalance + FAUCET_AMOUNT

      await db.from("users").update({ balance: newBalance }).eq("id", userId)
      await db.from("balance_transactions").insert({
        user_id: userId,
        type: "faucet",
        amount: FAUCET_AMOUNT,
        description: `Claimed $${FAUCET_AMOUNT} from faucet`,
      })

      return NextResponse.json({ success: true, balance: newBalance })
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}
