export function Footer() {
  return (
    <footer className="border-t border-card-border py-12 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-6">
          <div>
            <span className="text-xl font-black text-foreground">
              Team<span className="text-primary">Footy</span>
            </span>
            <p className="text-muted text-sm mt-1">Fantasy football with tradeable players</p>
          </div>

          <div className="flex items-center gap-6 text-sm text-muted">
            <a href="#how-it-works" className="hover:text-foreground transition-colors">How it works</a>
            <a href="/rules" className="hover:text-foreground transition-colors">Rules & Scoring</a>
            <a href="/marketplace" className="hover:text-foreground transition-colors">Marketplace</a>
            <a href="/leaderboard" className="hover:text-foreground transition-colors">Leaderboard</a>
          </div>

          <div className="text-muted text-xs">
            Built on Base L2
          </div>
        </div>
      </div>
    </footer>
  )
}
