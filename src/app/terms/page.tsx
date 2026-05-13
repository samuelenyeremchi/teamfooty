// Terms of Service — rewritten for the $TF closed-loop economy.
//
// LEGAL POSTURE:
//   - Operator is registered in Anjouan (or another permissive
//     jurisdiction TBD before launch); these terms select Anjouan
//     law and Anjouan courts as the contractual home base. Same
//     pattern Picks, Stake-derivatives, and other web3 operators
//     use.
//   - Disputes route to confidential AAA arbitration on an
//     individual basis. Class action and class arbitration waived.
//   - Liability capped at USD 250 — enough to satisfy "must have
//     a cap but not zero" courts while making individual lawsuits
//     economically unviable.
//   - Claim period: 1 year from accrual. Beats US 4-year
//     contractual default and matches typical offshore norms.
//   - No operator cash payouts for competition outcomes. All
//     rewards in non-redeemable $TF + tradeable cards. Cash exit
//     is user-to-user via the marketplace (operator takes 5% fee).
//   - Geofenced jurisdictions enumerated. Users in any other
//     market self-attest they're permitted to use the service.
//
// LEGAL NOTE: scaffolded for shipping; specialist counsel must
// review before public launch — especially the gaming /
// fantasy-sports characterisation in your eventual operating
// jurisdictions and the FIFPRO / IP fair-use defence for player
// likenesses (we silhouette/AI-generate to sidestep entirely).

import type { Metadata } from "next"
import Link from "next/link"
import { Brandmark } from "@/components/ui/brandmark"

export const metadata: Metadata = {
  title: "Terms of Service | TeamFooty",
  description: "The rules of using TeamFooty.",
}

