// /how-to-play — three-section explainer of the TeamFooty economy.
//
// Public route. The plain-language version of how money and points
// move: packs are bought in USDG, competition rewards come out of a
// pool funded by marketplace fees, and points are a separate loyalty
// ledger that never converts to anything.
//
// Three sections:
//   1. Build & compete  — squad, six comps, real-match scoring
//   2. Earn points      — loyalty ledger, what it is and isn't
//   3. Trade            — marketplace, fees, real ownership

import type { Metadata } from "next"
import Link from "next/link"
import { Trophy, Coins, ArrowLeftRight, ArrowRight } from "lucide-react"
import { Brandmark } from "@/components/ui/brandmark"
import { Button } from "@/components/ui/button"

export const metadata: Metadata = {
  title: "How to play | TeamFooty",
  description:
    "Build squads across six competitions, play for a share of the USDG rewards pool, and trade player cards on the open marketplace. Year-round fantasy football on Robinhood Chain.",
}

export default function HowToPlayPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border-subtle px-5 md:px-10 pt-6 md:pt-10 pb-8">
        <div className="max-w-3xl mx-auto">
          <Link href="/" className="inline-block mb-6">
            <Brandmark variant="horizontal" size="md" />
          </Link>
          <div className="eyebrow mb-2">Game overview</div>
          <h1 className="font-display leading-[1.05] text-text-primary text-3xl md:text-[44px] tracking-tight">
            How TeamFooty works
          </h1>
          <p className="mt-3 text-text-secondary text-[14px] md:text-[15px] leading-relaxed max-w-[60ch]">
            Year-round fantasy football with tradeable cards. Build a
            squad, compete across six competitions for a share of the
            USDG rewards pool, and trade your collection on the open
            marketplace.
          </p>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-5 md:px-10 py-10 md:py-14 space-y-12 md:space-y-16">

        {/* 1. BUILD & COMPETE */}
        <Step
          number="01"
          eyebrow="Skill-based"
          title="Build & compete"
          Icon={Trophy}
        >
          <p>
            Buy a Starter Pack for 5 USDG — 11 player cards covering
            every position, minted to your wallet on Robinhood Chain.
            Build a squad of 8 starters plus 3 bench across our six
            concurrent competitions:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Pep&rsquo;s Madness</strong> — full lineup across Europe&rsquo;s top five leagues, captain × 1.5</li>
            <li><strong>Carlo&rsquo;s Stoicism</strong> — the same lineup format, played over the UEFA Champions League</li>
            <li><strong>Cristiano&rsquo;s Verdict</strong> — pick three goalscorers</li>
            <li><strong>Lionel&rsquo;s Needle</strong> — pick three for assists</li>
            <li><strong>Ngolo&rsquo;s Shield</strong> — pick three for defensive actions</li>
            <li><strong>Thibaut&rsquo;s Wall</strong> — pick two keepers</li>
          </ul>
          <p>
            Scoring comes from real matches in the Premier League, La
            Liga, Bundesliga, Serie A, Ligue 1 and the Champions
            League. The same player can score for you in several comps
            at once — your striker in Pep&rsquo;s still counts in
            Cristiano&rsquo;s, and if their club is in Europe they
            count in Carlo&rsquo;s too.
          </p>
          <p className="text-text-tertiary text-[13px]">
            Outcomes are determined by your strategic decisions —
            squad selection, captain choice, transfer-market timing,
            barter and combine strategy — applied to publicly
            observable real-world performance.
          </p>
        </Step>

        {/* 2. EARN POINTS */}
        <Step
          number="02"
          eyebrow="Loyalty ledger"
          title="Earn points"
          Icon={Coins}
        >
          <p>
            Points are how TeamFooty tracks what you&rsquo;ve done.
            They accrue through play:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Daily sign-in streak</strong> — 100 points on day one, ramping to 2,000 per claim at day 30 and beyond.</li>
            <li><strong>Achievements</strong> — first pack, first squad, first trade, streak milestones, competition finishes.</li>
            <li><strong>Competing</strong> — points accrue as your squads score across the season.</li>
          </ul>
          <p>
            <strong>Points only ever go up.</strong> There is no store,
            no spending, no conversion and no cash-out. They are a
            record of participation, and they are deliberately kept
            separate from the competition scores that decide rewards —
            a login streak should never move you up a leaderboard that
            pays out.
          </p>
          <p className="text-text-tertiary text-[13px]">
            Rewards themselves are paid in USDG, not points. See the
            next section for where that money comes from.
          </p>
        </Step>

        {/* 3. TRADE */}
        <Step
          number="03"
          eyebrow="User-to-user"
          title="Trade"
          Icon={ArrowLeftRight}
        >
          <p>
            The Marketplace is where Cards change hands between users.
            You can list any card you own at any price, accept offers,
            or barter card-for-card with another user.
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Cash trades</strong> — buy and sell in USDG. 10% marketplace fee, paid by the seller. Nine tenths of it funds the competition rewards pools; the remaining tenth is what TeamFooty earns.</li>
            <li><strong>Barter</strong> — Card-for-Card swap with no cash leg. Zero fee.</li>
            <li><strong>Offers</strong> — make or accept open offers on any listing.</li>
          </ul>
          <p>
            Your cards are worth whatever another player will pay for
            them. Sell to cash out, hold if you think a player is
            about to have a season, or barter to fill a gap in your
            squad without spending anything.
          </p>
          <p>
            Cards are ERC-1155 tokens on Robinhood Chain and the
            on-chain record is the source of truth for ownership. Sign
            in with email, Google or Apple and we provision a wallet
            for you, or connect one you already have. Gas is sponsored,
            so you only ever need USDG. Move your cards to any external
            wallet whenever you want — they&rsquo;re yours.
          </p>
        </Step>

        {/* CTA */}
        <section className="border border-card-border bg-card rounded-lg p-6 md:p-8 text-center space-y-4">
          <h2 className="font-display text-2xl md:text-3xl text-text-primary tracking-tight">
            Ready to play?
          </h2>
          <p className="text-text-secondary text-[14px] max-w-md mx-auto">
            Grab a Starter Pack and build your squad across all six
            competitions.
          </p>
          <Link href="/shop" className="inline-block">
            <Button size="lg">
              Get a Starter Pack
              <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
            </Button>
          </Link>
        </section>

        {/* Footnotes */}
        <div className="pt-8 border-t border-border-subtle/50 space-y-3 text-text-tertiary text-[12px] leading-relaxed">
          <p>
            TeamFooty is a skill-based fantasy game and digital-collectibles
            marketplace. Cards are collectibles with gameplay utility, not
            securities or investment products. Points are a loyalty ledger,
            not a token or coin.
          </p>
          <p>
            The Service is not available in every jurisdiction. See{" "}
            <Link href="/terms" className="underline decoration-dotted underline-offset-2 hover:text-text-secondary">
              Terms of Service
            </Link>{" "}
            for the full restricted-region list.
          </p>
        </div>
      </article>
    </main>
  )
}

interface StepProps {
  number: string
  eyebrow: string
  title: string
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  children: React.ReactNode
}

function Step({ number, eyebrow, title, Icon, children }: StepProps) {
  return (
    <section className="grid md:grid-cols-[80px_1fr] gap-5 md:gap-8">
      <div className="flex md:flex-col items-center md:items-start gap-3 md:gap-4">
        <div
          className="w-12 h-12 md:w-14 md:h-14 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0"
          aria-hidden
        >
          <Icon className="w-5 h-5 md:w-6 md:h-6" strokeWidth={1.75} />
        </div>
        <div className="font-display text-3xl md:text-4xl text-foreground/15 tab leading-none" aria-hidden>
          {number}
        </div>
      </div>
      <div className="space-y-3 md:space-y-4">
        <div>
          <p className="mono uppercase text-[10px] tracking-[0.18em] text-primary font-semibold">
            {eyebrow}
          </p>
          <h2 className="font-display text-2xl md:text-3xl text-text-primary leading-tight tracking-tight mt-1">
            {title}
          </h2>
        </div>
        <div className="text-text-secondary text-[14.5px] leading-relaxed space-y-3">
          {children}
        </div>
      </div>
    </section>
  )
}
