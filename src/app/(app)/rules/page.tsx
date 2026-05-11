import { cn } from "@/lib/utils"
import { PageHeader } from "@/components/ui/page-header"
import { PositionScoring } from "@/components/rules/position-scoring"

// /rules — post-pivot reframe (design spec round 6).
//
// Scope expanded from "Vicente's scoring + season-pool mechanics" to:
//   - The Game (multi-use cards thesis + Season Zero vs S26/27)
//   - Six competitions (one section per comp + scoring table)
//   - How it works (rounds, locks, pre-fill)
//   - Cards & Packs
//   - Payouts (test-USDC explainer + top-N curve + $1 floor)
//   - Marketplace (6% fee split)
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
        subtitle="One pack, six competitions, test-USDC payouts."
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
            TeamFooty has six competitions running across the World Cup. One
            free pack of 11 cards lets you compete in all of them. Each card
            works in every competition — Mbappé can play in Vicente&apos;s
            lineup, be used as a goalscorer for Cristiano&apos;s Verdict, an
            assister for Lionel&apos;s Needle, or a chance creator for
            Luka&apos;s Lenses.
          </p>
          <Subhead>Multi-use cards</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            One inventory, six competitions. A busy GK on a mid-tier team can
            outscore a clean-sheet GK in Thibaut&apos;s Wall. A set-piece
            taker who never wins you many points in Vicente&apos;s Patience
            can be the difference in Juninho&apos;s Gambit. Trade for the
            players who fit how you want to win.
          </p>
          <Subhead>Season Zero · World Cup 2026</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            Prize pool payouts for Season Zero are in <strong>test-USDC</strong>.
            The system shows exactly how it will work when the app goes live
            with real cash in the 26/27 season. However, leaders in the Season
            Zero competitions will win <strong>guaranteed packs and cards</strong>{" "}
            for the 26/27 season.
          </p>
        </Section>

        {/* COMPETITIONS ------------------------------------------------- */}
        <Section id="competitions" title="Competitions">
          <CompCard
            name="Vicente's Patience"
            kind="Lineup competition"
            blurb="Build a lineup. 8 starters + 3 bench. Captain earns 1.5×."
            position="Open · all positions"
            slots="8 starters + 3 bench"
            captain={true}
            rows={[
              ["60+ minutes", "+2"],
              ["< 60 minutes (sub)", "+1"],
              ["Assist", "+3"],
              ["MOTM", "+3"],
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
                  ["Tackle / interception / block", "+0.5"],
                  ["Clearance", "+0.3", "gap"],
                  ["Dribbled past", "−0.5"],
                ],
                MID: [
                  ["Goal", "+5"],
                  ["Chance created", "+1"],
                  ["Key pass", "+0.5"],
                  ["Through ball", "+1", "gap"],
                  ["Successful dribble", "+0.5"],
                  ["90%+ pass completion", "+1"],
                ],
                FWD: [
                  ["Goal", "+4"],
                  ["Shot on target", "+0.5"],
                  ["Successful dribble", "+0.5"],
                  ["Chance created", "+1"],
                  ["Big chance missed", "−1", "gap"],
                ],
              }}
            />
          </CompCard>

          <CompCard
            name="Cristiano's Verdict"
            kind="Stat competition"
            blurb="Pick the most likely goalscorers. Different goal types pay different points."
            position="Open · all positions"
            slots="3 starters + 2 bench"
            rows={[
              ["Goal in box", "+3", "gap"],
              ["Goal outside box", "+4", "gap"],
              ["Free-kick goal", "+5"],
              ["Penalty goal", "+2"],
            ]}
          />

          <CompCard
            name="Lionel's Needle"
            kind="Stat competition"
            blurb="Pick the assisters. All assist types count."
            position="Open · all positions"
            slots="3 starters + 2 bench"
            rows={[["Assist (any kind)", "+4"]]}
          />

          <CompCard
            name="Luka's Lenses"
            kind="Stat competition"
            blurb="Pick the playmakers. The bigger the chance created, the better."
            position="Open · all positions"
            slots="3 starters + 2 bench"
            rows={[
              ["Chance created", "+2"],
              ["Big chance created", "+5", "gap"],
            ]}
          />

          <CompCard
            name="Ngolo's Shield"
            kind="Stat competition"
            blurb="Pick the defensive juggernauts. The more tackles, the better."
            position="Open · all positions"
            slots="3 starters + 2 bench"
            rows={[
              ["Tackle won", "+2"],
              ["Interception", "+2"],
              ["Clearance", "+0.5", "gap"],
              ["Goal-line clearance", "+3", "gap"],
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
            Two more competitions — Juninho&apos;s Gambit (set-pieces) and
            Sergio&apos;s Gamble (cards) — launch in Season 26/27.
          </p>
        </Section>

        {/* HOW IT WORKS ------------------------------------------------- */}
        <Section id="how-it-works" title="How it works">
          <Subhead>Submission cadence</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            One round per matchday: <strong>MD1, MD2, MD3</strong> (group
            stage), <strong>R32, R16, QF, SF, F</strong> (knockouts). Eight
            rounds total across the World Cup. Picks lock <strong>1 hour
            before</strong> the round&apos;s first match kicks off.
          </p>
          <Subhead>Pre-filled stat-comp picks</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            When you open your pack, we run a heuristic over your inventory
            and seed your first round&apos;s picks for the 5 stat
            competitions — best goalscorers in your pack go to
            Cristiano&apos;s, best assisters to Lionel&apos;s, etc. Customize
            anytime before the round-lock.
          </p>
          <Subhead>Captain (Vicente&apos;s only)</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            Pick one starter as captain. Their points are multiplied by 1.5×.
            Stat competitions are captain-free.
          </p>
        </Section>

        {/* CARDS & PACKS ----------------------------------------------- */}
        <Section id="cards-packs" title="Cards &amp; packs">
          <div className="grid grid-cols-2 gap-3 text-sm mb-2">
            <Stat label="Starting pack" value="11 cards" />
            <Stat label="Pulls per Season Zero" value="1 (free)" />
            <Stat label="Card cap" value="22 cards" />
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
        <Section id="payouts" title="Payouts">
          <Subhead>End-of-tournament payout</Subhead>
          <p className="text-sm text-text-secondary leading-relaxed">
            Prize pool payouts happen at the <strong>end of the tournament</strong>.
            Performance is weighted: <strong>40% group stage, 60% knockouts</strong>.
            Currency is <strong>test-USDC</strong> for Season Zero — real cash
            arrives in Season 26/27 with the same mechanic. Leaders in each
            Season Zero competition also win <strong>guaranteed packs and
            cards</strong> ahead of the 26/27 season.
          </p>

          <Subhead>How many places get paid (USDC)</Subhead>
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
                <th className="text-left px-3 py-2 text-text-primary text-xs font-semibold">Allocation</th>
                <th className="text-right px-3 py-2 text-text-primary text-xs font-semibold">% of trade</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Platform revenue", "1.0%"],
                ["Vicente's Patience pool", "1.5%"],
                ["Each stat-comp pool (× 7)", "0.5%"],
                ["Total fee on cash trades", "6.0%"],
              ].map(([a, b], i) => (
                <tr key={i} className="border-t border-border-subtle">
                  <td className="px-3 py-2 text-text-secondary">{a}</td>
                  <td className="px-3 py-2 text-text-secondary text-right mono tab">{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-sm text-text-secondary leading-relaxed mt-3">
            <strong>Barters are zero-fee.</strong> Card-for-card trades pay
            nothing into platform or pools — pure craft.
          </p>
        </Section>

        {/* BURN -------------------------------------------------------- */}
        <Section id="burn" title="Burn, combine &amp; replace">
          <p className="text-sm text-text-secondary leading-relaxed">
            <strong>Burn:</strong> Once the group stage ends, cards belonging
            to eliminated teams can be burned for a knockout-team mini-pack.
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

// ---- primitives -------------------------------------------------------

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

// ---- CompCard ---------------------------------------------------------

// Scoring row tuple. Third optional field is a data-source flag —
// when "gap", the row is rendered greyed-out + struck-through and a
// footnote links the user to the explanation. Used for stats we can't
// source from API-Football paid tier (Opta proprietary fields).
type ScoringRow = [string, string] | [string, string, "gap"]

function CompCard({
  name, kind, blurb, position, slots, captain, rows, children,
}: {
  name: string
  kind: string
  blurb: string
  position: string
  slots: string
  captain?: boolean
  rows: ScoringRow[]
  /** Optional content rendered below the universal scoring table — used
   *  by Vicente's Patience to add the position-tabbed scoring without
   *  bloating every other comp card. */
  children?: React.ReactNode
}) {
  const hasGaps = rows.some((r) => r[2] === "gap")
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
            {rows.map(([action, pts, flag], i) => {
              const isGap = flag === "gap"
              return (
                <tr key={i} className={i > 0 ? "border-t border-border-subtle/40" : ""}>
                  <td className={cn(
                    "py-1.5",
                    isGap ? "text-text-quaternary line-through decoration-text-quaternary/60" : "text-text-secondary",
                  )}>
                    <span className="inline-flex items-center gap-1.5">
                      {action}
                      {isGap && (
                        <span
                          title="Provider gap: not in API-Football paid tier. Will be 0 until a secondary data source is integrated."
                          className="mono uppercase text-[8px] tracking-[0.1em] px-1 py-[1px] rounded-sm border border-state-warning/30 text-state-warning/80 no-underline"
                        >
                          NO DATA
                        </span>
                      )}
                    </span>
                  </td>
                  <td className={cn(
                    "py-1.5 text-right mono tab",
                    isGap ? "text-text-quaternary line-through" : "text-text-primary",
                  )}>{pts}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {hasGaps && (
          <p className="mt-3 text-[11px] text-muted leading-snug">
            Struck rows score zero until a secondary stats provider is wired —
            API-Football paid tier doesn&apos;t expose these Opta-proprietary
            fields. Doesn&apos;t affect the rest of the scoring.
          </p>
        )}
      </div>
      {children && (
        <div className="border-t border-border-subtle">{children}</div>
      )}
    </div>
  )
}
