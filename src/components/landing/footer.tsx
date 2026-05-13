import Link from "next/link"
import { Brandmark } from "@/components/ui/brandmark"

const SUPPORT_EMAIL = "support@teamfooty.app"
const FEEDBACK_EMAIL = "feedback@teamfooty.app"

export function Footer() {
  return (
    <footer className="border-t border-card-border py-12 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-6 text-center sm:text-left">
          <div className="flex flex-col items-center sm:items-start gap-2">
            <Brandmark variant="horizontal" size="md" />
            <p className="text-muted text-sm">Play fantasy. Own your players.</p>
          </div>

          {/* Internal links use <Link> per Next's no-html-link-for-pages
              rule; in-page anchor + mailto stay plain <a> (no client-
              side route to prefetch). */}
          <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted">
            <Link href="/how-to-play" className="hover:text-foreground transition-colors">How to play</Link>
            <Link href="/rules" className="hover:text-foreground transition-colors">Rules &amp; scoring</Link>
            <Link href="/marketplace" className="hover:text-foreground transition-colors">Marketplace</Link>
            <Link href="/leaderboard" className="hover:text-foreground transition-colors">Leaderboard</Link>
            <Link href="/privacy" className="hover:text-foreground transition-colors">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground transition-colors">Terms</Link>
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-foreground transition-colors">Support</a>
            <a href={`mailto:${FEEDBACK_EMAIL}`} className="hover:text-foreground transition-colors">Feedback</a>
          </nav>
        </div>
      </div>
    </footer>
  )
}
