# TeamFooty · S26/27 Rebuild — decisions log

Living record of what changes for the 2026/27 club-season rebuild.

The WC2026 build was abandoned ~3 weeks before kickoff (last feature
commit: May 16, 2026). The tournament has since been and gone. This
doc captures what we're keeping, what we're cutting, and what's still
open — so the WC-era docs (`WC_BUILD_PLAN.md`, `ROADMAP.md`,
`REWARDS_POOL.md`) can be read as history rather than plan.

**Status:** most of this is now built. See *Build state* below for what
landed, what is wired but not fed, and what is still open. Calls made
during the build without sign-off are in `docs/DECISION_LOG.md`.

---

## 0. Build state

Verified after each change: `tsc --noEmit` clean, `eslint` 0 errors,
305 TS tests and 93 contract tests passing.

### Landed

| Area | State |
|---|---|
| **Chain** | Robinhood Chain mainnet/testnet, `ACTIVE_CHAIN` selector, explorer helpers, Privy wired with the chain + sponsorship notes |
| **Currency** | USDG throughout; `mintMockUsdc` deleted, faucet retired (410) |
| **Fee** | 10% split 90/10, live in constants and enforced on-chain |
| **$TF** | Removed. Points ledger replaces it (migration 071) |
| **Competitions** | Pep's, Carlo's + 4 stat comps; Sergio's/Luka's/Juninho's parked (migration 072) |
| **Rounds** | A round is an equalized **gameweek** — a week all five leagues play. `src/lib/gameweeks.ts`, 21 tests, migration 075 |
| **Scoring** | Shared lineup scorer, per-comp stage weights; round ids read from `competition_rounds` rather than computed |
| **Ratings** | EA Sports FC overall, quota-assigned into four equal classes. Verified against the real 16k-row export |
| **Ingest** | Five API-Football requests for the whole club list; squads come from the EA file. Fits the free tier |
| **Packs** | Per-SKU generation, runtime candidate pool, refuse-don't-widen filters |
| **Pack sales** | Quote → user-signed USDG transfer → server-verified claim. Migration 076 |
| **Marketplace** | Chain-first: buyer signs `TeamFootyMarket.buy`, server verifies the `Sold` event. Legacy DB-first buy retired (410). Migration 077 |
| **Cards** | Ratings and stat grid off the face; class tier everywhere |
| **Contracts** | `adminTransfer` deleted; `TeamFootyMarket` escrow-free listings. 93 tests across all three live contracts — the first they have ever had. `TeamFootyPrizePool` and `MockUSDC` deleted |
| **Off-chain trades** | Closed. `execute_card_purchase`, `fill_open_offer` and `execute_barter_swap` return RETIRED; standing offers and barters closed out. Migration 079 |
| **Forge** | Explicitly `FORGE_ENABLED = false`. It was off only because the WC `tournament_state` row died — one deploy from burning cards out of users' wallets |
| **Client wallet** | `use-chain-wallet` — the app can send transactions from the user's wallet, which it never could before |
| **Fixtures** | Rebuilt on the gameweek calendar. `/api/fixtures` replaces `/api/tournament` |
| **Onboarding** | Leads with funding; live balance completes the step when USDG lands |
| **Practice engine** | Deleted, along with the bots and the WC preview harness. Migration 078 |
| **Front end** | Swept against the rebuild: club identity, USDG prices, gameweek labels, honest regional copy |
| **Roster wiring** | `players-s2627.json` IS `ALL_PLAYERS`. Every player carries clubId, flag, stats and role |
| **Live scoring** | Club fixtures → gameweeks. Players matched by club, not nationality |

### Written but not run

Everything above is type-checked, linted and tested. These are the
steps that need credentials or a chain, and none of them has been
taken.

- **Migrations 075–078 are applied. 079 is not.** Apply 079 in
  order; it closes the off-chain trade paths and cancels standing
  offers and barters. (078 was destructive: it deleted bot accounts
  and dropped the practice tables.)
- **The EA FC 27 file has never been parsed.** ea.com and sofifa are
  unreachable from the build sandbox, so the CSV parser is verified
  against the FC 26 export — same columns, same shape. Run
  `npm run fetch:eafc -- --verify data-raw/EAFC27-Men.csv` first; it
  reports league coverage and catches EA's annual sponsor rename before
  the ingest silently loses a league.
- **No roster ingest has run**, so `participating_clubs` is still empty
  and nothing is eligible for anything.
- **No round seed has run.** `npm run seed:rounds` needs
  `API_FOOTBALL_KEY`; six requests.
- **No contract is deployed.** Nothing on-chain has been executed —
  not a mint, not a payment, not a trade.

### Not started

