// Class → two-stop gradient for card backdrops and pitch kits.
//
// This replaces `nation-colors.ts`, which keyed the same gradients off
// `nationalityCode` and painted every card in its player's flag
// palette. That was correct for a World Cup. In a club game it puts
// Spain's red behind a Bayern midfielder and Brazil's yellow behind a
// Liverpool forward — the card's dominant colour naming a team the
// player doesn't play for.
//
// ── Why class rather than club ──
//
// The obvious replacement is club colours, and it is the wrong one for
// two reasons. Ninety-six clubs need ninety-six hand-picked pairs that
// stay legible under a dark scrim and against each other, and they
// change with the transfer window and the kit deal. Worse, a card
// coloured by club says nothing about what the card is WORTH, which is
// the thing a collection view needs to communicate at a glance.
//
// Class already carries that meaning, and the palette already exists:
// gold, purple, blue, grey. Making the card's whole surface agree with
// the tier badge is a design that gets stronger the more cards you put
// side by side — a shelf of cards reads as a distribution, not as a
// flag parade.
//
// The club is still on the card. It is the wordmark, in text, which is
// where a team name belongs. The nationality keeps its flag chip.

import type { PlayerRank } from "@/types"

export interface RankGradient {
  /** Primary stop — hex with leading #. */
  from: string
  /** Secondary stop. */
  to: string
}

/**
 * Hex literals, not the CSS custom properties in `rankColor()`.
 *
 * These are interpolated into `linear-gradient()` and
 * `repeating-linear-gradient()` strings with an alpha suffix appended
 * (`${from}28`), which only works on a hex value — `var(--rank-elite)28`
 * is not a colour. Keep them in step with the tokens in globals.css.
 */
const RANK_GRADIENTS: Record<PlayerRank, RankGradient> = {
  // Gold, warm through to deep amber.
  "world-class": { from: "#F2C14E", to: "#8A6212" },
  // Purple.
  elite: { from: "#A97BE0", to: "#4B2C7A" },
  // Blue.
  "first-team": { from: "#5B9BD5", to: "#1E3F66" },
  // Grey — deliberately low-chroma, so a shelf of squad players reads
  // as the floor rather than competing with the tiers above it.
  "squad-player": { from: "#8E96A3", to: "#343A44" },
}

const DEFAULT_GRADIENT: RankGradient = { from: "#1e293b", to: "#0f172a" }

export function getRankGradient(rank: PlayerRank): RankGradient {
  return RANK_GRADIENTS[rank] ?? DEFAULT_GRADIENT
}
