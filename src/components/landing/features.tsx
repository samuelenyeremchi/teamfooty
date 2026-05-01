"use client"

import { ACTIVE_COMPETITIONS } from "@/lib/competitions-meta"

export function Features() {
  return (
    <section className="py-24 px-4 sm:px-6 bg-gradient-to-b from-background via-card/30 to-background">
      <div className="max-w-6xl mx-auto">
        {/* Season Zero Rewards Banner — test-USDC payouts during WC,
            preview of the cash mechanic launching S26/27. */}
        <div className="relative bg-gradient-to-r from-primary/20 via-primary/10 to-primary/20 border border-primary/30 rounded-xl p-8 sm:p-12 mb-20 overflow-hidden">
          <div className="relative z-10 text-center">
            <p className="text-brand text-sm font-semibold uppercase tracking-[0.18em] mb-3">
              Season Zero rewards
            </p>
            <p className="font-display text-5xl sm:text-7xl font-bold text-foreground mb-3 tracking-tight leading-[1.05]">
              Test-USDC payouts
            </p>
            <p className="text-muted text-sm max-w-md mx-auto leading-relaxed">
              Each competition pays test-USDC at end of group + final stages. Real cash launches Season 26/27 — same mechanic, same wallet.
            </p>
          </div>
        </div>

        {/* The Six Competitions — landing-only showcase. Each comp gets
            a one-line description; tiles route into onboarding via the
            primary "Claim your free pack" CTA above. */}
        <div className="mb-20">
          <h3 className="font-display text-2xl sm:text-3xl font-bold text-foreground text-center mb-3 tracking-tight">
            The competitions
          </h3>
          <p className="text-muted text-sm text-center max-w-md mx-auto mb-10">
            One inventory, six competitions. Each card works in every comp — trade for the players who fit how you want to win.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {ACTIVE_COMPETITIONS.map((comp) => (
              <div
                key={comp.id}
                className="bg-card border border-card-border rounded-md p-5 hover:border-primary/40 transition-colors"
              >
                <div className="mono uppercase text-[10px] tracking-[0.14em] text-primary font-semibold mb-2">
                  {comp.name}
                </div>
                <p className="text-foreground/85 text-sm leading-relaxed mb-2">
                  {comp.subtitle}
                </p>
                <p className="mono uppercase text-[9px] tracking-[0.1em] text-muted">
                  {comp.kind === "lineup"
                    ? "8 starters · 3 bench · captain"
                    : `${comp.starterSlots} starters · ${comp.benchSlots} bench`}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Feature grid — sentence-case headings, no decorative emojis
            (the rank colour tokens do the visual differentiation). */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="text-center p-6">
            <h3 className="font-display text-xl font-semibold text-foreground mb-2 tracking-tight">Multi-use cards</h3>
            <p className="text-muted text-sm leading-relaxed">
              One Mbappé works in Vicente&apos;s lineup AND Cristiano&apos;s goalscorer picks AND Lionel&apos;s assist picks. Trade for the players who fit how you want to win.
            </p>
          </div>

          <div className="text-center p-6">
            <h3 className="font-display text-xl font-semibold text-foreground mb-2 tracking-tight">Real performance</h3>
            <p className="text-muted text-sm leading-relaxed">
              Points come from real World Cup match stats. Per-comp scoring: goals for Cristiano&apos;s, assists for Lionel&apos;s, defensive actions for Ngolo&apos;s.
            </p>
          </div>

          <div className="text-center p-6">
            <h3 className="font-display text-xl font-semibold text-foreground mb-2 tracking-tight">Free Season Zero</h3>
            <p className="text-muted text-sm leading-relaxed">
              Free pack. No entry fee. Test-USDC payouts at group + final stages. Real cash launches Season 26/27 with the same mechanic.
            </p>
          </div>
        </div>

        {/* Card Tiers */}
        <div className="mt-20">
          <h3 className="font-display text-2xl sm:text-3xl font-bold text-foreground text-center mb-12 tracking-tight">
            Player ranks
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* World Class — rank colors resolve via the token layer so
                amber/violet/blue/slate read correctly in both themes. */}
            <div className="relative bg-gradient-to-b from-rank-worldclass/10 to-card border border-rank-worldclass/30 rounded-lg p-6 text-center">
              <div className="relative z-10">
                <div className="w-12 h-12 bg-rank-worldclass/20 rounded-full flex items-center justify-center mx-auto mb-4">
                  <span className="text-rank-worldclass font-display font-bold text-lg">WC</span>
                </div>
                <h4 className="text-rank-worldclass font-semibold text-lg mb-1">World Class</h4>
                <p className="text-muted text-sm mb-3">Top ~30–50 players</p>
                <p className="text-foreground font-semibold text-sm tabular">2% pull rate</p>
                <p className="text-muted text-xs mt-1">Mbappé, Haaland, Bellingham</p>
              </div>
            </div>

            {/* Elite */}
            <div className="bg-gradient-to-b from-rank-elite/10 to-card border border-rank-elite/30 rounded-lg p-6 text-center">
              <div className="w-12 h-12 bg-rank-elite/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-rank-elite font-display font-bold text-lg">E</span>
              </div>
              <h4 className="text-rank-elite font-semibold text-lg mb-1">Elite</h4>
              <p className="text-muted text-sm mb-3">Key international performers</p>
              <p className="text-foreground font-semibold text-sm tabular">8% pull rate</p>
              <p className="text-muted text-xs mt-1">Rodri, Salah, Son, Pedri</p>
            </div>

            {/* First Team */}
            <div className="bg-gradient-to-b from-rank-firstteam/10 to-card border border-rank-firstteam/30 rounded-lg p-6 text-center">
              <div className="w-12 h-12 bg-rank-firstteam/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-rank-firstteam font-display font-bold text-lg">FT</span>
              </div>
              <h4 className="text-rank-firstteam font-semibold text-lg mb-1">First Team</h4>
              <p className="text-muted text-sm mb-3">Regular starters</p>
              <p className="text-foreground font-semibold text-sm tabular">25% pull rate</p>
              <p className="text-muted text-xs mt-1">Strong national team players</p>
            </div>

            {/* Squad Player */}
            <div className="bg-gradient-to-b from-rank-squad/10 to-card border border-rank-squad/30 rounded-lg p-6 text-center">
              <div className="w-12 h-12 bg-rank-squad/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-rank-squad font-display font-bold text-lg">SP</span>
              </div>
              <h4 className="text-rank-squad font-semibold text-lg mb-1">Squad Player</h4>
              <p className="text-muted text-sm mb-3">Bench options, squad depth</p>
              <p className="text-foreground font-semibold text-sm tabular">65% pull rate</p>
              <p className="text-muted text-xs mt-1">Rotation players across all teams</p>
            </div>
          </div>
        </div>

        {/* Per-comp prize pools — design spec round 4 §"Landing".
            Each comp has its own prize pool, fed by 5% of marketplace
            fees. Test-USDC during WC; real cash from S26/27. */}
        <div className="mt-20">
          <h3 className="font-display text-2xl sm:text-3xl font-bold text-foreground text-center mb-3 tracking-tight">
            Prize pools
          </h3>
          <p className="text-muted text-sm text-center max-w-md mx-auto mb-8">
            Each competition has its own pool, fed by 5% of marketplace fees. Test-USDC payouts at group stage and final.
          </p>
          <div className="max-w-md mx-auto bg-card border border-card-border rounded-lg overflow-hidden divide-y divide-card-border">
            {ACTIVE_COMPETITIONS.map((comp) => (
              <div
                key={comp.id}
                className="flex items-center justify-between px-4 py-3"
              >
                <span className="text-foreground text-sm font-semibold">{comp.name}</span>
                <span className="serif tab text-text-secondary">$—</span>
              </div>
            ))}
          </div>
          <p className="text-muted text-xs text-center mt-4">
            Real cash launches Season 26/27.
          </p>
        </div>
      </div>
    </section>
  )
}