- **UCL scoring — parked until the draw.** `season_gameweek_fixtures`
  is domestic-only by construction (it is keyed to the gameweek
  calendar, and the UCL deliberately isn't equalized). Carlo's
  Stoicism has rounds; nothing maps a continental fixture to one, so
  UCL fixtures score nowhere.

  Deliberately not built yet: the 2026/27 UCL draw hasn't been made,
  so the fixture list doesn't exist. Building a mapping against a
  guessed shape means rebuilding it when the real one lands. Pick this
  up when the draw is published — it is roughly a parallel
  `season_continental_fixtures` table plus a branch in the scoring
  pipeline.
- Private league UI. The API exists (`/api/leagues`) with no surface.
- ~~Solidity test suite~~ — **done.** 93 tests, `npm run test:contracts`.
  Covers the fee split at awkward prices, permanent supply caps,
  merkle proof binding, and both pool timelocks on both sides.
- Card face design pass. Removing the rating left the headline slot
  empty on most cards; it wants a designer, not a default.
- **RoundPeek on /team is built and unreachable.** Its data provider
  came from `/dev/preview`; no round-detail endpoint replaced it.
- **The lock banner reads Pep's rounds only.** A user whose next lock
  is a UCL round sees the domestic countdown. Waits on the draw.
- Nothing gates the app on `LAUNCH_AT`.

---

## 1. Locked decisions

### Product identity

- Name stays **TeamFooty**. The GitHub repo is `LethalStars`; that's a
  repo-name artifact, not a rebrand. No rename sweep.
- Target is the **2026/27 club season**, not a tournament.

### Chain + economy

- **Chain: Robinhood Chain** (Arbitrum Orbit L2, EVM-compatible, ETH
  for gas). Mainnet chain ID `4663`, RPC
  `https://rpc.mainnet.chain.robinhood.com`, Blockscout explorer.
  Testnet is `46630` with a faucet. Replaces Base Sepolia.
- **Settlement currency is USDG**, Robinhood Chain's native
  stablecoin (Paxos-issued, natively issued on the chain, and the
  lending asset behind Robinhood Earn). Pack prices, card listings,
  the marketplace fee and the rewards pool are all USDG-denominated,
  so card values don't move with ETH.
- **Gas is ETH under the hood, but sponsored** — users never hold
  it. See Wallets + gas below.
- No DB-brokered play money — real balances, real settlement.

**Why USDG over native ETH, beyond price stability:** it keeps
`TeamFootyRewardsPool` usable as written. The contract takes an
`IERC20` as an immutable constructor arg and uses
`token.safeTransfer` / `token.balanceOf(this)` throughout. USDG drops
in. Native ETH would force a full rewrite — ETH isn't an ERC-20, so
every transfer becomes `call{value:}` and the settle-time snapshot
changes shape. `docs/REWARDS_POOL.md` already specifies the pool needs
a fixed-supply, non-rebasing, no-fee-on-transfer ERC-20; USDG
qualifies, ETH isn't in the category at all.
- **$TF is removed.** The closed-loop in-game currency introduced in
  migrations 069/070 comes out. Forge tickets (which were $TF-priced)
  and $TF-denominated streak/achievement rewards come out with it or
  get repointed — see open questions.
- **The points system stays.** Competition scoring is entirely
  independent of $TF — `competition_scores`, the scorers, leaderboards
  and the payout curve import none of it. Points are unaffected by the
  $TF removal.

### Wallets + gas

- **Gas is sponsored** via Privy plus an ERC-4337 paymaster. Users
  transact holding USDG alone.
- **Privy stays** for auth and embedded wallets — it's the right
  onboarding surface.
- Users must be able to **connect an external wallet** *or* fund
  their in-app Privy wallet.
- **Users hold USDG only. Gas is sponsored.**

**Gas sponsoring is on.** Robinhood Chain has first-class ERC-4337
support, powered by Alchemy with ZeroDev as an alternative, and Privy
ships native gas sponsorship configured from its dashboard — register
a paymaster URL and it sponsors automatically. Both Alchemy and
ZeroDev are supported Privy smart-wallet providers, so this is
configuration plus a funded paymaster, not infrastructure to own.

**Use EIP-7702, which Robinhood Chain also supports.** It lets an
existing EOA delegate to smart-contract code, so users get
sponsorship, batching and session keys **without migrating to a new
address**. That matters specifically here because cards are held
per-address: classic 4337 would give every user a smart-account
address distinct from their EOA, producing exactly the "which address
holds my cards?" confusion that external wallets would make worse.
7702 avoids it.

Consequences:

- **No two-asset requirement.** Users need USDG and nothing else,
  which removes the sharpest edge in an all-paid funnel (a new user
  arriving with only USDG being unable to buy their first pack).
- **No ETH drip needed.** An earlier draft of this doc proposed
  repurposing migration 023's faucet as a small gas drip; sponsorship
  supersedes it. The faucet stays dead code.
- **EIP-2612 `permit` is no longer needed** as a gasless fallback, so
  whether USDG implements it stops being a blocker.

Two operational caveats:

- **Scope the gas policy to actions that cost the user money** —
  buying packs, trading. Sponsored gas on a free action is farmable.
  Alchemy gas policies support per-user caps and rate limits; the
  point is configuring them deliberately rather than sponsoring
  everything.
- **The paymaster needs funding and monitoring.** Gas moves from the
  user to us. Trivial in amount on an L2, but an empty paymaster
  silently breaks checkout. `OPERATIONS_RUNBOOK.md` already has an
  "admin wallet runs out of gas" playbook that generalises to this.

### Competition structure

Two lineup comps plus league-scoped stat comps.

| Comp | Type | Format | Scope |
|---|---|---|---|
| **Pep's Madness** | lineup | Same format as the retired Vicente's Patience — formation, 8 starters + 3 bench, captain ×1.5 | Top 5 leagues, unified |
| **Carlo's Stoicism** | lineup | Same lineup format as Pep's | UCL |
| **Cristiano's Verdict** | stat | pick 3 | League only |
| **Lionel's Needle** | stat | pick 3 | League only |
| **Ngolo's Shield** | stat | pick 3 | League only |
| **Thibaut's Wall** | stat | pick 2, GK-locked | League only |

- **Vicente's Patience is retired.** Its format survives as Pep's
  Madness; the scoring core (`calculateMatchPoints`) is comp-agnostic
  and gets rehomed rather than rewritten.
- **The league is the top 5 European leagues, unified into one
  competition** — EPL, La Liga, Bundesliga, Serie A, Ligue 1 as a
  single table, not five parallel comps. `competitions` is a single
  `domestic` row whose `participating_clubs` holds all ~98 clubs.
- **Stat comps are league-scoped only.** UCL fixtures do not feed
  them. There is no UCL instance of any stat comp.
- Names follow the established first-name convention (Vicente,
  Cristiano, Lionel, Ngolo, Thibaut — so **Carlo's**, not
  Ancelotti's).
- Pep's Madness and Carlo's Stoicism were first sketched in
  `WC_BUILD_PLAN.md` under "Punted to post-WC" as
  *"Pep's Madness × 5 leagues, Carlo's Stoicism for UCL"*. The ×5
  per-league instancing from that line is **superseded** — there is
  one unified league comp.

### Carlo's Stoicism entry requirement

To enter Carlo's Stoicism you must be able to **field a full XI of
players whose clubs are in the UCL**. That is the gate — no separate
ticket or entry fee.

This makes the UCL Booster the practical on-ramp to the comp without
making it a formal paywall: you *can* assemble a UCL XI from the open
market, it's just slower and probably dearer than buying the booster.

Cards need a **UCL marker** in the UI so users can see at a glance
what's eligible. Important: **derive it, don't stamp it** — see the
blast-radius note.

### Card design — no numbers on the face

Ratings stop appearing on cards. They stay in the backend purely to
assign a class.

- **No headline rating** (95, 75, ...) on the card face.
- **No 6-stat grid** (pace / shooting / passing / dribbling /
  defending / physical) — removed entirely.
- **Class is communicated by colour plus the class name written on
  the card.** The colour scheme already exists as tokens in
  `globals.css`, light and dark variants both:

  | Class | Token | Colour |
  |---|---|---|
  | World Class | `--rank-worldclass` | gold `#f5b642` |
  | Elite | `--rank-elite` | purple `#c084fc` |
  | First Team | `--rank-firstteam` | blue `#60a5fa` |
  | Squad Player | `--rank-squad` | grey `#94a3b8` |

  Colour carries the glance-level read; the printed class name is the
  unambiguous fallback, which also covers colour-blind users and
  thumbnail sizes without needing a third channel.

**This is mechanically free.** `player.rating` feeds exactly one
function — `calculateSquadStrength()` — and has zero effect on points
scored. Real scoring is `calculateMatchPoints(stats)`, driven purely
by match events. Removing ratings from the face changes nothing about
how the game plays.

**Squad Strength becomes class-based.** Instead of summing ratings,
each class carries a fixed point value:

| Class | Points |
|---|---|
| World Class | 100 |
| Elite | 60 |
| First Team | 30 |
| Squad Player | 10 |

The existing formula shape is unchanged — starters at full weight,
captain +50%, bench at 30%, scaled and clamped to 0–1000. An all-World
Class squad totals 940 raw, so the scale factor becomes ~1.064 (from
1.075) to keep a perfect squad landing on 1000. One-function change in
`calculateSquadStrength`; values are cosmetic and easy to retune.

### Player art

Pixel likenesses, one per player — hand-drawn, or script-generated
from a photo (hand-drawn preferred if the time exists).

This is the practical constraint on release pace: **art for a wave has
to exist before that wave can release**, so the art pipeline gates the
drip rather than running alongside it. Sizing above shows a
100-player launch pool still supports ~670 users, so scaling launch
down to 100 is a viable response to art being the bottleneck without
endangering the first growth milestone.

### Private leagues

- Create a league with friends, play for nothing or **stake
  something**, settle at the end.
- **Leagues use the main card collection.** Members field the cards
  they already own — no separate per-league card supply.

This overrides migration 032's design, which made `league_cards` an
isolated off-chain supply with deliberately no shared code path with
`player_cards`. That isolation bought simplicity for a separate
economy; using the main collection removes a whole parallel economy
(its own supply, minting, pricing and marketplace) at the cost of
having to scope eligibility per-league instead.

Practical consequence: `league_cards` and its trade path become dead
schema. `leagues`, `league_members`, `league_invites` and
`payout_rules` all stay useful. Stakes settle through the same escrow
primitive as the marketplace — build once, use twice.

### Audience + pricing posture

**Target market is crypto users and degens, not normies.** People
already holding a wallet and ETH, looking for a new game to make
money on. This is a positioning decision with teeth:

- **Nothing is free.** Every pack is paid. Cheap, but paid.
- **The funnel is buy a pack -> build squad -> play -> trade
  player NFTs on the market.** No free-claim step at any point.
- **The crypto layer stops being invisible.** The WC build's stated
  thesis (README: *"the crypto layer is invisible by design"*) is
  inverted. For this audience, on-chain provenance is a selling
  point — tx hashes, contract links, mint numbers and wallet
  addresses become things to surface, not hide.
- Scarcity mechanics (supply caps, weekly drops, race-to-buy) are
  features for this audience rather than friction.

**Growth model is stepped: 100 users -> 1,000 -> 10,000.** The bar for
the thing working is 1,000-10,000 actives trading cards and generating
fee revenue; at that level the reward pools fill and the rest follows.
Pool sizing below is built against those steps.

**Points double as airdrop anticipation.** The points system is the
carrot — it draws players in on the expectation of a future airdrop,
independent of its role in ranking competitions. Worth keeping in mind
whenever points surfacing is designed: points are a retention
instrument, not just a scoreboard.

### Packs (`/shop`)

Three SKUs replace the WC lineup. All paid.

| Pack | Price | Contents | Pool | Cadence |
|---|---|---|---|---|
| **Starter Pack** | 5 USDG | 11 cards, all positions | Released pool | Once per user |
| **UCL Pack** | 5 USDG | 11 cards, all positions | UCL-club players only | Once per user |
| **Transfer Booster** | 3 USDG | 4 cards, all positions | Released pool + new entrants | 1 per user per week, Thursdays, capped |

Prices are pre-launch placeholders and expected to move. USDG is
dollar-pegged, so these are stable in dollar terms by construction —
originally quoted as 0.0025 / 0.0025 / 0.0015 ETH.

- **Pull rates are the same across all three SKUs** — the existing
  World Class 2% / Elite 8% / First Team 25% / Squad 65%. The UCL
  Pack's premium comes entirely from its *pool*, not its odds: UCL
  squads skew high-rated, so identical odds over a stronger pool
  yields a stronger pack.
- **Starter Pack** keeps the existing composition rules: guarantee one
  of each position, fill the rest by rank-weighted roll, rebalance
  toward a valid formation.
- **UCL Pack** (renamed from "UCL Booster" — it is not a booster, it
  behaves like the Starter Pack) is a one-time buy. After that, UCL
  players come from the open market or from Transfer Boosters. No
  separate UCL booster SKU — **one Transfer Booster type only**.
- **Transfer Booster** at 4 cards / all positions maps *exactly* onto
  the four positional guarantees `generatePack()` already enforces —
  composition is deterministic (1 GK, 1 DEF, 1 MID, 1 FWD) and only
  rank rolls. This is why 4 was the right number and 3 was not.
- **Transfer Booster supply** is capped weekly at roughly 10% of
  active users, rounded to the nearest 10 or 100. Exactness isn't the
  point — scarcity is.
- **The new/existing split is per wave, not per pack.** If a Thursday
  drop is 30 packs, that's 120 cards, roughly half newly-released
  players and half already-circulating ones — but any individual pack
  may be all-new, all-existing, or mixed. Do not enforce 2+2 inside a
  pack; enforce the ratio across the wave. This also removes any
  conflict with the positional guarantee, which stays per-pack.
- **The ratio can drift over time.** As more of the pool releases,
  waves can shift away from 50/50 toward mostly-existing. It is a
  tunable, not a constant.
- **Exhausted cards never return.** Once a player's max supply is
  fully minted they drop out of all pack pools permanently. Secondary
  market only.

### Player pool is a drip, not a dump

**Not every player is available at launch.** The opening pool is
limited — roughly 200 players spanning all rank classes. The rest are
introduced over time **via Transfer Boosters**, which is what makes
the name literal: boosters are how new players enter circulation, the
way a transfer window is how new players enter a league.

This is a supply mechanic, not just content scheduling, and it has
teeth — see the blast-radius entry on pack generation.

### Card supply model

**Per-card max supply by class** — a concrete, permanent ceiling on
how many copies of each individual player card can ever exist:

| Class | Max copies per player | Pull rate |
|---|---|---|
| World Class | 20 | 2% |
| Elite | 80 | 8% |
| First Team | 250 | 25% |
| Squad Player | 650 | 65% |

**Equal player counts per class.** Whatever N is, all four classes
have N players.

That combination has a useful property: the caps are exactly
proportional to the pull rates (each is `rate x 1000`), so cap and
rate cancel and the whole model reduces to one rule:

> A class runs dry after **1,000 x N** cards dealt.

Equal counts therefore mean **every class exhausts simultaneously** —
no tier dies while another sits untouched. This is the entire reason
equal counts matter; with a realistic football pyramid (few world
class, many squad) World Class would exhaust ~40x earlier than Squad.

### Pool size is the growth dial

Per-user card intake over a ~38-week season is about **37 cards**:
11 (Starter) + 11 (UCL Booster) + ~15 from Transfer Boosters (4 cards
x 38 weeks x the ~10% weekly win rate).

| Users | Cards needed | Players per class | Total players |
|---|---|---|---|
| 100 | 3,700 | 4 | ~15 |
| 500 | 18,600 | 19 | ~75 |
| 1,000 | 37,200 | 37 | ~150 |
| 5,000 | 186,000 | 186 | ~750 |
| 10,000 | 372,000 | 372 | ~1,490 |

Read the other way:

| Players per class | Total players | Total cards | Users supported |
|---|---|---|---|
| 25 | 100 | 25,000 | ~670 |
| 50 | **200** | 50,000 | **~1,340** |
| 100 | 400 | 100,000 | ~2,690 |
| 200 | 800 | 200,000 | ~5,380 |
| 370 | 1,480 | 370,000 | ~9,950 |

Two things fall out of this:

1. **The ~200-player launch pool is correctly sized for the
   1,000-user milestone.** A 100-player fallback (if art is the
   constraint) still supports ~670 users — comfortably past the
   first 100-user goal.
2. **The drip is the scaling mechanism, paced by growth.** Reaching
   10,000 users means growing to roughly the whole top-5 population.
   **Release waves are paced against user growth, not a calendar** —
   drip when supply headroom gets thin, not on a fixed schedule.
   Thursday is the *delivery* cadence; wave *size* is driven by
   headroom. (Decided.)

**Where equal counts eventually strains.** 50 genuinely "world class"
players in the top 5 leagues is defensible. 370 is not — you would be
diluting the label to keep the ratio. When that breaks, the honest
move is to let World Class become the genuinely scarce tier rather
than inflate it, and treat early-user access to WC cards as a real
historical advantage rather than an engineered one.

### Marketplace fee — 10%, split 90/10

**10% fee on every secondary trade. 90% to the rewards pool, 10% to
the operator** — so 9% of trade value funds rewards and 1% is
operator revenue.

The **seller bears it**: buyer pays the list price, seller receives
90%, and the fee is routed on out of the buyer's payment. Same
incidence as the current code, just at a higher rate.

This replaces the old 5%-entirely-to-pool split, which existed to
keep the operator clear of pool-betting exposure under the $TF
framing rather than for any product reason.

At 1,000 users on the volume assumptions in `model-economy.ts`:
**~$13,400 to the pool, ~$1,500 to the operator** per season. At
10,000 users: ~$134,000 and ~$14,900.

**Worth watching:** a 10% fee only beats a 5% one if trading volume
holds above half what it would have been — doubling the round-trip
cost is a real damper on flipping, and the category norm (Sorare,
MFL, Top Shot) is 5%. The model prints a sensitivity table so this
can be checked against real volume once there is some. If volume
comes in thin, the fee is the first dial to reach for.

**Contract implication.** The split has to live in the escrow
contract, and it should be **owner-settable but hard-capped** — a
`require(feeBps <= MAX_FEE_BPS)` with the maximum immutable at
deploy. That leaves room to tune the rate down while making it
impossible to raise it beyond a number users can verify up front.
For an audience that reads contracts, an uncapped mutable fee reads
as rug risk.

### Pool bootstrapping from pack sales

Season 1 has no meaningful secondary market — the pool starts near
empty, and a reward pool worth $1,300 at 100 users isn't a draw.
Diverting a slice of pack revenue into the pool at launch is on the
table (not yet decided).

| Users | Fees only | +10% of packs | +25% of packs |
|---|---|---|---|
| 100 | ~$1,300 | ~$1,600 | ~$1,900 |
| 1,000 | ~$13,400 | ~$15,500 | ~$18,700 |
| 10,000 | ~$134,000 | ~$155,000 | ~$187,000 |

The relative lift shrinks as secondary volume grows, which is the
right shape: it matters most exactly when the pool is weakest.

### Revenue shape

At the placeholder prices, per user per season: **~37 cards for
~0.0107 ETH (~$21)** — 11 starter + 11 UCL + ~15 booster cards.

| Users | Primary pack revenue | of which recurring (boosters) |
|---|---|---|
| 100 | ~$2,100 | ~$1,100 |
| 1,000 | ~$21,400 | ~$11,400 |
| 10,000 | ~$214,000 | ~$114,000 |

**Starter and UCL Packs are once-per-user**, so past the first season
a cohort's only repeat spend is Transfer Boosters. Revenue growth is
therefore driven by *new users*, not by existing ones — worth knowing
when the growth steps are being planned.

Run `npx tsx scripts/model-economy.ts` to regenerate any of this
against changed prices, caps or growth steps (`--eth-usd` overrides
the ETH price assumption).

### Forge — deferred past launch

The whole Forge feature (burn / combine / replace, and the tickets
that feed it) is **not in the launch scope**. It gets picked up after.

This also defers the supply conflict noted in the blast-radius
section — combine mints DB-only today and may have no headroom to
mint a World Class output once those copies exist. That rule needs
settling before Forge is un-greyed, not before launch.

### Forge tickets — greyed out, not shipping day one

Tickets stay visible in `/shop` as a coming-attraction row, but are
presentational only: dimmed art under a Lock badge, **no price, no
Buy button**.

Price is deliberately absent rather than TBD. Tickets were priced in
$TF, which is being removed; showing a stale figure would promise a
currency that no longer exists.

Shipped — see `src/components/shop/ticket-section.tsx`. The
server-side purchase path (`src/lib/tickets.ts`, `/api/tf/tickets`)
is now unreachable from the UI and goes with the $TF sweep.

---

## 2. The gameweek calendar

The single most consequential structural decision of the rebuild, and
the one most likely to be misread as a bug.

### The problem

Pep's Madness and the four stat comps score the top five leagues as ONE
competition. The five leagues do not share a calendar:

- The Bundesliga and Ligue 1 play **34** matchdays; the other three play
  **38**. The extra four are midweek rounds the German and French
  leagues simply don't have.
- Every league loses weekends to its own domestic cup, and they lose
  different ones. An FA Cup weekend takes out England while Spain and
  Italy play on.
- Winter breaks differ in length and start date. Germany takes about
  four weeks in January; England takes none.
- Broadcasters move individual fixtures by days.

So "matchday 12" is five different weekends. A round built from matchday
numbers is a scoring window whose fixtures are scattered across a month,
with picks frozen an hour before the earliest of them.

### The rule

**A gameweek is a week in which all five leagues play a league
matchday.** Weeks where they don't align are skipped entirely — the
competition sits out that week rather than scoring a lopsided one.

Over a season that turns ~38 matchdays into roughly **20–25
gameweeks**. That is the intended trade: fewer rounds, every one of
them fair.

The UCL does not go through this. Carlo's Stoicism is one competition on
one calendar, and UEFA rarely moves a fixture — its rounds come straight
from the published list.

### Consequences worth knowing

- **A gameweek is not a matchday.** GW7 might be La Liga's MD9 and the
  Bundesliga's MD8. The fixtures page says so on every row.
- **Gameweek numbers are contiguous; the dates between them are not.**
  A two-week gap in the calendar is a skipped week, not missing data —
  which is why the gameweek strip carries dates rather than bare
  numbers.
- **A postponed fixture still scores into its original gameweek**, even
  when it is replayed months later. It does not move the lock: the lock
  comes from the earliest kickoff inside a four-day core window.
- **Gameweek membership cannot be recomputed from a fixture.** It
  depends on what the other four leagues were doing that week, so the
  map is stored (`season_gameweek_fixtures`, migration 075) with
  `fixture_id` as the primary key — which is what stops a fixture
  scoring twice.

### The rejected alternative

Five per-league competitions, each on its own calendar. More faithful,
and five prize pools, five leaderboards, five eligibility sets. The
user's call: "a level of complexity not needed for an app not yet live
with users."

Relaxing "all five" to four is one argument (`minLeagues`), if the real
calendar turns out to yield too few gameweeks.

**Implementation:** `src/lib/gameweeks.ts` (pure, 21 tests),
`scripts/seed-competition-rounds.ts`, migration 075.

---

## 3. Parked — revisit later

Recorded deliberately so these aren't lost or accidentally rebuilt.

### Sergio's Gamble (stat comp — cards/bookings)

Trimmed from the launch lineup. Scored 2pt yellow / 5pt red.

Has had a bumpy history: punted in the original WC plan, then
*promoted* to the 5th active stat comp in the scoring-spec overhaul
(migration 065) when Luka's was retired. So it is fully built —
`src/lib/scoring/sergios.ts` with coverage in `scorers.spec.ts`, a
`competitions-meta.ts` entry, DB rounds and fee routing.

**Keep the file and the spec.** Deactivating is a config flip
(`isActive: false` + drop it from the scorer registry), not a
deletion. Cheapest possible revival.

### Luka's Lenses (stat comp — chance creation)

Retired during the scoring-spec overhaul (migration 065) for a
concrete reason worth remembering: it **depended on Opta-only
big-chances data** that the API tier doesn't expose. It was a data
availability blocker, not a scope cut — so reviving it means securing
that data first, or redefining the comp around stats we can actually
get.

Never had a scorer file. Exists only as a `competitions-meta.ts`
placeholder (`wc2026-lukas`, `isActive: false`) plus a `--c-lukas`
colour token.

Note the overlap: chance-creation scoring collides with Lionel's
Needle (assists + key passes). If it returns, the two comps' stat
lines need separating.

### Juninho's Gambit (stat comp)

Never built. `competitions-meta.ts` placeholder (`wc2026-juninhos`,
`isActive: false`) plus a `--c-juninhos` colour token. No scorer file,
no defined stat line — the concept never got past the name.

---

## 4. Known blast radius

Verified against the code, not assumed.

### The chain is currently a shadow, not the source of truth

This is the single biggest piece of the rebuild.

- There is **no client-side signing anywhere** — zero
  `sendTransaction` / `writeContract` / `useWallets` in
  `src/components`. Every on-chain call goes through the admin wallet
  server-side (`runOnAdminWallet`, ~20 call sites in `chain-*.ts`).
- **Money is a Postgres column**: `users.balance NUMERIC(12,2)`,
  seeded by a $100 faucet. `execute_card_purchase` (migration 014)
  locks rows and moves numbers; the MockUSDC transfer is a mirror
  written *after* the DB commits.
- **Cards are DB rows**: `player_cards` is truth, the ERC-1155 is a
  mirror the admin moves via `adminTransfer` — an `onlyOwner`
  function that moves tokens out of any address without approval.

Consequences for real ETH + user-held keys:

1. `adminTransfer` / `adminBatchTransfer` are seizure functions. Not
   viable once users bring their own wallets — drop them, use
   standard ERC-1155 approvals. **`TeamFootyCards.sol` needs a
   rewrite.**
2. Payment and card legs must be atomic. Needs a marketplace/escrow
   contract doing card↔ETH swap with the fee split on-chain. The same
   escrow primitive covers private-league stakes — build once, use
   twice.
3. Proposed split of authority: **chain owns ownership + payment**,
   **Postgres owns everything else** (scores, squads, leaderboards,
   social). Don't keep the DB as the money ledger with ETH bolted on.

### The round model is WC-shaped

- `competition_rounds.round_number` is documented "1..8 monotonic
  across the tournament"; `stage` is
  `CHECK (stage IN ('group','knockout'))`. A ~38-matchday domestic
  league has no group/knockout split — the CHECK rejects it outright.
- `SCORING_WEIGHT_GROUP = 0.40` / `SCORING_WEIGHT_KNOCKOUT = 0.60`
  (`src/lib/utils.ts`) are global constants that are meaningless over
  a league season. Stage weighting needs to become per-comp config.
- UCL 26/27 is the Swiss league phase (8 matchdays) → knockout
  playoff → R16 → final. It *does* split, but not into "group".

### Settlement cadence

WC was a single end-of-tournament settle over 8 rounds. A 38-matchday
season is either one end-of-season settle or recurring cycles.
Recurring cycles hit the `H1` limitation in `REWARDS_POOL.md` —
`settleCycle` snapshots `balanceOf(this)`, so cycle N re-distributes
cycle N-1's unclaimed funds. Must be a requirement of the contract
rewrite, not a later patch.

### Pack generation needs per-SKU config, and a released-pool concept

`generatePack()` (`src/lib/pack-generator.ts`) hardcodes
`while (selectedPlayers.length < 11)`, guarantees one of each of the
four positions, then rebalances toward 1-3-3-1. It generates exactly
one kind of pack from exactly one pool.

Three things break that:

1. **Per-SKU config.** Size, pool, guarantees and constraints differ
   per pack. Needs a config object per SKU, not a size argument. The
   4-card Transfer Booster is the easy case — it lands exactly on the
   four existing positional guarantees.
2. **The pool is time-varying.** `RANK_POOLS` is built **once at
   module load** from `ALL_PLAYERS`. With a ~200-player launch pool
   that grows as Transfer Boosters introduce entrants, the released
   set becomes runtime state — a DB-backed "released" flag or release
   wave, not a module constant. This is the biggest single change to
   the generator.
3. **The UCL Booster draws from a filtered pool** (players at UCL
   clubs) rather than the full released set, so pool selection has to
   be a parameter too.

Also: the `max 2 per nationality` constraint is WC logic. For club
season the analogue is presumably max-per-club — or it may not apply
at all.

**Supply math needs modelling before launch.** At a 2% World Class
pull rate over a ~200-player pool, the World Class tier is a very
small number of distinct players. Combined with per-player max supply
(`registerPlayers(tokenIds, supplies)` on-chain), that determines
whether top cards are pleasantly scarce or unobtainable. Worth
simulating rather than guessing — `pack-generator.spec.ts` already
exists as a place to put it.

**On-chain registration becomes staged.** `registerPlayers` sets max
supply per tokenId. A drip means registering in waves as players are
released, not one bulk call at deploy.

### Derive the UCL marker, never stamp it

Carlo's Stoicism eligibility is "the player's club is in the UCL".
That is **not a stable property of a card** — clubs get eliminated,
players transfer mid-season, and the UCL participant list changes
every year.

If a `UCL` tag is written onto the card at mint time it goes stale
and starts lying to users about what they can field.

Derive it at render time instead. `isCardEligibleIn` already computes
exactly this (`player.clubId in competition.participatingClubs` for
`continental`), so the marker is a display concern reading current
state — same helper, no new column.

### All-paid inverts the onboarding funnel

The current funnel assumes free entry: sign up -> free pack -> build
squad -> play, backed by a $100 play-money faucet
(`FAUCET_AMOUNT` in `utils.ts`, one-time faucet in migration 023) and
an onboarding coach-mark sequence built around it.

With no free pack, a user must fund a wallet with ETH **before they
have anything at all**. For the target audience that's acceptable —
they arrive with wallets and ETH — but:

- The faucet and its migration become dead code.
- `src/components/onboarding/` needs rebuilding around a
  fund-then-buy first run, not claim-then-play.
- First-run drop-off moves from "did they claim?" to "did they fund?",
  which is a much harder step. Worth instrumenting from day one.

### Weekly capped supply is a concurrency problem with money attached

The Transfer Booster's ~10%-of-active-users weekly cap means a fixed
number of packs available at a known moment. If the cap is 340 and
2,000 users hit buy in the same second, naive check-then-write
oversells — and with real ETH, overselling means refunds rather than
adjusting a number.

Needs atomic supply decrement: a Postgres RPC with `SELECT ... FOR
UPDATE` on a per-week supply row (same pattern `execute_card_purchase`
already uses for card rows), or supply enforced on-chain in the pack
contract. Decide which layer owns it before building the buy flow.

Two definitions this depends on:

- **What counts as an "active user"** for the 10% calculation —
  logged in within N days, holds cards, or entered a comp this week?
- **When the snapshot is taken** — presumably at drop time each
  Thursday, fixing that week's supply.

### Player data needs a full reseed

Current seed is WC national squads (169 curated in `players.ts`,
~1000 provisional in `wc26-provisional.json`). Club season needs club
rosters. The ingest scripts exist (`seed-from-api-football.ts` and the
enrich chain) and `Player.clubId` is already on the type but unset —
this is repointing, not rebuilding.

`clubId` being populated is also what makes competition eligibility
work: `isCardEligibleIn` already resolves `domestic` and `continental`
identically as `player.clubId ∈ participatingClubs`, so Pep's and
Carlo's both work off the existing helper unchanged.

### What already works, unchanged

- **Two lineup comps = two squads.** `squads` was re-keyed
  `(user_id, competition_id)` in migration 027. Pep's and Carlo's each
  get their own row, formation and captain. No schema change.
- **Dual eligibility falls out for free.** Cards are multi-use across
  comps by design, so a player whose club is in both the league and
  the UCL sits in your Pep's XI and your Carlo's XI simultaneously.
- **`competitions.type`** is already
  `CHECK (type IN ('domestic','continental','world_cup','private'))`
  with `parent_competition_id` — the new structure maps onto the
  existing schema without a restructure.

---

## 5. Open questions

### Transfer Booster draw semantics

Transfer Boosters are how new players enter circulation. Open
question is what they actually roll against:

- **Only newly-released players** — the booster is "get the new
  signings", tightly thematic, but a late joiner can never pull an
  early-release star from a pack.
- **The full released pool, with new entrants weighted up** — the
  booster is "mostly new signings, with a chance at anyone",
  friendlier to late joiners.

Second option looks better for retention, but it's a product call.

### Release cadence for the drip

How many players enter per wave, and on what schedule? Tied to the
Thursday booster drop, or independent? Does a real-world transfer
window map onto a bigger wave?

### Everything else

- **Burn / Forge vs fixed supply.** Unresolved and blocking Forge's
  return. Combine mints its output DB-only today; under hard caps
  there may be no headroom to mint a World Class result once those
  copies exist. Needs a rule — reserved supply, burned-headroom only,
  or restricted output classes.
- **"Active user" definition + snapshot timing** for the weekly
  Transfer Booster cap.
- **Streaks + achievements** — cut, or repointed to points now that
  $TF is gone? (Forge tickets are settled: greyed out, shipping
  later.)
- **Season timing.** European leagues kicked off mid-August 2026. If
  the goal is being live inside this season, that's the clock.

---

## 6. Superseded docs

Read these as history, not plan:

- `docs/WC_BUILD_PLAN.md` — WC comp pivot build plan. Source of the
  Pep's / Carlo's names.
- `docs/ROADMAP.md` — phase plan anchored to WC dates. The "Ahead of
  v1" section is the closest thing to a precursor of this doc.
- `docs/REWARDS_POOL.md` — still accurate on contract mechanics and
  its `H1`/`H2`/`A1`/`A2` limitations, but the $TF framing and the
  WC2026 single-cycle assumption are both superseded.
- `docs/pre-launch-qa.md` — WC-specific operator walkthrough.
