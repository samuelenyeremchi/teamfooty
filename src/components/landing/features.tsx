"use client"

export function Features() {
  return (
    <section className="py-24 px-4 sm:px-6 bg-gradient-to-b from-background via-card/30 to-background">
      <div className="max-w-6xl mx-auto">
        {/* Season Zero Rewards Banner (rebranded from Prize Pool — WC 2026
            pays out cards, not cash; renamed for copy consistency) */}
        <div className="relative bg-gradient-to-r from-primary/20 via-primary/10 to-primary/20 border border-primary/30 rounded-3xl p-8 sm:p-12 mb-20 overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-primary/5 to-transparent card-shimmer" />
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

        {/* Feature Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="text-center p-6">
            <div className="w-16 h-16 bg-yellow-500/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <span className="text-3xl">&#9917;</span>
            </div>
            <h3 className="text-xl font-bold text-white mb-2">Real Performance</h3>
            <p className="text-muted text-sm">
              Points are based on actual World Cup match stats. Goals, assists, tackles, saves — every action counts. Position-specific scoring rewards players for what they do best.
            </p>
          </div>

          <div className="text-center p-6">
            <div className="w-16 h-16 bg-primary/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <span className="text-3xl">&#128176;</span>
            </div>
            <h3 className="text-xl font-bold text-white mb-2">Free for Season Zero</h3>
            <p className="text-muted text-sm">
              Every user gets a free starter pack. No entry fee, no hidden costs. Trading is optional — you can compete with just your starter pack. But trading makes it better.
            </p>
          </div>

          <div className="text-center p-6">
            <div className="w-16 h-16 bg-accent/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <span className="text-3xl">&#127942;</span>
            </div>
            <h3 className="text-xl font-bold text-white mb-2">Exclusive Rewards</h3>
            <p className="text-muted text-sm">
              Top performers earn exclusive packs and guaranteed Elite cards for Season 1 (2026/27). Season Zero rewards are cards, not cash.
            </p>
          </div>
        </div>

        {/* Card Tiers */}
        <div className="mt-20">
          <h3 className="text-2xl sm:text-3xl font-black text-white text-center mb-12">
            Player Ranks
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* World Class */}
            <div className="relative bg-gradient-to-b from-yellow-500/10 to-card border border-yellow-500/30 rounded-2xl p-6 text-center overflow-hidden">
              <div className="absolute inset-0 card-shimmer" />
              <div className="relative z-10">
                <div className="w-12 h-12 bg-yellow-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                  <span className="text-yellow-400 font-black text-lg">WC</span>
                </div>
                <h4 className="text-yellow-400 font-bold text-lg mb-1">World Class</h4>
                <p className="text-muted text-sm mb-3">Top ~30-50 players</p>
                <p className="text-white font-semibold text-sm">2% pull rate</p>
                <p className="text-muted text-xs mt-1">Mbappé, Haaland, Bellingham...</p>
              </div>
            </div>

            {/* Elite */}
            <div className="bg-gradient-to-b from-purple-500/10 to-card border border-purple-500/30 rounded-2xl p-6 text-center">
              <div className="w-12 h-12 bg-purple-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-purple-400 font-black text-lg">E</span>
              </div>
              <h4 className="text-purple-400 font-bold text-lg mb-1">Elite</h4>
              <p className="text-muted text-sm mb-3">Key international performers</p>
              <p className="text-white font-semibold text-sm">8% pull rate</p>
              <p className="text-muted text-xs mt-1">Rodri, Salah, Son, Pedri...</p>
            </div>

            {/* First Team */}
            <div className="bg-gradient-to-b from-blue-500/10 to-card border border-blue-500/30 rounded-2xl p-6 text-center">
              <div className="w-12 h-12 bg-blue-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-blue-400 font-black text-lg">FT</span>
              </div>
              <h4 className="text-blue-400 font-bold text-lg mb-1">First Team</h4>
              <p className="text-muted text-sm mb-3">Regular starters</p>
              <p className="text-white font-semibold text-sm">25% pull rate</p>
              <p className="text-muted text-xs mt-1">Strong national team players</p>
            </div>

            {/* Squad Player */}
            <div className="bg-gradient-to-b from-slate-500/10 to-card border border-slate-500/30 rounded-2xl p-6 text-center">
              <div className="w-12 h-12 bg-slate-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-slate-400 font-black text-lg">SP</span>
              </div>
              <h4 className="text-slate-400 font-bold text-lg mb-1">Squad Player</h4>
              <p className="text-muted text-sm mb-3">Bench options, squad depth</p>
              <p className="text-white font-semibold text-sm">65% pull rate</p>
              <p className="text-muted text-xs mt-1">Rotation players across all teams</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
