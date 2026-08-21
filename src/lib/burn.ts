// Forge gate.
//
// Forge (combine / burn / replace) destroys cards to produce a better
// one. It is off, and this file is the reason it is off.
//
// ── What used to be here ──
//
// 170 lines of World Cup bracket state: a `tournament_state` reader
// with an in-process cache, eliminated/advancing FIFA nation code
// sets, and a reward generator that drew replacement cards from teams
// still alive in the knockout. The mechanic was "fold your dead-team
// cards into alive-team cards", which is a real mechanic — for a
// tournament.
//
// A club season has no bracket. Nobody is eliminated in November, and
// a reward pool defined as "players whose country is still in it"
// means nothing when the competition is the Premier League. Every one
// of those exports had zero callers after the rebuild; they were dead
// code describing a game we no longer run.
//
// They are gone. What remains is the gate, which is the part that
// carries a decision.

import "server-only"

/**
 * Forge is off.
 *
 * It was off before this constant existed, but only because
 * `getActiveBurnState` read a `tournament_state` row that the rebuild
 * deleted — the feature was disabled by a failed lookup, not by
 * anyone's decision. That is the dangerous kind of "off": restore the
 * row, or change the fallback, and a feature that permanently destroys
 * ERC-1155 tokens out of users' own wallets comes back on.
 *
 * Two things have to exist before this flips:
 *
 *   1. A burn the user signs. Cards live in user wallets now. The
 *      server cannot destroy one, and shouldn't be able to — a
 *      server-side burn is the seizure function we deleted from
 *      TeamFootyCards, wearing a different hat.
 *   2. A decision about what burning does to scarcity.
 *      `totalMinted` never decrements, so a forge that consumes three
 *      cards permanently shrinks that player's circulating supply
 *      below its cap. That is a good property — it makes the economy
 *      deflationary — but it should be chosen, and it should be said
 *      out loud on the card, not discovered.
 *
 * Flip this when both exist, not before.
 */
export const FORGE_ENABLED = false

/**
 * Whether Forge may run.
 *
 * Kept async, and kept returning a nullable, so the call site in
 * `/api/burn` doesn't change shape when Forge returns and this needs
 * to read real state again.
 */
export async function getActiveBurnState(): Promise<{ enabled: true } | null> {
  return FORGE_ENABLED ? { enabled: true } : null
}
