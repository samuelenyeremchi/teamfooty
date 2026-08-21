import { cn } from "@/lib/utils"
import { PageHeader } from "@/components/ui/page-header"
import { PositionScoring } from "@/components/rules/position-scoring"

// /rules — S26/27 rebuild reframe.
//
// Scope:
//   - The Game (multi-use cards thesis, year-round + tournament play)
//   - Six competitions (one section per comp + scoring table)
//   - How it works (rounds, locks, pre-fill)
//   - Cards & Packs
//   - Payouts (USDG rewards pool, top-N curve)
//   - Marketplace (10% fee, split 90/10 pool/operator)
//   - Burn / Combine / Replace
//
// TOC sidebar (sticky desktop, collapsed dropdown mobile) per design
// spec round 6. Each section has an anchor id matching its slug so
// HelpButton deep-links land on the right block.

const TOC_ITEMS = [
  { id: "the-game", label: "The game" },
  { id: "competitions", label: "Competitions" },
  { id: "how-it-works", label: "How it works" },
  { id: "cards-packs", label: "Cards & packs" },
  { id: "payouts", label: "Payouts" },
  { id: "marketplace", label: "Marketplace" },
  { id: "burn", label: "Burn, combine & replace" },
]

export default function RulesPage() {
  return (
    <>
      <PageHeader
        breadcrumb="How the game works"
        title="Rules & scoring"
        subtitle="One collection, six competitions, USDG rewards."
      />

      <div className="px-5 md:px-10 pt-5 md:pt-6 pb-16 max-w-6xl mx-auto md:flex md:gap-8">
        {/* TOC sidebar — sticky on desktop, top-of-page jumplist on mobile. */}
        <aside className="md:sticky md:top-5 md:self-start md:w-52 md:shrink-0 mb-6 md:mb-0">
          <div className="md:block hidden">
            <p className="eyebrow mb-2.5">Contents</p>
            <ul className="space-y-1">
              {TOC_ITEMS.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className="block px-2 py-1.5 text-sm text-muted hover:text-text-primary hover:bg-foreground/5 rounded-md transition-colors"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          {/* Mobile: collapsed jumplist as a flex-wrap of pills. */}
          <div className="md:hidden flex flex-wrap gap-1.5">
            {TOC_ITEMS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="mono uppercase text-[10px] tracking-[0.06em] font-semibold px-2.5 py-1 rounded-md border border-border-subtle text-muted hover:text-text-primary"
              >
                {item.label}
              </a>
            ))}
          </div>
        </aside>

      <div className="flex-1 max-w-3xl flex flex-col gap-7">

        {/* THE GAME ----------------------------------------------------- */}
        <Section id="the-game" title="The game">
          <p className="text-sm text-text-secondary leading-relaxed">
            TeamFooty runs six competitions across Europe&apos;s top five
            leagues and the Champions League. One Starter Pack of 11 cards
            lets you compete in all of them. Each card works in every
            competition — Mbappé can anchor your Pep&apos;s lineup, be your
            goalscorer in Cristiano&apos;s Verdict, your assister in
            Lionel&apos;s Needle, and if his club is in Europe he plays in
            Carlo&apos;s Stoicism too.
          </p>
          <Subhead>Multi-use cards</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            One inventory, six competitions. A busy GK on a mid-tier team can
            outscore a clean-sheet GK in Thibaut&apos;s Wall. A defender who
            barely registers in Pep&apos;s Madness can lead the board in
            Ngolo&apos;s Shield if he tackles enough. Trade for the players
            who fit how you want to win.
          </p>
          <Subhead>USDG rewards · year-round</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            Season rewards are paid in <strong>USDG</strong>, funded by the
            marketplace fee — 90% of every fee goes into the competition
            pools. Top finishers in each comp split their pool at
            season-end. Separately, your cards are yours: list them on the
            <strong> marketplace</strong> and other players buy them in
            USDG at whatever the market pays.
          </p>
        </Section>

        {/* COMPETITIONS ------------------------------------------------- */}
        <Section id="competitions" title="Competitions">
          <CompCard
            name="Pep's Madness"
            kind="Lineup competition"
            blurb="Build a lineup. 8 starters + 3 bench. Captain earns 1.5×."
            position="Open · all positions"
            slots="8 starters + 3 bench"
            captain={true}
            rows={[
              ["60+ minutes", "+2"],
              ["< 60 minutes (sub)", "+1"],
              ["Assist", "+3"],
              ["Yellow card", "−1"],
              ["Red card", "−3"],
              ["Own goal", "−2"],
            ]}
          >
            <PositionScoring
              positions={{
                GK: [
                  ["Goal", "+10"],
                  ["Clean sheet", "+4"],
                  ["Save (per 3)", "+1"],
                  ["Penalty save", "+5"],
                  ["Goals conceded (per 2)", "−1"],
                ],
                DEF: [
                  ["Goal", "+6"],
                  ["Clean sheet", "+4"],
                  ["Tackle won", "+0.5"],
                  ["Interception", "+0.5"],
                  ["Block", "+0.5"],
                ],
                MID: [
                  ["Goal", "+5"],
                  ["Key pass", "+1"],
                  ["Tackle won", "+0.5"],
                  ["Interception", "+0.5"],
                  ["Successful dribble", "+0.5"],
                  ["85%+ pass completion", "+1"],
                ],
                FWD: [
                  ["Goal", "+4"],
                  ["Shot on target", "+1"],
                  ["Successful dribble", "+1"],
                  ["Key pass", "+1"],
                ],
              }}
            />
          </CompCard>

          <CompCard
            name="Carlo's Stoicism"
            kind="Lineup competition"
            blurb="The same lineup format, played over the Champions League. You need an XI whose clubs are in Europe."
            position="Open · all positions"
            slots="8 starters + 3 bench"
            captain={true}
            rows={[
              ["Same scoring as Pep's Madness", "—"],
              ["League phase weighting", "40%"],
              ["Knockout weighting", "60%"],
            ]}
          />

          <CompCard
            name="Cristiano's Verdict"
            kind="Stat competition"
            blurb="Pick the goalscorers. Open-play goals score more than penalties."
            position="Open · all positions"
            slots="3 starters + 2 bench"
            rows={[
              ["Open-play goal", "+4"],
              ["Penalty goal", "+2"],
            ]}
          />

          <CompCard
            name="Lionel's Needle"
            kind="Stat competition"
            blurb="Pick the creators. Assists are the headline; key passes provide the floor."
            position="Open · all positions"
            slots="3 starters + 2 bench"
            rows={[
              ["Assist (any kind)", "+4"],
              ["Key pass", "+1"],
            ]}
          />

          <CompCard
            name="Ngolo's Shield"
            kind="Stat competition"
            blurb="Pick the defensive juggernauts. Tackles, interceptions, blocks — all score the same."
            position="Open · all positions"
            slots="3 starters + 2 bench"
            rows={[
              ["Tackle won", "+1"],
              ["Interception", "+1"],
              ["Block", "+1"],
            ]}
          />

          <CompCard
            name="Thibaut's Wall"
            kind="Stat competition"
            blurb="Pick busy goalkeepers. Penalty saves swing the curve."
            position="Goalkeepers only"
            slots="2 starters + 1 bench"
            rows={[
              ["Save", "+1"],
              ["Penalty save", "+5"],
              ["Clean sheet", "+3"],
            ]}
          />

          <p className="text-muted text-xs italic">
            Two more competitions launch in Season 26/27 once richer Opta-grade
            data lands: Juninho&apos;s Gambit (set-pieces — direct free-kicks,
            corner goals, set-piece assists) and Luka&apos;s Lenses (playmakers
            — big chances created).
          </p>
        </Section>

        {/* HOW IT WORKS ------------------------------------------------- */}
        <Section id="how-it-works" title="How it works">
          <Subhead>Submission cadence</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            One round per <strong>gameweek</strong> — GW1, GW2, GW3 and so
            on. Picks lock <strong>1 hour before</strong> the gameweek&apos;s
            first kickoff.
          </p>
          <p className="text-sm text-text-secondary leading-relaxed mt-2">
            A gameweek is a week in which <strong>all five leagues play a
            league matchday</strong>. The five don&apos;t share a calendar —
            different matchday counts, different cup weekends, different
            winter breaks — so weeks where they don&apos;t line up are
            skipped rather than scored lopsided. That turns a ~38-matchday
            season into roughly <strong>20–25 gameweeks</strong>.
          </p>
          <p className="text-sm text-text-secondary leading-relaxed mt-2">
            Two consequences worth knowing. A gameweek is not a matchday:
            GW7 might be La Liga&apos;s MD9 and the Bundesliga&apos;s MD8.
            And gameweek numbers run consecutively while the dates between
            them jump — a fortnight&apos;s gap in the calendar is a skipped
            week, not a missing one.
          </p>
          <p className="text-sm text-text-secondary leading-relaxed mt-2">
            The Champions League runs on its own published calendar and
            isn&apos;t equalized — Carlo&apos;s Stoicism scores its matchdays
            as they fall.
          </p>
          <Subhead>Pre-filled stat-comp picks</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            When you open your pack, we run a heuristic over your inventory
            and seed your first round&apos;s picks for the 5 stat
            competitions — best goalscorers in your pack go to
            Cristiano&apos;s, best assisters to Lionel&apos;s, etc. Customize
            anytime before the round-lock.
          </p>
          <Subhead>Captain (lineup comps only)</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            Pick one starter as captain. Their points are multiplied by 1.5×.
            Stat competitions are captain-free.
          </p>
        </Section>

        {/* CARDS & PACKS ----------------------------------------------- */}
        <Section id="cards-packs" title="Cards &amp; packs">
          <div className="grid grid-cols-2 gap-3 text-sm mb-2">
            <Stat label="Starter Pack" value="11 cards · 5 USDG · 1 per account" />
            <Stat label="UCL Pack" value="11 UCL-club cards · 5 USDG · 1 per account" />
            <Stat label="Transfer Booster" value="4 cards · 3 USDG · Thursdays, limited" />
            <Stat label="Card cap" value="30 cards" />
          </div>
          <Subhead>Player ranks &amp; pull rates</Subhead>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <Rank tone="worldclass" name="World Class" rate="2%" />
            <Rank tone="elite" name="Elite" rate="8%" />
            <Rank tone="firstteam" name="First Team" rate="25%" />
            <Rank tone="squad" name="Squad Player" rate="65%" />
          </div>
        </Section>

        {/* PAYOUTS ------------------------------------------------------ */}
        <Section id="payouts" title="Rewards">
          <Subhead>End-of-season payout</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            Rewards are paid out at the <strong>end of each season</strong>
            in <strong>USDG</strong>. League and stat competitions score
            every gameweek evenly. Carlo&apos;s Stoicism has two phases, so
            it weights <strong>40% league phase, 60% knockouts</strong> —
            the rounds that matter more count for more.
          </p>

          <Subhead>How many places get paid</Subhead>
          <table className="w-full text-sm mt-1 border border-border-subtle rounded-md overflow-hidden">
            <thead className="bg-surface-elevated">
              <tr>
                <th className="text-left px-3 py-2 text-text-primary text-xs font-semibold">Active in comp</th>
                <th className="text-right px-3 py-2 text-text-primary text-xs font-semibold">Places paid</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["≤ 1,000", "Top 10"],
                ["1,001 – 2,500", "Top 50"],
                ["2,501 – 5,000", "Top 200"],
                ["5,001 – 10,000", "Top 500"],
                ["> 10,000", "Top 10%"],
              ].map(([a, b], i) => (
                <tr key={i} className="border-t border-border-subtle">
                  <td className="px-3 py-2 text-text-secondary">{a}</td>
                  <td className="px-3 py-2 text-text-secondary text-right mono tab">{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-muted text-xs italic mt-2">
            Card payouts (packs + Elite cards for 26/27) follow a separate
            curve, not yet finalized.
          </p>

          <Subhead>Distribution within paid places</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            #1 takes 22%, #2 takes 14%, #3 takes 10%. Places #4–10 get 5%
            each (35% combined). The rest fans out across #11+ at decreasing
            rates. <strong>$1 minimum payout floor</strong> — places below
            the floor are dropped from the curve until each remaining payee
            gets ≥ $1.
          </p>
        </Section>

        {/* MARKETPLACE -------------------------------------------------- */}
        <Section id="marketplace" title="Marketplace">
          <Subhead>Fees</Subhead>
          <table className="w-full text-sm mt-1 border border-border-subtle rounded-md overflow-hidden">
            <thead className="bg-surface-elevated">
              <tr>
                <th className="text-left px-3 py-2 text-text-primary text-xs font-semibold">Item</th>
                <th className="text-right px-3 py-2 text-text-primary text-xs font-semibold">% of trade</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Total fee on cash trades", "10.0%"],
                ["To competition rewards pools", "9.0%"],
                ["To TeamFooty", "1.0%"],
                ["Barter (card-for-card) fee", "0%"],
              ].map(([a, b], i) => (
                <tr key={i} className="border-t border-border-subtle">
                  <td className="px-3 py-2 text-text-secondary">{a}</td>
                  <td className="px-3 py-2 text-text-secondary text-right mono tab">{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-sm text-text-secondary leading-relaxed mt-3">
            The fee is paid by the seller: list at 100 USDG and 90 lands in your wallet. Nine tenths of the fee splits across the six competition rewards pools; the remaining tenth is TeamFooty&apos;s revenue.
          </p>
          <p className="text-sm text-text-secondary leading-relaxed mt-3">
            <strong>Barters are zero-fee.</strong> Card-for-card trades pay
            nothing into platform or pools — pure craft.
          </p>
        </Section>

        {/* BURN -------------------------------------------------------- */}
        <Section id="burn" title="Burn, combine &amp; replace">
          <p className="text-sm text-text-secondary leading-relaxed">
            <strong>Burn:</strong> Trade in cards you don&apos;t want for a
            chance at something you do.
            <br />
            <strong>Combine:</strong> Burn 2–10 lower-rank cards for a chance
            at a higher-rank pull.
            <br />
            <strong>Replace:</strong> Swap a card for a random same-rank
            player — useful for retired or unsupported players.
          </p>
          <p className="text-muted text-xs italic">
            Burns are permanent. Pick carefully.
          </p>
        </Section>
      </div>
      </div>
    </>
  )
}

// primitives

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section
      id={id}
      // scroll-mt accounts for the sticky page-header offset on
      // anchor jumps so titles aren't hidden under the chrome.
      className="bg-surface-raised border border-border-subtle rounded-lg p-5 md:p-6 flex flex-col gap-3 scroll-mt-24"
    >
      <h2 className="font-display text-2xl text-text-primary tracking-tight">{title}</h2>
      {children}
    </section>
  )
}

function Subhead({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="eyebrow mt-2 mb-1">{children}</h3>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface-elevated rounded-md px-3 py-2 border border-border-subtle">
      <p className="eyebrow text-[9px]">{label}</p>
      <p className="text-text-primary font-semibold text-sm mt-0.5">{value}</p>
    </div>
  )
}

function Rank({ tone, name, rate }: { tone: string; name: string; rate: string }) {
  const colorClass = tone === "worldclass" ? "text-rank-worldclass"
    : tone === "elite" ? "text-rank-elite"
    : tone === "firstteam" ? "text-rank-firstteam"
    : "text-rank-squad"
  return (
    <div className="bg-surface-elevated rounded-md px-3 py-2 border border-border-subtle flex items-center justify-between">
      <span className={cn("font-semibold text-sm", colorClass)}>{name}</span>
      <span className="mono tab text-xs text-text-secondary">{rate}</span>
    </div>
  )
}

// CompCard

function CompCard({
  name, kind, blurb, position, slots, captain, rows, children,
}: {
  name: string
  kind: string
  blurb: string
  position: string
  slots: string
  captain?: boolean
  rows: [string, string][]
  /** Optional content rendered below the universal scoring table — used
   *  by Pep's Madness to add the position-tabbed scoring without
   *  bloating every other comp card. */
  children?: React.ReactNode
}) {
  return (
    <div className="rounded-md border border-border-subtle bg-surface-elevated overflow-hidden">
      <div className="px-4 py-3 border-b border-border-subtle">
        <p className="mono uppercase text-[9px] tracking-[0.14em] text-muted">{kind}</p>
        <h4 className="font-display text-lg text-text-primary mt-0.5">{name}</h4>
        <p className="text-text-secondary text-sm mt-1.5">{blurb}</p>
      </div>
      <div className="px-4 py-3 grid grid-cols-3 gap-4 border-b border-border-subtle text-xs">
        <div className="min-w-0">
          <p className="eyebrow text-[8px] tracking-[0.06em]">Slots</p>
          <p className="text-text-primary mt-0.5 text-[12px]">{slots}</p>
        </div>
        <div className="min-w-0">
          <p className="eyebrow text-[8px] tracking-[0.06em]">Eligibility</p>
          <p className="text-text-primary mt-0.5 text-[12px]">{position}</p>
        </div>
        <div className="min-w-0">
          <p className="eyebrow text-[8px] tracking-[0.06em]">Captain</p>
          <p className="text-text-primary mt-0.5 text-[12px]">{captain ? "Yes (1.5×)" : "No"}</p>
        </div>
      </div>
      <div className="px-4 py-3">
        <p className="eyebrow text-[8px] mb-2">
          Scoring{children && " · all positions"}
        </p>
        <table className="w-full text-sm">
          <tbody>
            {rows.map(([action, pts], i) => (
              <tr key={i} className={i > 0 ? "border-t border-border-subtle/40" : ""}>
                <td className="py-1.5 text-text-secondary">{action}</td>
                <td className="py-1.5 text-right mono tab text-text-primary">{pts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {children && (
        <div className="border-t border-border-subtle">{children}</div>
      )}
    </div>
  )
}
