// Branded 404 — caught by Next when notFound() is called or a route
// resolves to a non-existent page. Default Next 404 is a bare h1 + h2;
// this gives users a path back into the app.
//
// Typical hits:
//   - /players/[playerId] calls notFound() when getPlayerById returns
//     undefined (mistyped id, retired roster pre-launch, etc.)
//   - Manual URL typos (/profile/foo, /leadeboard, etc.)
//
// No layout wrapping — the (app) group's chrome (navbar / sidebar /
// lock-banner) intentionally doesn't run here so the user sees a
// minimal escape hatch even if a chrome component itself is what
// crashed.

import type { Metadata } from "next"
import Link from "next/link"
import { Brandmark } from "@/components/ui/brandmark"
import { Button } from "@/components/ui/button"

export const metadata: Metadata = {
  title: "Not found | TeamFooty",
  robots: { index: false, follow: false },
}

export default function NotFound() {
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
          <div className="eyebrow eyebrow-acid mb-3">404 · not found</div>
          <h1 className="font-display leading-none text-text-primary text-4xl md:text-[56px] tracking-tight">
            We couldn&apos;t find that page
          </h1>
          <p className="mt-4 text-text-secondary text-sm md:text-[14px] leading-relaxed">
            The URL might be mistyped, the page may have moved, or
            the player you&apos;re looking for isn&apos;t in this
            tournament&apos;s roster.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/">
              <Button>Back to home</Button>
            </Link>
            <Link href="/team">
              <Button variant="outline">Go to team</Button>
            </Link>
          </div>
        </div>
      </div>
    </main>
  )
}
