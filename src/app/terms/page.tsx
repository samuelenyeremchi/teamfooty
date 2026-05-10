// Terms of Service — starting draft. Tracks the actual game model:
// Season Zero is non-cash (test-USDC, exclusive packs/cards as
// rewards), Season 26/27+ may include real cash payouts. Marketplace
// fees, on-chain ownership, and acceptable-use rules.
//
// LEGAL NOTE: scaffolded from product reality; counsel review required
// before public launch. Particularly: governing-law clause, gaming/
// fantasy-sports regulation in your operating jurisdictions, and the
// non-gambling characterisation of cash payouts in S26/27+.

import type { Metadata } from "next"
import Link from "next/link"
import { Brandmark } from "@/components/ui/brandmark"

export const metadata: Metadata = {
  title: "Terms of Service | TeamFooty",
  description: "The rules of using TeamFooty.",
}

const LAST_UPDATED = "2026-05-08"
const CONTACT_EMAIL = "support@teamfooty.app"

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border-subtle px-5 md:px-10 pt-6 md:pt-10 pb-6">
        <div className="max-w-3xl mx-auto">
          <Link href="/" className="inline-block mb-6">
            <Brandmark variant="horizontal" size="md" />
          </Link>
          <div className="eyebrow mb-2">Legal · {LAST_UPDATED}</div>
          <h1 className="font-display leading-none text-text-primary text-3xl md:text-[44px]">
            Terms of Service
          </h1>
          <p className="mt-2.5 text-text-secondary text-sm md:text-[14px]">
            The rules for using TeamFooty. Read these before you sign up.
          </p>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-5 md:px-10 py-8 md:py-12 space-y-10 text-text-secondary leading-relaxed">
        <Section id="acceptance" title="Acceptance">
          <p>
            By creating an account or using TeamFooty (&quot;the service&quot;) you agree to
            these terms. If you don&apos;t agree, don&apos;t use the service.
          </p>
        </Section>

        <Section id="eligibility" title="Eligibility">
          <List>
            <li>You must be at least 18 years old.</li>
            <li>
              You must be legally permitted to participate in fantasy sports games and
              hold tradeable digital assets in your jurisdiction. We don&apos;t operate in
              regions where this would be illegal.
            </li>
            <li>One account per person. No multi-accounting.</li>
          </List>
        </Section>

        <Section id="account" title="Your account">
          <p>
            You create your account through Privy using email or a social login (Google,
            Apple, X). Privy provisions an embedded wallet for you. You&apos;re responsible
            for keeping access to your sign-in method secure — if someone signs in as
            you, they get full control of your cards and balance.
          </p>
          <p>
            Don&apos;t share credentials, don&apos;t let anyone else use your account, and
            don&apos;t pretend to be someone else.
          </p>
        </Section>

        <Section id="game" title="The game">
          <p>
            TeamFooty is a fantasy football game centred on the FIFA World Cup 2026 and
            future seasons. The full game rules — packs, squads, scoring, competitions,
            rounds — are documented at <a href="/rules" className="text-foreground underline">/rules</a> and
            form part of these terms.
          </p>
          <p>
            We may change game mechanics, scoring weights, competition formats, and
            schedules as needed to keep the game fair. We&apos;ll communicate material
            changes in-app or by email.
          </p>
        </Section>

        <Section id="cards" title="Cards and ownership">
          <p>
            Player cards are minted as ERC-1155 tokens on the Base blockchain. The
            on-chain record is the source of truth for ownership. While your card is
            minted to your embedded wallet, you own that card the same way you&apos;d own
            any digital collectible — subject to the realities of public blockchains
            (transactions are irreversible, on-chain records are permanent).
          </p>
          <p>
            Cards depict real footballers under the doctrine of fair use; we don&apos;t
            claim endorsement by, or partnership with, any player, club, federation,
            or governing body unless explicitly stated.
          </p>
        </Section>

        <Section id="marketplace" title="Marketplace and fees">
          <List>
            <li>
              You may list, buy, sell, offer on, and barter cards through the
              in-app marketplace.
            </li>
            <li>
              Cash trades (buy/sell with test-USDC during Season Zero, real USDC
              from Season 26/27 onward) carry a <strong>6% fee</strong> on the sale
              price, paid by the seller.
            </li>
            <li>
              <strong>Barter trades</strong> (card-for-card with no cash leg) are
              fee-free.
            </li>
            <li>
              We may also list cards from a platform reserve to seed liquidity. These
              are clearly marked.
            </li>
          </List>
        </Section>

        <Section id="payouts" title="Payouts and rewards">
          <p>
            <strong>Season Zero (World Cup 2026) is a non-cash season.</strong> The
            balance you see in-app is test-USDC. No cash, USDC, or other currency
            leaves the platform during Season Zero. The dollar figure beside listings,
            offers, and the prize pool is a <em>preview</em> of how the same mechanic
            will work in Season 26/27 onward — it accumulates but pays out in cards
            and packs, not money.
          </p>
          <p>What you can earn during Season Zero:</p>
          <List>
            <li>
              <strong>One free starter pack</strong> on first sign-up — 11 player
              cards minted to your wallet on Base. Reclaimed when we reset for the
              practice tournament and again when we reset for the World Cup.
            </li>
            <li>
              <strong>Exclusive end-of-tournament packs</strong> for top performers on
              each competition leaderboard.
            </li>
            <li>
              <strong>Guaranteed Elite-tier cards</strong> for leaderboard winners and
              top placements (specific tiers and quantities published per competition
              in advance).
            </li>
            <li>
              <strong>In-game balance (test-USDC)</strong> usable on the marketplace
              for buying, selling, and offering on cards. Marketplace fees feed the
              prize pool counter for transparency.
            </li>
          </List>
          <p>
            Starting with the 2026/27 club season, the prize pool may pay out in real
            cash (USDC on Base). The exact mechanics — eligibility, distribution,
            withholding, jurisdictional restrictions — will be published in advance of
            that season and incorporated into these terms by reference.
          </p>
        </Section>

        <Section id="not-gambling" title="Not gambling, not investment advice">
          <p>
            TeamFooty is a skill-based fantasy game. Your performance is determined by
            your strategic decisions (squad selection, captain choice, marketplace
            timing, barter craft) and the real-world performance of the players you
            picked, not by chance.
          </p>
          <p>
            Cards have collectible and gameplay value but are not securities,
            investments, or financial instruments. Don&apos;t buy cards expecting
            them to appreciate — buy them because you want to play.
          </p>
        </Section>

        <Section id="acceptable-use" title="Acceptable use">
          <p>You agree not to:</p>
          <List>
            <li>Use bots, scripts, or any automation to interact with the service.</li>
            <li>Manipulate the marketplace through wash trades, collusion, or fake offers.</li>
            <li>Exploit bugs to your benefit instead of reporting them.</li>
            <li>Reverse engineer, scrape at scale, or rebuild the service.</li>
            <li>Harass other users, post abusive content, or impersonate anyone.</li>
            <li>Use the service to launder funds or evade sanctions.</li>
            <li>Interfere with the integrity or operation of the service.</li>
          </List>
          <p>
            We reserve the right to suspend or terminate accounts that break these
            rules, and to reverse marketplace transactions that resulted from abuse
            or exploit.
          </p>
        </Section>

        <Section id="our-ip" title="Intellectual property">
          <p>
            We own the TeamFooty platform, brand, design, code, and original card
            artwork. You can&apos;t copy or reuse those without permission. Player names
            and likenesses belong to the respective rights holders; we depict them
            under fair use for a commentary/fantasy product.
          </p>
        </Section>

        <Section id="disclaimer" title="Disclaimers and liability">
          <p>
            The service is provided &quot;as is&quot; without warranty of any kind. We do our
            best to keep things working, but we don&apos;t guarantee uninterrupted access,
            error-free operation, or the persistence of any specific match data,
            scoring outcome, or third-party service we depend on.
          </p>
          <p>
            To the maximum extent permitted by law, we&apos;re not liable for indirect,
            incidental, consequential, or punitive damages, or for losses caused by
            blockchain network issues, gas pricing, third-party APIs, or
            sub-processor outages. Our aggregate liability to you is capped at the
            greater of (a) $100 USD or (b) the total fees you paid us in the 12
            months prior to the claim.
          </p>
        </Section>

        <Section id="indemnify" title="Indemnification">
          <p>
            You agree to indemnify and hold harmless TeamFooty, its operators, and
            its affiliates from any claim arising out of your use of the service,
            your violation of these terms, or your violation of any law or third-
            party rights.
          </p>
        </Section>

        <Section id="termination" title="Termination">
          <p>
            You can stop using the service or delete your account at any time
            (contact us to request full deletion). We can suspend or terminate your
            access if you breach these terms or if continuing to serve you would
            expose us to legal risk. On-chain card ownership is unaffected by
            termination — you keep what&apos;s in your wallet.
          </p>
        </Section>

        <Section id="changes" title="Changes to these terms">
          <p>
            We may update these terms. Material changes will be announced in-app and
            by email; continuing to use the service after the effective date counts
            as acceptance.
          </p>
        </Section>

        <Section id="governing-law" title="Governing law and disputes">
          <p>
            These terms are governed by the laws of the operator&apos;s registered
            jurisdiction, without regard to conflict-of-law rules. Disputes go first
            to good-faith negotiation; if that fails, to the courts of that
            jurisdiction. (Specific jurisdiction will be confirmed before public
            launch.)
          </p>
        </Section>

        <Section id="contact" title="Contact">
          <p>
            Questions about these terms — email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-foreground underline">{CONTACT_EMAIL}</a>.
          </p>
        </Section>

        <p className="mono uppercase text-[10px] tracking-[0.06em] text-muted pt-6 border-t border-border-subtle/50">
          Last updated {LAST_UPDATED}
        </p>
      </article>
    </main>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="space-y-3 scroll-mt-20">
      <h2 className="font-display text-text-primary text-2xl md:text-3xl leading-tight">
        {title}
      </h2>
      <div className="space-y-3">{children}</div>
    </section>
  )
}

function List({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc pl-5 space-y-2">{children}</ul>
}
