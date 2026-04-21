import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { errorResponse } from "@/lib/api-errors"

// GET /api/leagues/[id] — read league + members + (placeholder) standings
//
// Day 8 primitive. Standings wiring lives in the post-sprint queue (requires
// a view that sums league-scoped scoring; WC uses global scoring only).
// For now we return members + trade count so the page renderer has
// enough to build on.
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await ctx.params
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const { data: league } = await db
      .from("leagues")
      .select("id, name, slug, mode, invite_code, max_members, is_public, season_id, payout_rules, created_at, created_by")
      .eq("id", id)
      .maybeSingle()
    if (!league) return NextResponse.json({ error: "League not found" }, { status: 404 })

    // Gate on membership for private leagues. Public ones are readable
    // by any authed user so a share link renders even before joining.
    let callerId: string | null = null
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: row } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      callerId = row?.id ?? null
    }

    const { data: members } = await db
      .from("league_members")
      .select("user_id, role, joined_at")
      .eq("league_id", league.id)

    const isMember = !!members?.some((m) => m.user_id === callerId)
    if (!league.is_public && !isMember) {
      return NextResponse.json({ error: "Not a member" }, { status: 403 })
    }

    // Enrich members with display_name.
    const userIds = (members || []).map((m) => m.user_id)
    const { data: users } = userIds.length > 0
      ? await db.from("users").select("id, display_name").in("id", userIds)
      : { data: [] }
    const nameMap = new Map((users || []).map((u) => [u.id, u.display_name]))

    const { count: tradeCount } = await db
      .from("league_trades")
      .select("*", { count: "exact", head: true })
      .eq("league_id", league.id)

    return NextResponse.json({
      league: {
        id: league.id,
        name: league.name,
        slug: league.slug,
        mode: league.mode,
        isPublic: league.is_public,
        maxMembers: league.max_members,
        seasonId: league.season_id,
        inviteCode: isMember || callerId === league.created_by ? league.invite_code : null,
        payoutRules: league.payout_rules,
        createdAt: league.created_at,
      },
      members: (members || []).map((m) => ({
        userId: m.user_id,
        displayName: nameMap.get(m.user_id) || "Unknown",
        role: m.role,
        joinedAt: m.joined_at,
      })),
      tradeCount: tradeCount ?? 0,
      // Placeholder. Filled in post-sprint when league-scoped scoring lands.
      standings: [],
    })
  } catch (err) {
    return errorResponse(err, "League read error", { leagueId: id })
  }
}
