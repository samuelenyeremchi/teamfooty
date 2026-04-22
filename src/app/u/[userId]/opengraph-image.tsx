import { ImageResponse } from "next/og"
import { getServiceClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import type { PlayerRank } from "@/types"

// Dynamic Open Graph image for a user's public profile. When someone
// shares teamfooty.vercel.app/u/<userId> on X / iMessage / WhatsApp /
// Slack, the unfurl shows a rendered card lineup instead of a generic
// screenshot.
//
// Runs on Vercel's edge — Next.js wires this into <meta> via the
// `opengraph-image.tsx` file convention. Satori (used by next/og)
// renders a subset of CSS, so we use inline flex + rgba strings
// rather than Tailwind classes.

// Node runtime (the default) rather than edge — lets us reuse the
// existing Supabase service client + logger without worrying about
// edge-runtime module constraints. OG image generation is slow-path
// (not on the hot request line), so node cold-start is a fine trade.
export const alt = "TeamFooty player profile"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

// Rank colour + label lookups — inlined so we don't drag utility files
// into the edge bundle. Values mirror the dark-theme palette from
// globals.css (OG images are always light-on-dark regardless of viewer
// theme; social previews inherit our brand look, not the user's).
const RANK_HEX: Record<PlayerRank, string> = {
  "world-class":  "#f59e0b",
  "elite":        "#a855f7",
  "first-team":   "#3b82f6",
  "squad-player": "#94a3b8",
}

const RANK_LABEL: Record<PlayerRank, string> = {
  "world-class":  "World Class",
  "elite":        "Elite",
  "first-team":   "First Team",
  "squad-player": "Squad Player",
}

const RANK_RANK: Record<PlayerRank, number> = {
  "world-class":  0,
  "elite":        1,
  "first-team":   2,
  "squad-player": 3,
}

export default async function OpenGraphImage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params
  const db = getServiceClient()

  // Fallback render so missing DB / bad userId still produces a branded
  // preview instead of a 500 (which some social crawlers cache forever).
  if (!db) return brandedFallback()

  const [{ data: user }, { data: cardRows }] = await Promise.all([
    db.from("users").select("display_name, weighted_score").eq("id", userId).maybeSingle(),
    db.from("player_cards").select("player_id").eq("owner_id", userId).limit(50),
  ])

  if (!user) return brandedFallback()

  // Pull the three highest-rated cards to showcase.
  const playerIds = (cardRows ?? []).map((c: { player_id: string }) => c.player_id)
  const players = playerIds
    .map((id) => getPlayerById(id))
    .filter(Boolean)
    .sort((a, b) => {
      const rankDiff = RANK_RANK[a!.rank] - RANK_RANK[b!.rank]
      if (rankDiff !== 0) return rankDiff
      return b!.rating - a!.rating
    })
    .slice(0, 3)

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: "linear-gradient(180deg, #0a0a0a 0%, #0f172a 100%)",
          padding: "64px 72px",
          fontFamily: "sans-serif",
          color: "#f1f5f9",
        }}
      >
        {/* Brand strip */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 40 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              fontSize: 32,
              fontWeight: 800,
            }}
          >
            <span>Team</span>
            <span style={{ color: "#22c55e" }}>Footy</span>
          </div>
          <span
            style={{
              fontSize: 14,
              color: "#22c55e",
              background: "rgba(34, 197, 94, 0.1)",
              padding: "4px 12px",
              borderRadius: 999,
              fontWeight: 600,
            }}
          >
            World Cup 2026
          </span>
        </div>

        {/* Name */}
        <div style={{ display: "flex", flexDirection: "column", marginBottom: 32 }}>
          <span style={{ fontSize: 22, color: "#8b94a8", letterSpacing: 2, textTransform: "uppercase" }}>
            Player profile
          </span>
          <span style={{ fontSize: 72, fontWeight: 800, letterSpacing: -1, lineHeight: 1.05, marginTop: 8 }}>
            {user.display_name || "TeamFooty Player"}
          </span>
        </div>

        {/* Top cards lineup */}
        <div style={{ display: "flex", gap: 24, marginTop: "auto" }}>
          {players.length === 0 ? (
            <span style={{ color: "#8b94a8", fontSize: 20 }}>No cards claimed yet</span>
          ) : (
            players.map((p) => (
              <div
                key={p!.id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  width: 200,
                  height: 280,
                  borderRadius: 16,
                  border: `3px solid ${RANK_HEX[p!.rank]}`,
                  background: "linear-gradient(180deg, #111827 0%, #0a0a0a 100%)",
                  padding: 20,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <span
                    style={{
                      fontSize: 56,
                      fontWeight: 900,
                      lineHeight: 1,
                      color: RANK_HEX[p!.rank],
                    }}
                  >
                    {p!.rating}
                  </span>
                  <span style={{ fontSize: 14, color: "#94a3b8", textTransform: "uppercase", letterSpacing: 1 }}>
                    {p!.position}
                  </span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
                  <span style={{ fontSize: 20, fontWeight: 700, color: "#f1f5f9" }}>
                    {p!.shortName}
                  </span>
                  <span style={{ fontSize: 14, color: "#8b94a8", marginTop: 4 }}>
                    {p!.nationality}
                  </span>
                  <span style={{ fontSize: 12, color: RANK_HEX[p!.rank], marginTop: 6, fontWeight: 600 }}>
                    {RANK_LABEL[p!.rank]}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer tag */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 32, fontSize: 16, color: "#8b94a8" }}>
          <span>teamfooty.vercel.app</span>
          <span>Fantasy football with tradeable players</span>
        </div>
      </div>
    ),
    {
      ...size,
    },
  )
}

function brandedFallback() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(180deg, #0a0a0a 0%, #0f172a 100%)",
          color: "#f1f5f9",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 72, fontWeight: 800 }}>
          <span>Team</span>
          <span style={{ color: "#22c55e" }}>Footy</span>
        </div>
        <span style={{ marginTop: 16, color: "#8b94a8", fontSize: 22 }}>
          Fantasy football · World Cup 2026
        </span>
      </div>
    ),
    { ...size },
  )
}
