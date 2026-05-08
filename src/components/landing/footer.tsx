import { Brandmark } from "@/components/ui/brandmark"

export function Footer() {
  return (
    <footer className="border-t border-card-border py-12 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-6 text-center sm:text-left">
          <div className="flex flex-col items-center sm:items-start gap-2">
            <Brandmark variant="horizontal" size="md" />
            <p className="text-muted text-sm">Play fantasy. Own your players.</p>
          </div>

          <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted">
            <a href="#how-it-works" className="hover:text-foreground transition-colors">How it works</a>
            <a href="/rules" className="hover:text-foreground transition-colors">Rules &amp; scoring</a>
            <a href="/marketplace" className="hover:text-foreground transition-colors">Marketplace</a>
            <a href="/leaderboard" className="hover:text-foreground transition-colors">Leaderboard</a>
            <a href="/privacy" className="hover:text-foreground transition-colors">Privacy</a>
            <a href="/terms" className="hover:text-foreground transition-colors">Terms</a>
          </nav>
        </div>
      </div>
    </footer>
  )
}
