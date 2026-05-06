import { ImageResponse } from "next/og"

// Site-wide default OG image — used for the landing page unfurl on X /
// iMessage / WhatsApp / Slack. Dynamic routes (/u/[userId]) override
// this via their own opengraph-image.tsx so the preview always
// reflects what you're actually sharing.

// Node runtime (default). No DB access on this one, but keeping the
// runtime consistent with /u/[userId]/opengraph-image.tsx avoids two
// different cold-start profiles for the same feature.
export const alt = "TeamFooty — play fantasy, own your players · World Cup 2026"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

export default async function RootOG() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "linear-gradient(135deg, #0a0a0a 0%, #0f172a 60%, #14532d 100%)",
          padding: "72px 96px",
          fontFamily: "sans-serif",
          color: "#f1f5f9",
        }}
      >
        {/* Brand */}
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ display: "flex", fontSize: 36, fontWeight: 800, letterSpacing: -0.5 }}>
            <span>Team</span>
            <span style={{ color: "#4d7cff" }}>Footy</span>
          </div>
          <span
            style={{
              fontSize: 16,
              color: "#4d7cff",
              background: "rgba(77, 124, 255, 0.12)",
              padding: "6px 14px",
              borderRadius: 999,
              fontWeight: 600,
            }}
          >
            World Cup 2026
          </span>
        </div>

        {/* Headline */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <span
            style={{
              fontSize: 96,
              fontWeight: 800,
              letterSpacing: -2,
              lineHeight: 1.02,
            }}
          >
            Play fantasy.
          </span>
          <span
            style={{
              fontSize: 96,
              fontWeight: 800,
              letterSpacing: -2,
              lineHeight: 1.02,
              background: "linear-gradient(135deg, #4d7cff, #a855f7, #f59e0b)",
              backgroundClip: "text",
              color: "transparent",
              // @ts-expect-error webkit-specific property supported by Satori
              "-webkit-background-clip": "text",
              "-webkit-text-fill-color": "transparent",
            }}
          >
            Own your players.
          </span>
        </div>

        {/* Two pill stats — "Free to play" dropped, implied by
            "Claim free pack" CTA elsewhere. */}
        <div style={{ display: "flex", gap: 32, fontSize: 24 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 48, fontWeight: 800 }}>11</span>
            <span style={{ fontSize: 18, color: "#8b94a8", marginTop: 2 }}>cards per pack</span>
          </div>
          <div style={{ width: 1, background: "rgba(255,255,255,0.12)" }} />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 48, fontWeight: 800 }}>48</span>
            <span style={{ fontSize: 18, color: "#8b94a8", marginTop: 2 }}>World Cup teams</span>
          </div>
        </div>
      </div>
    ),
    { ...size },
  )
}
