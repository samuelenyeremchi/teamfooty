# TeamFooty · Card Roadmap

Parked ideas and future polish for the composite card + card-as-artifact
surface. Captured here so they don't get lost between sprints. Not in
priority order — priority gets assigned per build cycle.

Related files: `src/components/ui/composite-card-modal.tsx`,
`src/components/ui/player-card.tsx`, `src/data/player-meta.ts`,
`src/data/player-bios.ts`.

---

## The big one: card-as-ledger (event provenance)

Turn each PlayerCard instance into a running log of what's happened to it
while the owner held it. Physical TCG cards can't do this; digital ones
can, and it's the single sharpest differentiator we have.

**Stamps to accumulate per card-instance (not player-level):**
- `CAPTAINED × N` — times this owner picked this card as captain
- `+N PTS FROM CAPTAIN BONUS` — total captain-bonus points earned while
  held by this owner
- `MOTM × N` — Man of the Match awards the player won while in this
  owner's squad
- `BEST +N · {OPPONENT}` — highest single-round total this card scored
  for this owner (e.g. `BEST +52 vs Spain`)
- `KNOCKOUTS` — badge applied the moment the player's team qualifies
  for knockouts (and the card was held through qualification)

**Where it renders:**
- Stats slide — "This card" sub-block listing the stamps. Card face
  stays iconic; stats slide carries the narrative.
- Optionally: a tiny `✦ CAPTAINED × 4` strip near the bottom of the
  card face itself for the most prestigious stamps (best round > 40,
  MOTM ≥ 3, etc). Editorial only — don't clutter.

**Data model additions:**
- `player_cards.captained_count int default 0`
- `player_cards.captain_bonus_points int default 0`
- `player_cards.motm_count int default 0`
- `player_cards.best_round_points int null`
- `player_cards.best_round_opponent text null`
- Increment on each matchday scoring pass; reset semantics to
  be decided for the S26/27 rollover.

**Why this ships post-launch:** requires real matchday scoring history
which doesn't exist until the tournament starts. Placeholder seeded
values can go live earlier but only reveal themselves as fake. Better
to ship after Matchday 1 with real numbers.

---

## Card visual / material polish

### Mouse-tilt + gyroscope foil parallax
Cards on hover (desktop) or device tilt (mobile) visibly refract the
rank-tinted foil across their surface. World Class shimmers most,
Squad barely at all. Makes rarity *feel* different, not just look
different.
- Desktop: `mousemove` with transform3d rotation on the card element,
  inner gradient shifts based on pointer position.
- Mobile: `DeviceOrientationEvent` (needs permission prompt on iOS).
- Guard with a `prefers-reduced-motion` check.

### Slab cert label
Full-bleed outer slab frame on slide 1 with a "TEAMFOOTY CERTIFIED"
header + cert number. Mimics PSA / BGS graded cards. Trial with a
subtle version first — easy to over-do.

### First-ten badge for low mints
Cards with `mintNumber ≤ 10` show a small `FIRST TEN` accent chip
next to RANK. Collectors will pay premium for low mints; don't bury
the signal.

---

## Card back — press-and-hold flip

Long-press on the PlayerCard in slide 1 flips it to reveal the back:
bio, career summary, acquisition context ("Opened from Pack #3 on
2026-04-24"). Matches the physical TCG two-sided pattern. The modal
slides still exist for deeper data; the flip is just for identity.

Also unlocks "put bio back in" — the user explicitly paused bios for
now but still wants them eventually. Card back is the natural home:
it's intimate, optional, out of the way.

---

## Series branding

Every tournament becomes a titled series. `TEAMFOOTY · SERIES 1 · WC26`
on the card foot; next tournament is `SERIES 2 · EURO 28` etc. Sets
up the S26/27 club season as a natural continuation without a rebrand.
Baseball-card vocabulary; people get it.

---

## Bio + fun facts re-introduction

Paused during the current visual redesign pass. `player-bios.ts` still
holds the 30 curated World Class bios; the consumer (`StoryBlock`) is
removed from the face slide but the data is intact.

When reintroduced:
- Live on card back (press-and-hold) OR as a small `i` info button on
  slide 1 that opens an overlay
- Never re-add fun facts as a separate block — fold the best fact into
  the bio as a closing sentence if used at all
- Keep it curated (~30 players). Don't generate.

---

## Minor polish ideas

- **Unrealized P&L line on market slide** — `Bought $82 · floor $127 ·
  +$45 (+55%)`. Pack-sourced shows `Pack-sourced · floor $127`. Needs
  acquisition_price on player_cards. See SPRINT_PLAN.md when scheduled.
- **Pack provenance chip** — `OPENED PACK #37` stamp for the first
  ~100 packs claimed on the platform. Purely cosmetic. Early-adopter
  flex without gating later users from core features.
- **Captain-slot projection on stats slide** — tiny line at the bottom
  showing `IF CAPTAINED LAST ROUND: +18 PTS (×1.5)`. Fantasy players
  obsess over this decision.

---

## Moved out of parked → in flight

_Track what graduates from this doc so we can kill it eventually._

- ~~RANK # on slide 1~~ — shipped
- ~~Slab-frame bleed / xl card variant~~ — shipped
- ~~Weight formula class multiplier~~ — shipped
- ~~Slide-label text removal~~ — shipped
- ~~In-modal barter builder with weight guide~~ — shipped
