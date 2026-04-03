"use client"

import { usePrizePool } from "@/lib/use-prize-pool"

export function Features() {
  const { balance } = usePrizePool()

  return (
    <section className="py-24 px-4 sm:px-6 bg-gradient-to-b from-background via-card/30 to-background">
      <div className="max-w-6xl mx-auto">
        {/* Prize Pool Banner */}
        <div className="relative bg-gradient-to-r from-primary/20 via-primary/10 to-primary/20 border border-primary/30 rounded-3xl p-8 sm:p-12 mb-20 overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-primary/5 to-transparent card-shimmer" />
          <div className="relative z-10 text-center">
            <p className="text-primary text-sm font-semibold uppercase tracking-wider mb-2">
              Current Prize Pool
            </p>
            <p className="text-5xl sm:text-7xl font-black text-white mb-2">
              ${balance}
            </p>
            <p className="text-muted text-sm">
              Every trade grows the prize pool. 5% fee on each sale. 50% goes to winners.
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
            <h3 className="text-xl font-bold text-white mb-2">Free to Play</h3>
            <p className="text-muted text-sm">
              Every user gets a free starter pack. No entry fee, no hidden costs. Trading is optional — you can compete with just your starter pack. But trading makes it better.
            </p>
          </div>

          <div className="text-center p-6">
            <div className="w-16 h-16 bg-accent/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <span className="text-3xl">&#127942;</span>
            </div>
            <h3 className="text-xl font-bold text-white mb-2">Win Real Prizes</h3>
            <p className="text-muted text-sm">
              The prize pool grows with every trade. Top 30% of players earn a share. 10% paid after groups, 90% after the final. Full transparency — pool size visible in-app.
            </p>
          </div>
        </div>

        {/* Card Tiers */}
        <div className="mt-20">
          <h3 className="text-2xl sm:text-3xl font-black text-white text-center mb-12">
            Card Tiers
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            {/* Elite */}
            <div className="relative bg-gradient-to-b from-yellow-500/10 to-card border border-yellow-500/30 rounded-2xl p-6 text-center overflow-hidden">
              <div className="absolute inset-0 card-shimmer" />
              <div className="relative z-10">
                <div className="w-12 h-12 bg-yellow-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                  <span className="text-yellow-400 font-black text-lg">E</span>
                </div>
                <h4 className="text-yellow-400 font-bold text-lg mb-1">Elite</h4>
                <p className="text-muted text-sm mb-3">Top ~50 players in the tournament</p>
                <p className="text-white font-semibold text-sm">500 cards per player</p>
                <p className="text-muted text-xs mt-1">Mbappé, Haaland, Bellingham, Vinícius Jr...</p>
              </div>
            </div>

            {/* Standard */}
            <div className="bg-gradient-to-b from-slate-400/10 to-card border border-slate-400/30 rounded-2xl p-6 text-center">
              <div className="w-12 h-12 bg-slate-400/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-slate-300 font-black text-lg">S</span>
              </div>
              <h4 className="text-slate-300 font-bold text-lg mb-1">Standard</h4>
              <p className="text-muted text-sm mb-3">Strong internationals, regular starters</p>
              <p className="text-white font-semibold text-sm">2,000-5,000 cards per player</p>
              <p className="text-muted text-xs mt-1">Rice, Rodrygo, Osimhen, Barella...</p>
            </div>

            {/* Common */}
            <div className="bg-gradient-to-b from-orange-800/10 to-card border border-orange-800/30 rounded-2xl p-6 text-center">
              <div className="w-12 h-12 bg-orange-800/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-orange-700 font-black text-lg">C</span>
              </div>
              <h4 className="text-orange-700 font-bold text-lg mb-1">Common</h4>
              <p className="text-muted text-sm mb-3">Squad players, bench options</p>
              <p className="text-white font-semibold text-sm">Unlimited supply</p>
              <p className="text-muted text-xs mt-1">Every player across all 48 teams</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
