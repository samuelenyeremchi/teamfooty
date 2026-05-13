// /how-to-play — three-section explainer of the TeamFooty economy.
//
// Public route. Doubles as documentation of the closed-loop $TF
// model so if a regulator / journalist / curious lawyer lands here
// the structural argument is laid out clearly: operator never pays
// cash for outcomes; users realise cash value user-to-user via
// the secondary marketplace; the operator takes a 5% marketplace
// fee.
//
// Three sections:
//   1. Build & compete — squad, six comps, real-match scoring
//   2. Earn $TF        — closed-loop currency, what it buys
//   3. Trade & cash out — marketplace = the user cash exit
//
// Style: marketing-clean but legally-clean. The eyebrow next to
// each section title carries the precise structural framing
// (e.g. "Skill-based" / "In-game currency" / "User-to-user").

import type { Metadata } from "next"
import Link from "next/link"
import { Trophy, Coins, ArrowLeftRight, ArrowRight } from "lucide-react"
import { Brandmark } from "@/components/ui/brandmark"
import { Button } from "@/components/ui/button"

export const metadata: Metadata = {
  title: "How to play | TeamFooty",
  description:
    "Build squads across six competitions. Earn $TF in-game currency. Trade cards on the open marketplace. Year-round fantasy football on Base L2.",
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
            squad, win across six competitions, earn $TF, and trade
            your collection on the open marketplace.
          </p>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-5 md:px-10 py-10 md:py-14 space-y-12 md:space-y-16">

        {/* ====== 1. BUILD & COMPETE ====== */}
        <Step
          number="01"
          eyebrow="Skill-based"
          title="Build & compete"
          Icon={Trophy}
        >
          <p>
            Claim your free starter pack — 11 random player cards
            minted to your wallet on Base L2. Build a squad of 8
            starters plus 3 bench across our six concurrent
            competitions:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Vicente&rsquo;s Patience</strong> — full lineup, captain × 1.5</li>
            <li><strong>Cristiano&rsquo;s Verdict</strong> — pick three goalscorers</li>
            <li><strong>Lionel&rsquo;s Vision</strong> — pick three for assists</li>
            <li><strong>Ngolo&rsquo;s Engine</strong> — pick three for defensive actions</li>
            <li><strong>Thibaut&rsquo;s Wall</strong> — pick two keepers</li>
            <li><strong>Sergio&rsquo;s Patience</strong> — pick three for clean sheets</li>
          </ul>
          <p>
            Scoring comes from real matches in the World Cup, Premier
            League, UEFA Champions League, and other supported
            competitions. The same player can score for you in multiple
            comps simultaneously — your striker in Vicente&rsquo;s
            still counts in Cristiano&rsquo;s.
          </p>
          <p className="text-text-tertiary text-[13px]">
            Outcomes are determined by your strategic decisions —
            squad selection, captain choice, transfer-market timing,
            barter and combine strategy — applied to publicly
            observable real-world performance.
          </p>
        </Step>

        {/* ====== 2. EARN $TF ====== */}
        <Step
          number="02"
          eyebrow="In-game currency"
          title="Earn $TF"
          Icon={Coins}
        >
          <p>
            $TF is TeamFooty&rsquo;s in-game currency. You earn it
            through gameplay:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Daily sign-in streak</strong> — 100 $TF on day one, ramping to 2,000 $TF per claim at day 30+.</li>
            <li><strong>Achievements</strong> — first pack, first squad, first Forge combine, streak milestones, competition wins.</li>
            <li><strong>Season rewards</strong> — top finishers in each comp split a Rewards Pool funded by marketplace fees.</li>
            <li><strong>Forge fortune</strong> — random $TF drops when you combine cards.</li>
          </ul>
          <p>
            $TF is spendable inside our Store on:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Packs</strong> — 11 random cards each.</li>
            <li><strong>Forge tickets</strong> — Wood (1,554 $TF), Bronze (11,655 $TF), Silver (77,700 $TF). Tickets slot into Forge combines as virtual cards, matching Squad / First-Team / Elite weights.</li>
            <li><strong>Tournament entries</strong> — competition-specific event fees.</li>
          </ul>
          <p>
            The Store displays $TF at a 777:1 USD ratio for pricing —
            buying packs at $9.99 USD is equivalent to 7,770 $TF of
            in-Store credit. <strong>$TF is non-tradable, non-withdrawable,
            and has no inherent cash value.</strong> You can&rsquo;t
            convert it back to fiat through us; it&rsquo;s store
            credit, not money.
          </p>
        </Step>

        {/* ====== 3. TRADE & CASH OUT ====== */}
        <Step
          number="03"
          eyebrow="User-to-user"
          title="Trade & cash out"
          Icon={ArrowLeftRight}
        >
          <p>
            The Marketplace is where Cards change hands between users.
            You can list any card you own at any price, accept offers,
            or barter card-for-card with another user.
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Cash trades</strong> — buy and sell with USDC on Base. 5% Marketplace fee (paid by the seller). The fee funds each competition&rsquo;s $TF Rewards Pool.</li>
            <li><strong>Barter</strong> — Card-for-Card swap with no cash leg. Zero fee.</li>
            <li><strong>Offers</strong> — make or accept open offers on any listing.</li>
          </ul>
          <p>
            <strong>This is your cash exit.</strong> TeamFooty never
            pays you cash for competition outcomes. You realise cash
            value the same way collectors of physical sports cards
            always have: by selling your cards to other collectors on
            the open market. TeamFooty&rsquo;s only fiat-equivalent
            revenue is the 5% Marketplace fee on those user-to-user
            trades.
          </p>
          <p>
            Cards are ERC-1155 tokens on Base. The on-chain record is
            the source of truth for ownership. Wallets are handled
            silently through Privy — you sign in with email, Google,
            or Apple, and we provision and manage the wallet behind
            the scenes. You can move your Cards to any external
            wallet whenever you want.
          </p>
        </Step>

        {/* ====== CTA ====== */}
        <section className="border border-card-border bg-card rounded-lg p-6 md:p-8 text-center space-y-4">
          <h2 className="font-display text-2xl md:text-3xl text-text-primary tracking-tight">
            Ready to play?
          </h2>
          <p className="text-text-secondary text-[14px] max-w-md mx-auto">
            Claim your free starter pack and build your squad across
            all six competitions.
          </p>
          <Link href="/shop" className="inline-block">
            <Button size="lg">
              Claim your free pack
              <ArrowRight className="w-4 h-4" strokeWidth={2.2} />
            </Button>
          </Link>
        </section>

        {/* ====== Footnotes ====== */}
        <div className="pt-8 border-t border-border-subtle/50 space-y-3 text-text-tertiary text-[12px] leading-relaxed">
          <p>
            TeamFooty is a skill-based fantasy game and digital-collectibles
            marketplace. Cards are collectibles with gameplay utility, not
            securities or investment products. $TF is in-game currency, not
            a token or coin.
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
