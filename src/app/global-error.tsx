"use client"

// Last-resort error boundary — fires when the root layout itself
// crashes (provider failure, font loading bug, etc.) before the
// regular ./error.tsx boundary gets to mount. global-error replaces
// the root layout entirely, so it owns its own <html> + <body>.
//
// Intentionally chrome-free + framework-agnostic styling: this fires
// when something is so broken that we can't trust the design system
// or the providers. Inline styles only — no class names that depend
// on globals.css being loaded.

interface GlobalErrorProps {
  error: Error & { digest?: string }
  // Next 16 renamed `reset` → `unstable_retry`. Same signature.
  unstable_retry: () => void
}

export default function GlobalError({ error, unstable_retry }: GlobalErrorProps) {
  return (
    <html>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "2rem 1.5rem",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
          background: "#0a0a0a",
          color: "#fafafa",
          textAlign: "center",
        }}
      >
        <p style={{ fontSize: 12, letterSpacing: "0.18em", textTransform: "uppercase", color: "#a3a3a3", margin: 0 }}>
          TeamFooty · fatal error
        </p>
        <h1 style={{ fontSize: 32, fontWeight: 700, margin: "1rem 0 0.5rem", maxWidth: 480 }}>
          The app failed to load
        </h1>
        <p style={{ fontSize: 14, color: "#a3a3a3", margin: 0, maxWidth: 480, lineHeight: 1.5 }}>
          Something went wrong before we could render the page. Try
          again, or refresh the browser.
        </p>
        {error.digest && (
          <p style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: 11, color: "#737373", marginTop: "0.75rem", letterSpacing: "0.06em" }}>
            ref · {error.digest}
          </p>
        )}
        <button
          type="button"
          onClick={() => unstable_retry()}
          style={{
            marginTop: "2rem",
            padding: "0.75rem 1.5rem",
            background: "#d4ff3a",
            color: "#0a0a0a",
            border: "none",
            borderRadius: 6,
            fontSize: 14,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Try again
        </button>
      </body>
    </html>
  )
}
