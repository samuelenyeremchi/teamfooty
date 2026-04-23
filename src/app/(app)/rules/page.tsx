import { cn } from "@/lib/utils"
import { HelpButton } from "@/components/ui/help-button"

export default function RulesPage() {
  return (
    <div className="max-w-3xl mx-auto p-4 pt-8">
      <div className="flex items-center gap-3 mb-2">
        <h1 className="text-3xl font-black text-foreground">Game Rules</h1>
        <HelpButton name="rules" size="sm" />
      </div>
      <p className="text-muted mb-8">Everything you need to know about TeamFooty: World Cup 2026</p>

      {/* How It Works */}
      <Section title="How It Works">
        <ol className="space-y-3 text-sm text-muted">
          <li className="flex gap-3"><span className="text-primary font-black">1.</span> Claim your free pack of 11 player cards</li>
          <li className="flex gap-3"><span className="text-primary font-black">2.</span> Build a squad of 8 starters in 1-3-3-1 formation</li>
          <li className="flex gap-3"><span className="text-primary font-black">3.</span> Choose a captain (earns 1.5x points)</li>
          <li className="flex gap-3"><span className="text-primary font-black">4.</span> Trade cards on the marketplace to improve your team</li>
          <li className="flex gap-3"><span className="text-primary font-black">5.</span> Earn fantasy points from real World Cup performances</li>
          <li className="flex gap-3"><span className="text-primary font-black">6.</span> Top performers earn exclusive packs + guaranteed Elite cards</li>
        </ol>
      </Section>

      {/* Formation */}
      <Section title="Squad & Formation">
        <div className="grid grid-cols-2 gap-4 text-sm mb-4">
          <Stat label="Starters" value="8 players" />
          <Stat label="Bench" value="3 reserves" />
          <Stat label="Max cards per user" value="22" />
          <Stat label="Captain bonus" value="1.5x points" />
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Available Formations</h4>
        <div className="grid grid-cols-2 gap-2 text-sm mb-4">
          <div className="bg-background rounded-xl p-3">
            <p className="text-foreground font-bold">1-3-3-1</p>
            <p className="text-muted text-xs">Balanced — 3 DEF, 3 MID, 1 FWD</p>
          </div>
          <div className="bg-background rounded-xl p-3">
            <p className="text-foreground font-bold">1-3-2-2</p>
            <p className="text-muted text-xs">Solid defense, twin strikers</p>
          </div>
          <div className="bg-background rounded-xl p-3">
            <p className="text-foreground font-bold">1-2-3-2</p>
            <p className="text-muted text-xs">Midfield control</p>
          </div>
          <div className="bg-background rounded-xl p-3">
            <p className="text-foreground font-bold">1-2-2-3</p>
            <p className="text-muted text-xs">All-out attack — 3 forwards</p>
          </div>
        </div>

        <p className="text-muted text-sm">
          Only starters earn points. Bench players are reserves — swap them in between matches.
          Defenders can only fill DEF slots, midfielders MID slots, etc.
          Choose your formation based on your best available players.
        </p>
      </Section>

      {/* Scoring */}
      <Section title="Scoring System">
        <h4 className="text-foreground font-bold text-sm mb-3">Universal (All Positions)</h4>
        <div className="grid grid-cols-2 gap-2 text-sm mb-6">
          <ScoreRow action="60+ minutes played" points="+2" />
          <ScoreRow action="< 60 minutes played" points="+1" />
          <ScoreRow action="Assist" points="+3" />
          <ScoreRow action="Yellow card" points="-1" />
          <ScoreRow action="Red card" points="-3" />
          <ScoreRow action="Own goal" points="-2" />
          <ScoreRow action="Man of the Match" points="+3" />
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Goals (by position)</h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm mb-6">
          <ScoreRow action="FWD goal" points="+4" />
          <ScoreRow action="MID goal" points="+5" />
          <ScoreRow action="DEF goal" points="+6" />
          <ScoreRow action="GK goal" points="+10" />
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Goalkeeper</h4>
        <div className="grid grid-cols-2 gap-2 text-sm mb-6">
          <ScoreRow action="Clean sheet" points="+4" />
          <ScoreRow action="Every 3 saves" points="+1" />
          <ScoreRow action="Penalty save" points="+5" />
          <ScoreRow action="Every 2 goals conceded" points="-1" />
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Defender</h4>
        <div className="grid grid-cols-2 gap-2 text-sm mb-6">
          <ScoreRow action="Clean sheet" points="+4" />
          <ScoreRow action="Tackle won" points="+0.5" />
          <ScoreRow action="Interception" points="+0.5" />
          <ScoreRow action="Block" points="+0.5" />
          <ScoreRow action="Clearance" points="+0.3" />
          <ScoreRow action="Dribbled past" points="-0.5" />
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Midfielder</h4>
        <div className="grid grid-cols-2 gap-2 text-sm mb-6">
          <ScoreRow action="Chance created" points="+1" />
          <ScoreRow action="Key pass" points="+0.5" />
          <ScoreRow action="Through ball" points="+1" />
          <ScoreRow action="Dribble completed" points="+0.5" />
          <ScoreRow action="90%+ pass completion" points="+1" />
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Forward</h4>
        <div className="grid grid-cols-2 gap-2 text-sm mb-6">
          <ScoreRow action="Shot on target" points="+0.5" />
          <ScoreRow action="Dribble completed" points="+0.5" />
          <ScoreRow action="Chance created" points="+1" />
          <ScoreRow action="Big chance missed" points="-1" />
        </div>
      </Section>

      {/* Point Weighting */}
      <Section title="Point Weighting">
        <p className="text-muted text-sm mb-4">
          Your final score is a weighted combination of group stage and knockout stage performance.
          The knockout stage matters more.
        </p>
        <div className="bg-background rounded-xl p-4 text-center">
          <p className="text-foreground font-mono text-lg font-bold">
            Total = (Group × <span className="text-primary">0.35</span>) + (Knockout × <span className="text-primary">0.65</span>)
          </p>
        </div>
      </Section>

      {/* Data Sources — honesty about what's real vs estimated */}
      <Section title="Data Sources">
        <p className="text-muted text-sm mb-4">
          We want you to trust your points. Here&apos;s exactly where every stat comes from during Season Zero.
        </p>

        <div className="bg-green-500/5 border border-green-500/20 rounded-xl p-4 mb-3">
          <p className="text-green-400 font-bold text-sm mb-2">✓ Real match data</p>
          <p className="text-muted text-xs mb-2">
            Sourced directly from <a className="text-primary underline" href="https://www.football-data.org" target="_blank" rel="noreferrer">football-data.org</a>&rsquo;s public API.
          </p>
          <ul className="text-muted text-xs space-y-1 pl-4 list-disc">
            <li>Goals, assists, and clean sheets</li>
            <li>Yellow + red cards</li>
            <li>Final scores, match stages, kickoff times</li>
            <li>Team lineups and results</li>
          </ul>
        </div>

        <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-4 mb-3">
          <p className="text-amber-400 font-bold text-sm mb-2">⚡ Estimated stats</p>
          <p className="text-muted text-xs mb-2">
            Our free-tier feed doesn&apos;t include detailed per-player actions. Until we upgrade to a paid feed, these are synthesized based on position + a starter&apos;s expected workload. They&apos;re consistent across all players but aren&apos;t real match actions.
          </p>
          <ul className="text-muted text-xs space-y-1 pl-4 list-disc">
            <li>Tackles, interceptions, blocks, clearances (DEF)</li>
            <li>Saves and penalty saves (GK)</li>
            <li>Chances created, key passes, through balls, dribbles (MID)</li>
            <li>Shots on target, big chances missed (FWD)</li>
            <li>Pass completion percentage</li>
          </ul>
        </div>

        <p className="text-muted text-xs">
          We&apos;re upgrading to full per-player data before the 2026/27 season. When that lands, estimated stats become real and the points breakdown will say so on every card.
        </p>
      </Section>

      {/* Season Zero Rewards */}
      <Section title="Season Zero Rewards (World Cup 2026)">
        <div className="bg-primary/10 border border-primary/30 rounded-xl p-4 mb-4">
          <p className="text-primary font-bold text-sm mb-1">Season Zero is non-cash.</p>
          <p className="text-muted text-sm">
            World Cup 2026 is our first season — free to play, no entry fees, no cash prizes.
            All rewards are exclusive cards: free packs and guaranteed Elite cards for the upcoming 2026/27 club season.
          </p>
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Reward Tiers (After Tournament)</h4>
        <div className="space-y-2 mb-6">
          <div className="bg-gradient-to-r from-yellow-500/10 to-transparent border border-yellow-500/20 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-yellow-400 font-bold">Top 10%</p>
                <p className="text-muted text-xs">Elite Bundle — free pack + guaranteed Elite card</p>
              </div>
              <span className="text-yellow-400 font-black text-lg">Bundle</span>
            </div>
          </div>
          <div className="bg-gradient-to-r from-purple-500/10 to-transparent border border-purple-500/20 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-purple-400 font-bold">Next 5% (Top 11-15%)</p>
                <p className="text-muted text-xs">Free Elite player card for 2026/27 club season</p>
              </div>
              <span className="text-purple-400 font-black text-lg">Elite</span>
            </div>
            <p className="text-muted text-[10px] mt-2">
              Burn your World Cup card to claim a guaranteed Elite card for the new season.
              Choose from winners of the Golden Boot, Golden Ball, or Best Young Player.
            </p>
          </div>
          <div className="bg-gradient-to-r from-blue-500/10 to-transparent border border-blue-500/20 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-blue-400 font-bold">Next 15% (Top 16-30%)</p>
                <p className="text-muted text-xs">Free Standard pack for 2026/27 club season</p>
              </div>
              <span className="text-blue-400 font-black text-lg">Pack</span>
            </div>
          </div>
          <div className="bg-gradient-to-r from-foreground/5 to-transparent border border-foreground/10 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-muted font-bold">All participants</p>
                <p className="text-muted text-xs">Free Common starter pack for club season</p>
              </div>
              <span className="text-muted font-black text-lg">Free</span>
            </div>
          </div>
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Season Pool — Preview of 2026/27</h4>
        <p className="text-muted text-sm mb-3">
          The Season Pool you see accumulating during World Cup 2026 is real — it&rsquo;s 50% of every marketplace fee. For Season Zero it funds the reward card supply. <strong className="text-foreground">Starting with the 2026/27 club season it pays out in cash</strong> to top performers in the open leaderboard and Open-mode private leagues.
        </p>
        <div className="grid grid-cols-2 gap-4 text-sm mb-4">
          <Stat label="Fee per cash trade" value="5%" />
          <Stat label="Fee share to pool" value="50%" />
          <Stat label="Season Zero payout" value="Cards only" />
          <Stat label="S26/27+ payout" value="Cash + cards" />
        </div>
        <p className="text-muted text-xs">
          The Season Pool balance is visible on the dashboard and marketplace. Watch it grow — next season it&rsquo;s yours to compete for.
        </p>
      </Section>

      {/* Card Tiers */}
      <Section title="Card Tiers">
        <div className="space-y-3">
          <TierRow tier="World Class" color="text-yellow-400" bg="bg-yellow-500/10" supply="~2% pull rate" description="Top ~30-50 players (Mbappé, Haaland, Bellingham, Vinícius Jr...)" />
          <TierRow tier="Elite" color="text-purple-400" bg="bg-purple-500/10" supply="~8% pull rate" description="Key players for strong teams (Rodri, Salah, Son, Pedri...)" />
          <TierRow tier="First Team" color="text-blue-400" bg="bg-blue-500/10" supply="~25% pull rate" description="Regular starters for competitive national teams" />
          <TierRow tier="Squad Player" color="text-slate-400" bg="bg-slate-500/10" supply="~65% pull rate" description="Bench options, squad depth, rotation players" />
        </div>
      </Section>

      {/* Card Forge (Burns) */}
      <Section title="Card Forge">
        <p className="text-muted text-sm mb-4">
          Burns permanently destroy cards to create new ones. Access the Card Forge from your Profile page.
        </p>

        <h4 className="text-foreground font-bold text-sm mb-3">Combine (2-10 cards → 1 card)</h4>
        <p className="text-muted text-sm mb-2">
          Merge 2-10 same-rank cards. More cards + higher rank = better odds.
          Uses a weight system: Squad Player = 1, First Team = 3, Elite = 8.
        </p>
        <div className="space-y-2 mb-4 text-sm">
          <ScoreRow action="Low weight (2-3 SPs)" points="~2% WC, 12% E, 50% FT" />
          <ScoreRow action="Medium weight (5 SPs or 3 FTs)" points="~5% WC, 30% E, 65% FT" />
          <ScoreRow action="High weight (3+ Elites)" points="~10% WC, 50% E, 40% FT" />
          <ScoreRow action="Max weight (5+ Elites)" points="~25% WC, 45% E, 30% FT" />
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Burn (1 card → 2-4 cards)</h4>
        <div className="space-y-2 mb-4 text-sm">
          <ScoreRow action="World Class → 2-4 cards" points="Guaranteed 1 Elite + mix" />
          <ScoreRow action="Elite → 2-3 cards" points="Guaranteed 1 First Team + mix" />
          <ScoreRow action="First Team → 2 cards" points="2 Squad Player (always)" />
        </div>

        <h4 className="text-foreground font-bold text-sm mb-3">Replace (1 → 1, same rank)</h4>
        <p className="text-muted text-sm">Swap a retiring or unsupported-league player for a random active player of the same rank.</p>
      </Section>

      {/* Barter Trading */}
      <Section title="Barter Trading">
        <p className="text-muted text-sm mb-3">
          Trade cards directly with other users — <strong className="text-primary">no fees, no cash</strong>. Pure skill: use your football brain to find the swap that upgrades your squad. Barter trades never touch the Season Pool.
        </p>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="bg-background rounded-xl p-3 text-center">
            <p className="text-primary font-bold text-lg">0%</p>
            <p className="text-muted text-xs">Platform fee</p>
          </div>
          <div className="bg-background rounded-xl p-3 text-center">
            <p className="text-foreground font-bold text-lg">Any ratio</p>
            <p className="text-muted text-xs">1:1, 2:1, 3:1, etc.</p>
          </div>
        </div>
      </Section>

      {/* Post-Group Stage */}
      <Section title="Post-Group Burn">
        <p className="text-muted text-sm">
          After the group stage ends, you can <strong className="text-foreground">burn</strong> player cards
          from eliminated teams to receive cards from teams that advanced to the knockout stage.
          Burns are irreversible — the card is destroyed permanently.
        </p>
      </Section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border border-card-border rounded-lg p-6 mb-6">
      <h3 className="text-lg font-bold text-foreground mb-4">{title}</h3>
      {children}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-background rounded-xl p-3">
      <p className="text-muted text-xs">{label}</p>
      <p className="text-foreground font-bold">{value}</p>
    </div>
  )
}

function ScoreRow({ action, points }: { action: string; points: string }) {
  const isNegative = points.startsWith("-")
  return (
    <div className="flex items-center justify-between bg-background rounded-lg px-3 py-2">
      <span className="text-muted">{action}</span>
      <span className={cn("font-bold", isNegative ? "text-state-danger" : "text-primary")}>{points}</span>
    </div>
  )
}

function TierRow({ tier, color, bg, supply, description }: { tier: string; color: string; bg: string; supply: string; description: string }) {
  return (
    <div className={cn("rounded-xl p-4 flex items-center gap-4", bg)}>
      <div className={cn("font-black text-lg w-16", color)}>{tier}</div>
      <div className="flex-1">
        <p className="text-foreground text-sm font-medium">{supply}</p>
        <p className="text-muted text-xs">{description}</p>
      </div>
    </div>
  )
}
