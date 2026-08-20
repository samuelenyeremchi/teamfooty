// Privacy Policy — starting draft. PLAIN-LANGUAGE summary of how
// TeamFooty actually uses your data, mapped to the integrations
// shipped today (Privy, Supabase, Vercel, Cloudflare, Sentry, Upstash).
//
// LEGAL NOTE: this page was drafted from the audited data flows;
// it has NOT been reviewed by a lawyer. Before public launch, have
// counsel pass over jurisdiction-specific obligations (GDPR, CCPA,
// COPPA, age-gating, gaming/fantasy-sports rules in your operating
// regions).

import type { Metadata } from "next"
import Link from "next/link"
import { Brandmark } from "@/components/ui/brandmark"

export const metadata: Metadata = {
  title: "Privacy Policy | TeamFooty",
  description: "How TeamFooty collects, uses, and protects your data.",
}

const LAST_UPDATED = "2026-05-08"
const CONTACT_EMAIL = "support@teamfooty.app"

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border-subtle px-5 md:px-10 pt-6 md:pt-10 pb-6">
        <div className="max-w-3xl mx-auto">
          <Link href="/" className="inline-block mb-6">
            <Brandmark variant="horizontal" size="md" />
          </Link>
          <div className="eyebrow mb-2">Legal · {LAST_UPDATED}</div>
          <h1 className="font-display leading-none text-text-primary text-3xl md:text-[44px]">
            Privacy Policy
          </h1>
          <p className="mt-2.5 text-text-secondary text-sm md:text-[14px]">
            What we collect, why we collect it, and what you can do about it.
          </p>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-5 md:px-10 py-8 md:py-12 space-y-10 text-text-secondary leading-relaxed">
        <Section id="who-we-are" title="Who we are">
          <p>
            TeamFooty (&quot;we&quot;, &quot;us&quot;) is a fantasy football game built around tradeable
            player cards, operated for the duration of the FIFA World Cup 2026 and onward.
            Contact: <a href={`mailto:${CONTACT_EMAIL}`} className="text-foreground underline">{CONTACT_EMAIL}</a>.
          </p>
        </Section>

        <Section id="what-we-collect" title="What we collect">
          <p>We collect only the data we actually need to run the game. Specifically:</p>
          <List>
            <li>
              <strong>Account &amp; auth (via Privy):</strong> the email address, Google,
              Apple, or X account you sign in with; your Privy user ID; and an embedded
              wallet address provisioned for you. We do not see or store your password.
            </li>
            <li>
              <strong>Profile:</strong> display name and avatar URL (sourced from your social
              login or set in-app), referral code, and toggles you set in Settings.
            </li>
            <li>
              <strong>Gameplay state:</strong> your card collection, squad selections, lineup
              picks per round, marketplace listings and offers, balance ledger entries.
            </li>
            <li>
              <strong>Notifications:</strong> if you opt in to push, we store the Web Push
              subscription endpoint and keys for your device. You can revoke at any time
              from Settings or your browser/OS.
            </li>
            <li>
              <strong>Network metadata:</strong> IP address (for rate-limiting and abuse
              detection only — not for ad targeting), user-agent string, request IDs, and
              error reports.
            </li>
            <li>
              <strong>On-chain records:</strong> when your cards mint on Robinhood Chain, your wallet
              address and the card token IDs become public on Robinhood Chain. We
              cannot delete, edit, or hide those records — that&apos;s the nature of public
              ledgers.
            </li>
          </List>
        </Section>

        <Section id="how-we-use-it" title="How we use it">
          <List>
            <li>To authenticate you and keep your session active.</li>
            <li>To run the game: render your squad, score your lineup, settle the marketplace.</li>
            <li>To show leaderboards, listings, and offers to other users (your display name and avatar are visible; your email is not).</li>
            <li>To send notifications you&apos;ve opted in to (round-lock reminders, upcoming matches, marketplace events).</li>
            <li>To detect and stop fraud, abuse, multi-accounting, and automated trading.</li>
            <li>To debug crashes via aggregated error reports.</li>
          </List>
          <p>
            We do not sell your data. We do not run third-party advertising or analytics
            cookies. We do not build a behavioural profile of you for targeting.
          </p>
        </Section>

        <Section id="sub-processors" title="Who else processes your data">
          <p>
            To run the service we use a small set of vendors. Each only sees the data it
            needs:
          </p>
          <List>
            <li><strong>Privy</strong> (privy.io): authentication, embedded wallets, OAuth handshakes.</li>
            <li><strong>Supabase</strong>: hosted Postgres database where gameplay state lives.</li>
            <li><strong>Vercel</strong>: web hosting and serverless functions.</li>
            <li><strong>Cloudflare</strong>: DNS, DDoS protection, and proxy in front of the site.</li>
            <li><strong>Sentry</strong>: error and performance monitoring (10% session replay sample).</li>
            <li><strong>Upstash</strong>: Redis-backed rate limiting; sees IPs and user IDs only.</li>
            <li><strong>football-data.org / API-Football / FBref</strong>: real-world match statistics; we send no user data — these are read-only.</li>
            <li><strong>Base (Coinbase L2)</strong>: public blockchain that records your card ownership.</li>
          </List>
        </Section>

        <Section id="cookies" title="Cookies and similar tech">
          <p>
            Privy sets a session cookie so you stay signed in across page loads. We
            store your theme preference and a small amount of UI state in
            <code className="mono text-foreground/90"> localStorage</code>. We do not
            use third-party analytics or advertising cookies.
          </p>
        </Section>

        <Section id="on-chain" title="On-chain data is permanent">
          <p>
            When you buy a pack, the matching ERC-1155 cards are minted on Robinhood Chain, with
            your embedded wallet address as the recipient. That mint and any subsequent
            trades are recorded permanently on the public Robinhood Chain. We can&apos;t
            delete or edit those records, and they&apos;re visible to anyone using a block
            explorer. If you want a deeper level of privacy on-chain, do not use the
            marketplace.
          </p>
        </Section>

        <Section id="your-rights" title="Your rights">
          <p>You can:</p>
          <List>
            <li><strong>Access</strong> the personal data we hold about you — email <a href={`mailto:${CONTACT_EMAIL}`} className="text-foreground underline">{CONTACT_EMAIL}</a>.</li>
            <li><strong>Correct</strong> profile fields (display name, avatar) directly in Settings.</li>
            <li><strong>Delete</strong> your account — contact us to request full deletion of off-chain data. On-chain card history is permanent (see above).</li>
            <li><strong>Export</strong> your data in a portable format — contact us.</li>
            <li><strong>Withdraw consent</strong> for push notifications anytime from Settings.</li>
          </List>
          <p>
            We&apos;ll respond within 30 days. If you&apos;re in the EU/UK and aren&apos;t happy with
            our response, you can complain to your local data protection authority.
          </p>
        </Section>

        <Section id="age" title="Age requirement">
          <p>
            TeamFooty is for adults. You must be 18+ to create an account. We confirm
            this at sign-up. If we learn a user is underage, we delete the account.
          </p>
        </Section>

        <Section id="retention" title="How long we keep things">
          <List>
            <li><strong>Account data:</strong> until you delete your account.</li>
            <li><strong>Gameplay history (squads, lineups, balance ledger):</strong> indefinitely while your account exists, for leaderboard integrity.</li>
            <li><strong>Server logs:</strong> 30 days.</li>
            <li><strong>Sentry error reports:</strong> 30–90 days.</li>
            <li><strong>On-chain records:</strong> permanent and outside our control.</li>
          </List>
        </Section>

        <Section id="transfers" title="International data transfers">
          <p>
            Our vendors operate in the United States and the European Union. By using
            TeamFooty you consent to your data being processed in those regions.
          </p>
        </Section>

        <Section id="changes" title="Changes to this policy">
          <p>
            If we change how we handle your data we&apos;ll update this page and bump the
            &quot;Last updated&quot; date at the top. For material changes we&apos;ll email account
            holders directly.
          </p>
        </Section>

        <Section id="contact" title="Contact">
          <p>
            Questions, requests, or complaints — email{" "}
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
