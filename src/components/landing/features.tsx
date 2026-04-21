"use client"

export function Features() {
  return (
    <section className="py-24 px-4 sm:px-6 bg-gradient-to-b from-background via-card/30 to-background">
      <div className="max-w-6xl mx-auto">
        {/* Season Zero Rewards Banner (rebranded from Prize Pool — WC 2026
            pays out cards, not cash; renamed for copy consistency) */}
        <div className="relative bg-gradient-to-r from-primary/20 via-primary/10 to-primary/20 border border-primary/30 rounded-3xl p-8 sm:p-12 mb-20 overflow-hidden">
          <div className="relative z-10 text-center">
            <p className="text-brand text-sm font-semibold uppercase tracking-[0.18em] mb-3">
              Season Zero rewards
            </p>
            <p className="font-display text-5xl sm:text-7xl font-bold text-foreground mb-3 tracking-tight leading-[1.05]">
              Packs + Elite Cards
            </p>
            <p className="text-muted text-sm max-w-md mx-auto leading-relaxed">
              World Cup 2026 is Season Zero — play free, compete for exclusive packs and guaranteed Elite cards. No cash prizes this season.
            </p>
          </div>
        </div>

        {/* Feature grid — sentence-case headings, no decorative emojis
            (the rank colour tokens do the visual differentiation). */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="text-center p-6">
            <h3 className="font-display text-xl font-semibold text-foreground mb-2 tracking-tight">Real performance</h3>
            <p className="text-muted text-sm leading-relaxed">
              Points come from real World Cup match stats. Goals, assists, tackles, saves — position-specific scoring rewards players for what they actually do.
            </p>
          </div>

          <div className="text-center p-6">
            <h3 className="font-display text-xl font-semibold text-foreground mb-2 tracking-tight">Free for Season Zero</h3>
            <p className="text-muted text-sm leading-relaxed">
              Every user gets a free starter pack. No entry fee, no hidden costs. Trading is optional — you can compete with just your starter pack, but trading makes it better.
            </p>
          </div>

          <div className="text-center p-6">
            <h3 className="font-display text-xl font-semibold text-foreground mb-2 tracking-tight">Exclusive rewards</h3>
            <p className="text-muted text-sm leading-relaxed">
              Top performers earn exclusive packs and guaranteed Elite cards for Season 1 (2026/27). Season Zero rewards are cards, not cash.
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
            <div className="relative bg-gradient-to-b from-rank-worldclass/10 to-card border border-rank-worldclass/30 rounded-2xl p-6 text-center">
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
            <div className="bg-gradient-to-b from-rank-elite/10 to-card border border-rank-elite/30 rounded-2xl p-6 text-center">
              <div className="w-12 h-12 bg-rank-elite/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-rank-elite font-display font-bold text-lg">E</span>
              </div>
              <h4 className="text-rank-elite font-semibold text-lg mb-1">Elite</h4>
              <p className="text-muted text-sm mb-3">Key international performers</p>
              <p className="text-foreground font-semibold text-sm tabular">8% pull rate</p>
              <p className="text-muted text-xs mt-1">Rodri, Salah, Son, Pedri</p>
            </div>

            {/* First Team */}
            <div className="bg-gradient-to-b from-rank-firstteam/10 to-card border border-rank-firstteam/30 rounded-2xl p-6 text-center">
              <div className="w-12 h-12 bg-rank-firstteam/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-rank-firstteam font-display font-bold text-lg">FT</span>
              </div>
              <h4 className="text-rank-firstteam font-semibold text-lg mb-1">First Team</h4>
              <p className="text-muted text-sm mb-3">Regular starters</p>
              <p className="text-foreground font-semibold text-sm tabular">25% pull rate</p>
              <p className="text-muted text-xs mt-1">Strong national team players</p>
            </div>

            {/* Squad Player */}
            <div className="bg-gradient-to-b from-rank-squad/10 to-card border border-rank-squad/30 rounded-2xl p-6 text-center">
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
      </div>
    </section>
  )
}
