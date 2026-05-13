// Geofenced-region disclosure page. Reached via 307 redirect from
// middleware.ts when the request's x-vercel-ip-country (or US
// region) matches an entry in BLOCKED_COUNTRIES / BLOCKED_US_REGIONS
// / BLOCKED_UA_REGIONS in lib/geo-block.ts.
//
// Tone is matter-of-fact, not apologetic — we're a digital-collectibles
// marketplace electing to operate in a clean regulatory envelope.
// Users in active-enforcement jurisdictions don't get the product
// and don't get a workaround. Tools to circumvent geo-blocks (VPN
// etc.) are mentioned in the ToS as a material breach if attempted.

import type { Metadata } from "next"
import Link from "next/link"
import { Brandmark } from "@/components/ui/brandmark"

export const metadata: Metadata = {
  title: "Not available in your region | TeamFooty",
  description: "TeamFooty is not currently available in your region.",
  robots: { index: false, follow: false },
}

interface PageProps {
  searchParams: Promise<{ r?: string }>
}

export default async function RestrictedPage({ searchParams }: PageProps) {
  const sp = await searchParams
  const reason = sp.r ?? "country"

  return (
    <main className="min-h-screen bg-background text-foreground flex items-center justify-center px-5 py-10">
      <div className="max-w-md w-full space-y-8 text-center">
        <Link href="/" className="inline-block">
          <Brandmark variant="horizontal" size="md" />
        </Link>

        <div className="space-y-3">
          <p className="mono uppercase text-[10px] tracking-[0.18em] text-primary font-semibold">
            Region not supported
          </p>
          <h1 className="font-display leading-tight text-text-primary text-3xl md:text-[40px]">
            TeamFooty isn&rsquo;t available where you are
          </h1>
        </div>

        <p className="text-text-secondary text-[15px] leading-relaxed">
          {reasonCopy(reason)}
        </p>

        <div className="pt-2 space-y-2 text-text-secondary text-[13px] leading-relaxed">
          <p>
            You can still read our{" "}
            <Link href="/terms" className="text-foreground underline decoration-dotted underline-offset-2">
              Terms of Service
            </Link>
            {" "}or{" "}
            <Link href="/privacy" className="text-foreground underline decoration-dotted underline-offset-2">
              Privacy Policy
            </Link>
            .
          </p>
          <p className="text-text-tertiary">
            Attempting to circumvent geographic restrictions is a material breach of our Terms.
          </p>
        </div>
      </div>
    </main>
  )
}

function reasonCopy(reason: string): string {
  switch (reason) {
    case "us-state":
      return "TeamFooty doesn’t offer service in your U.S. state. Daily fantasy and skill-based collectibles products are regulated state by state, and we’ve chosen not to operate in jurisdictions where that regulatory shape is unsettled."
    case "ua-region":
      return "Sanctions administered by the United Nations, the European Union, the United States, and the United Kingdom prohibit us from offering service to users in this region."
    case "country":
    default:
      return "TeamFooty operates inside a specific regulatory envelope and doesn’t offer service in your country. This may be because your jurisdiction’s gambling regulator treats real-world fantasy collectibles as pool betting, or because of sanctions regimes that prohibit service entirely."
  }
}