const LAST_UPDATED = "2026-05-13"
const CONTACT_EMAIL = "support@teamfooty.app"

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border-subtle px-5 md:px-10 pt-6 md:pt-10 pb-6">
        <div className="max-w-3xl mx-auto">
          <Link href="/" className="inline-block mb-6">
            <Brandmark variant="horizontal" size="md" />
          </Link>
          <div className="eyebrow mb-2">Legal · Effective {LAST_UPDATED}</div>
          <h1 className="font-display leading-none text-text-primary text-3xl md:text-[44px]">
            Terms of Service
          </h1>
          <p className="mt-2.5 text-text-secondary text-sm md:text-[14px]">
            The rules for using TeamFooty. Read these before you sign up.
          </p>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-5 md:px-10 py-8 md:py-12 space-y-10 text-text-secondary leading-relaxed">

        {/* ============= IMPORTANT LEGAL NOTICE ============= */}
        <section className="border border-state-warning/40 bg-state-warning/5 rounded-lg p-5 space-y-3">
          <p className="mono uppercase text-[10px] tracking-[0.14em] text-state-warning font-semibold">
            Important legal notice
          </p>
          <p className="text-text-primary text-[14px]">
            These terms contain provisions that affect your legal rights, including:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-[14px]">
            <li>A <strong>BINDING ARBITRATION</strong> provision and <strong>CLASS ACTION WAIVER</strong> requiring disputes to be resolved through individual arbitration.</li>
            <li>A <strong>LIMITATION OF LIABILITY</strong> capped at <strong>USD 250</strong>.</li>
            <li>A <strong>LIMITATION PERIOD</strong> of <strong>ONE YEAR</strong> for any claim arising from the Services.</li>
            <li>A waiver of the right to participate in class, collective, or representative actions.</li>
          </ul>
          <p className="text-text-primary text-[14px]">
            By creating an Account or using the Services, you agree to be legally bound by these Terms.
          </p>
        </section>

        <Section id="acceptance" title="1. Acceptance">
          <p>
            By creating an account, accessing, or using TeamFooty (the &quot;Service&quot;), you agree
            to these Terms of Service (&quot;Terms&quot;). If you don&apos;t agree, you must stop using
            the Service immediately.
          </p>
          <p>
            You confirm that (a) you have read and understood these Terms in full, (b) you
            are of legal age and capacity to enter a binding agreement in your jurisdiction,
            and (c) you agree to resolve disputes through binding individual arbitration as
            described below.
          </p>
        </Section>

        <Section id="operator" title="2. The Operator">
          <p>
            The Service is operated by TeamFooty, a company registered in Anjouan
            (&quot;TeamFooty&quot;, &quot;we&quot;, &quot;us&quot;). All contracts under these Terms are with that
            entity and are governed by Anjouan law.
          </p>
        </Section>

        <Section id="definitions" title="3. Definitions">
          <List>
            <li><strong>Account</strong> — a registered user account on the Service.</li>
            <li><strong>Cards</strong> — ERC-1155 player collectibles minted on the Base blockchain.</li>
            <li><strong>$TF</strong> — a non-tradable, non-withdrawable in-game currency. 777 $TF equals USD 1 of in-Store credit, for display only.</li>
            <li><strong>Forge Tickets</strong> — virtual combine inputs (Wood, Bronze, Silver) purchased with $TF.</li>
            <li><strong>Marketplace</strong> — the in-Service venue where users buy, sell, offer on, and barter Cards with one another.</li>
            <li><strong>Rewards</strong> — in-game value awarded by TeamFooty (e.g. $TF, Forge Tickets, packs). Rewards are not money.</li>
            <li><strong>Services</strong> — the TeamFooty website, applications, APIs, and all related software and content.</li>
          </List>
        </Section>

        <Section id="eligibility" title="4. Eligibility and restricted jurisdictions">
          <p>
            <strong>Age.</strong> You must be at least 18 years old, or the legal age of
            majority in your jurisdiction, whichever is higher.
          </p>
          <p>
            <strong>Restricted jurisdictions.</strong> The Service is not available to
            users who are residents of, located in, or accessing the Service from any of
            the following jurisdictions:
          </p>
          <List>
            <li>The United Kingdom.</li>
            <li>France, Germany, the Netherlands.</li>
            <li>The U.S. states of New York, Washington, Idaho, Montana, and Hawaii.</li>
            <li>Cuba, Iran, North Korea, Syria; the Crimea, Donetsk, and Luhansk regions of Ukraine; Russia, Belarus.</li>
            <li>Any other country or territory subject to comprehensive sanctions administered by the United Nations, the European Union, the United States, the United Kingdom, or other relevant authorities.</li>
          </List>
          <p>
            <strong>Your responsibility.</strong> You are solely responsible for ensuring that
            your access to and use of the Service is lawful in your location. TeamFooty
            does not represent or warrant that the Service is appropriate or lawful for use
            in any particular jurisdiction. We may use IP-based geo-blocking and other
            technical controls to enforce these restrictions; you agree not to circumvent
            them.
          </p>
          <p>
            <strong>One account per person.</strong> Multi-accounting, account sharing,
            proxy use, and self-referrals are prohibited and may result in immediate
            termination and forfeiture of in-game balances.
          </p>
        </Section>

        <Section id="account" title="5. Account, identity, and security">
          <p>
            You create your Account through Privy using email, social login, or a wallet
            connection. Privy provisions an embedded wallet for you. You are solely
            responsible for the security of your sign-in method and your wallet&apos;s
            private keys; we cannot recover lost credentials or reverse transactions
            initiated by anyone with access to your Account.
          </p>
          <p>
            We may require identity verification, Know-Your-Customer (KYC), and
            Anti-Money-Laundering (AML) checks at any time before or during your use of
            the Service, and may suspend access pending verification. Withdrawal of
            marketplace proceeds above thresholds we set will require KYC.
          </p>
        </Section>

        <Section id="game" title="6. The Service">
          <p>
            TeamFooty is a skill-based fantasy football game with a built-in secondary
            collectibles marketplace. You build squads across six concurrent competitions
            using player Cards you own, earn points from real-world match performance, and
            trade Cards with other users on the Marketplace. Full game mechanics are
            published at <a href="/rules" className="text-foreground underline">/rules</a>{" "}
            and are incorporated by reference into these Terms.
          </p>
          <p>
            We may add, modify, or remove features (game mechanics, scoring weights,
            competition formats, schedules) at any time. Material changes will be
            communicated in-app or by email.
          </p>
        </Section>

        <Section id="not-gambling" title="7. Skill-based, not gambling">
          <p>
            TeamFooty is a <strong>skill-based</strong> game and digital-collectibles
            marketplace. Outcomes are determined by users&apos; strategic decisions —
            squad selection, captain choices, transfer-market timing, barter and combine
            strategy — applied to publicly observable real-world player performance.
          </p>
          <p>
            <strong>We do not pay cash for competition outcomes.</strong> All Rewards
            issued by TeamFooty are in-game items ($TF, Forge Tickets, packs, exclusive
            Cards). $TF is closed-loop and has no inherent cash value: it is
            non-tradable, non-withdrawable, and only spendable inside the in-app Store.
            Users may independently realise the market value of their Cards by listing
            them on the Marketplace, where other users purchase them; TeamFooty&apos;s
            only fiat-equivalent revenue is a Marketplace fee on those user-to-user
            trades.
          </p>
          <p>
            Cards are collectible digital assets with gameplay utility. They are{" "}
            <strong>not securities, investment products, or financial instruments</strong>.
            Do not acquire Cards in the expectation of profit from the efforts of others.
          </p>
        </Section>

        <Section id="tf" title="8. $TF: in-game currency">
          <List>
            <li>$TF is not a token, not a coin, not a digital asset, and not on-chain. It is a ledger entry maintained by us inside the Service.</li>
            <li>$TF is awarded as Rewards for in-game activity (sign-in streaks, achievements, competition standings, Forge fortune).</li>
            <li>$TF is non-tradable, non-withdrawable, non-transferable, and non-redeemable for fiat or cryptocurrency. The 777 $TF = USD 1 conversion is a display ratio used only inside the in-app Store to price packs, Forge Tickets, and tournament entries.</li>
            <li>$TF balances do not earn interest. Unused $TF expires only if your Account is closed or terminated. We may reset $TF balances to zero at the conclusion of an experimental tournament or beta period upon prior notice.</li>
          </List>
        </Section>

        <Section id="marketplace" title="9. Marketplace, fees, and ownership">
          <List>
            <li>You may list, buy, sell, make offers on, and barter Cards through the in-app Marketplace.</li>
            <li>Cash trades carry a <strong>5% Marketplace fee</strong> on the sale price, deducted automatically and paid by the seller. The fee accrues to the per-competition Rewards Pool at the 777:1 $TF rate and to TeamFooty as operating revenue, as described in <a href="/rules" className="text-foreground underline">/rules</a>.</li>
            <li>Barter trades (Card-for-Card with no cash leg) are fee-free.</li>
            <li>Cards are ERC-1155 tokens minted on the Base blockchain. The on-chain record is the source of truth for Card ownership. Blockchain transactions are public, permanent, and not reversible; we cannot undo a transaction once it is confirmed.</li>
            <li>We may list Cards from a platform reserve to seed Marketplace liquidity. Platform listings are clearly marked.</li>
          </List>
          <p>
            All sales are final once processed. Chargebacks and similar reversals
            initiated through your payment provider will be contested, and persistent or
            fraudulent chargebacks will result in Account termination and forfeiture of
            in-game balances.
          </p>
        </Section>

        <Section id="rewards" title="10. Rewards and pools">
          <p>
            Top finishers in each competition share a Rewards Pool comprised of $TF,
            Forge Tickets, packs, and exclusive non-tradable Cards. The distribution
            curve, eligibility, and payout schedule are published in advance of each
            season at <a href="/rules" className="text-foreground underline">/rules</a> and
            may be adjusted between seasons.
          </p>
          <p>
            We may withhold, void, or reclaim Rewards where required by law, by sanctions
            obligations, or by these Terms (e.g., evidence of fraud, multi-accounting,
            sanctions-listed users). Reward decisions made by TeamFooty are final.
          </p>
        </Section>

        <Section id="digital-asset-risks" title="11. Digital asset and blockchain risks">
          <p>
            By using the Service, you acknowledge and accept the following risks:
          </p>
          <List>
            <li><strong>Volatility and market risk.</strong> Card prices on the Marketplace can fluctuate substantially.</li>
            <li><strong>Custody risk.</strong> Your embedded wallet&apos;s private keys grant full control over your Cards. Loss of those keys means permanent loss of access to those Cards. We cannot recover them.</li>
            <li><strong>Blockchain network risk.</strong> Base may experience downtime, congestion, fee spikes, forks, or other network conditions outside our control. Transaction finality is enforced by Base, not by us.</li>
            <li><strong>Regulatory risk.</strong> The legal status of digital collectibles is evolving. New regulations may impact the Marketplace, the value of Cards, or your ability to use the Service.</li>
            <li><strong>Smart-contract risk.</strong> The contracts the Service depends on are audited but not guaranteed bug-free.</li>
          </List>
        </Section>

        <Section id="acceptable-use" title="12. Acceptable use">
          <p>You agree not to:</p>
          <List>
            <li>Use bots, scripts, scrapers, or any automation to interact with the Service.</li>
            <li>Manipulate the Marketplace through wash trades, collusion, ghost offers, or any similar conduct.</li>
            <li>Exploit bugs, race conditions, or unintended behaviour. Report them via the contact details below — bug bounties are at our sole discretion.</li>
            <li>Multi-account, share your account, sell or transfer your account.</li>
            <li>Use the Service to launder funds, evade sanctions, or facilitate any illegal activity.</li>
            <li>Reverse engineer, decompile, scrape at scale, or rebuild the Service.</li>
            <li>Harass other users, post abusive content, or impersonate anyone.</li>
            <li>Interfere with the integrity or operation of the Service, including DOS, brute-force, and credential-stuffing attacks.</li>
          </List>
          <p>
            We may suspend or terminate your Account, void or seize in-game balances and
            Rewards, and reverse Marketplace transactions that result from prohibited
            conduct. We may also report illegal conduct to law enforcement.
          </p>
        </Section>

        <Section id="ip" title="13. Intellectual property">
          <p>
            We own the TeamFooty platform, brand, code, design, original card artwork,
            generated player identities, and the entire Service. You receive a limited,
            non-exclusive, revocable licence to use the Service for personal,
            non-commercial purposes. You may not copy, modify, distribute, sublicense, or
            create derivative works of any part of the Service without prior written
            consent.
          </p>
          <p>
            Player identities depicted on Cards are fictional — names, attributes, and
            portraits are generated by us and do not reference any specific real person.
            Country flags identify card nationality only and do not imply endorsement by
            any team, federation, or governing body.
          </p>
        </Section>

        <Section id="user-content" title="14. User content">
          <p>
            You are solely responsible for any content you submit to the Service. By
            submitting content, you grant TeamFooty a worldwide, irrevocable,
            royalty-free, sublicensable licence to use, reproduce, modify, distribute,
            and display that content in connection with operating and promoting the
            Service. We may remove content at our discretion.
          </p>
        </Section>

        <Section id="responsible-use" title="15. Responsible use">
          <p>
            If you find yourself spending more time or money on the Service than you can
            comfortably afford, please take a break. Tools to self-impose limits or
            self-exclude may be provided in-app; circumventing those tools (e.g., creating
            a new Account after self-exclusion) is a material breach of these Terms.
          </p>
        </Section>

        <Section id="warranties" title="16. Disclaimer of warranties">
          <p className="uppercase text-[12px] tracking-wide">
            The service is provided &quot;as is&quot; and &quot;as available&quot; without warranties of
            any kind, express or implied. We disclaim all warranties including
            merchantability, fitness for a particular purpose, accuracy,
            non-infringement, and freedom from viruses or harmful components.
          </p>
        </Section>

        <Section id="liability" title="17. Limitation of liability">
          <p className="uppercase text-[12px] tracking-wide">
            To the maximum extent permitted by law, TeamFooty&apos;s total aggregate
            liability to you for any and all claims arising out of or relating to these
            Terms or the Services shall not exceed <strong>USD 250</strong>.
          </p>
          <p className="uppercase text-[12px] tracking-wide">
            TeamFooty shall not be liable for any indirect, incidental, consequential,
            special, punitive, or exemplary damages (including loss of profits, data, or
            use), regardless of the legal theory and even if advised of the possibility of
            such damages.
          </p>
        </Section>

        <Section id="indemnify" title="18. Indemnification">
          <p>
            You agree to indemnify and hold harmless TeamFooty, its operators, affiliates,
            officers, directors, employees, and agents from any claim, demand, loss, or
            damages, including reasonable legal fees, arising out of your use of the
            Service, your breach of these Terms, or your violation of any law or third-
            party rights.
          </p>
        </Section>

        <Section id="termination" title="19. Termination">
          <p>
            You may stop using the Service at any time. We may suspend or terminate your
            access for material breach of these Terms, suspected fraud, regulatory or
            risk-management reasons, or if continuing to serve you would expose us to
            legal risk. On-chain Card ownership survives termination — your Cards remain
            in your wallet — but access to in-game balances, Rewards, achievements, and
            in-Service features is forfeited at termination.
          </p>
        </Section>

        <Section id="arbitration" title="20. Binding arbitration and class waiver">
          <p>
            <strong>Informal resolution.</strong> Before commencing arbitration, you agree
            to first attempt to resolve any dispute informally by contacting{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-foreground underline">{CONTACT_EMAIL}</a>.
            We will respond within 30 days.
          </p>
          <p>
            <strong>Binding arbitration.</strong> All disputes, claims, or controversies
            arising out of or relating to these Terms or the Services that are not
            resolved informally shall be resolved by confidential, binding arbitration on
            an individual basis. Arbitration shall be administered by the American
            Arbitration Association (AAA) in accordance with its rules then in effect.
          </p>
          <p>
            <strong>Class action waiver.</strong> You and TeamFooty agree that each may
            bring claims against the other only in your or its individual capacity, and
            not as a plaintiff or class member in any purported class, collective,
            consolidated, or representative proceeding. The arbitrator may not consolidate
            more than one person&apos;s claims and may not preside over any form of
            representative or class proceeding.
          </p>
          <p>
            <strong>Opt-out.</strong> You may opt out of this arbitration provision by
            sending written notice of your decision to opt out to{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-foreground underline">{CONTACT_EMAIL}</a>{" "}
            within 30 days of your first use of the Service.
          </p>
        </Section>

        <Section id="limitation-period" title="21. One-year limitation period">
          <p>
            Any claim or cause of action arising out of or related to your use of the
            Service or these Terms must be filed within <strong>one (1) year</strong>{" "}
            after the claim or cause of action arose, or it is permanently barred.
          </p>
        </Section>

        <Section id="governing-law" title="22. Governing law and venue">
          <p>
            These Terms are governed by the laws of Anjouan, without regard to its
            conflict-of-law principles. To the extent any dispute is not subject to
            arbitration under Section 20, you consent to the exclusive jurisdiction and
            venue of the competent courts of Anjouan.
          </p>
        </Section>

        <Section id="taxes" title="23. Taxes">
          <p>
            You are solely responsible for all taxes arising from your use of the
            Service, including any taxes on Rewards, Marketplace sale proceeds, or gains
            on Card transactions. We do not provide tax, legal, or investment advice.
          </p>
        </Section>

        <Section id="changes" title="24. Changes to these Terms">
          <p>
            We may update these Terms at any time. Material changes will be announced
            in-app and by email. Continuing to use the Service after the effective date
            of any change constitutes binding acceptance of the revised Terms.
          </p>
        </Section>

        <Section id="severability" title="25. Severability, assignment, no waiver">
          <p>
            If any provision of these Terms is found unenforceable, the remainder of
            these Terms will remain in full force. You may not assign or transfer your
            rights under these Terms. TeamFooty may assign these Terms freely. Our failure
            to enforce any provision is not a waiver of that provision.
          </p>
        </Section>

        <Section id="force-majeure" title="26. Force majeure">
          <p>
            We are not liable for failures or delays caused by events beyond our
            reasonable control, including acts of God, war, terrorism, natural disasters,
            blockchain network outages, third-party API failures, or governmental action.
          </p>
        </Section>

        <Section id="contact" title="27. Contact">
          <p>
            Questions, support requests, or notices regarding these Terms — email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-foreground underline">{CONTACT_EMAIL}</a>.
          </p>
        </Section>

        <p className="mono uppercase text-[10px] tracking-[0.06em] text-muted pt-6 border-t border-border-subtle/50">
          Effective {LAST_UPDATED}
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
