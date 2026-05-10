"use client"

// Branded route-level error boundary. Catches unhandled errors thrown
// in any (app) child route and renders a recovery UI instead of the
// Next default. Caught here:
//   - Unhandled exceptions inside server components, route handlers,
//     and client components mounted under app/
//   - The error gets a `.digest` server-side; logging it client-side
//     to console gives Sentry / Vercel a hook before recovery.
//
// Note: the root layout itself can't be wrapped by this boundary —
// for that we have ./global-error.tsx.

import { useEffect } from "react"
import Link from "next/link"
import { Brandmark } from "@/components/ui/brandmark"
import { Button } from "@/components/ui/button"

interface ErrorProps {
  error: Error & { digest?: string }
  // Next 16 renamed `reset` → `unstable_retry`. Same signature.
  unstable_retry: () => void
}

export default function Error({ error, unstable_retry }: ErrorProps) {
  useEffect(() => {
    // Surface to console — picked up by Sentry's browser SDK + Vercel
    // logs. The digest is the server-side hash; useful for tying
    // client error reports back to a server log line.
    console.error("[route-level error]", error.digest, error)
  }, [error])

  return (
    <main className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="border-b border-border-subtle px-5 md:px-10 pt-6 md:pt-10 pb-6">
        <div className="max-w-2xl mx-auto">
          <Link href="/" className="inline-block">
            <Brandmark variant="horizontal" size="md" />
          </Link>
        </div>
      </header>

      <div className="flex-1 flex items-center justify-center px-5 md:px-10 py-12">
        <div className="max-w-md text-center">
          <div className="eyebrow eyebrow-acid mb-3">Something went wrong</div>
          <h1 className="font-display leading-none text-text-primary text-4xl md:text-[56px] tracking-tight">
            We hit a snag
          </h1>
          <p className="mt-4 text-text-secondary text-sm md:text-[14px] leading-relaxed">
            The page failed to render. Try again, or head back home —
            your squad and cards are safe either way.
          </p>
          {error.digest && (
            <p className="mt-3 mono uppercase text-[10px] tracking-[0.14em] text-text-quaternary">
              Reference · {error.digest}
            </p>
          )}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button onClick={() => unstable_retry()}>Try again</Button>
            <Link href="/">
              <Button variant="outline">Back to home</Button>
            </Link>
          </div>
        </div>
      </div>
    </main>
  )
}
