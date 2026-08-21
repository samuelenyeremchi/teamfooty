// Player id → ERC-1155 token id.
//
// This is the function that decides a player's permanent on-chain
// identity. `TeamFootyCards.registerPlayer` sets a cap against the id
// it produces, `mint` refuses any id that was never registered, and
// the id is what a wallet, an explorer and the marketplace all key on.
// It cannot change after a single card exists.
//
// It lived in three places — pack-issue.ts, /api/mint and
// /api/admin/register-players — each with its own copy, and the
// docstring on one of them said so: "the three compute it
// independently, and a divergence mints cards nobody can trade." They
// happened to agree. Nothing kept them agreeing. Registration and
// minting disagreeing by one character means every mint reverts on
// `Player not registered`, and the only fix once cards exist is a
// migration of on-chain state, which is not a thing.
//
// One copy, imported everywhere, with a test that runs it over the
// real roster.

/**
 * Deterministic token id for a player.
 *
 * djb2-style 32-bit rolling hash, forced back into int32 each round
 * (`hash |= 0`) so it behaves identically regardless of how far the
 * accumulator would otherwise drift past 2^53. Absolute value at the
 * end because token ids are unsigned on-chain.
 *
 * Deliberately a pure function of the player id rather than a lookup
 * table: a table can go stale, get reordered, or be regenerated
 * against a different roster, and any of those silently reassigns an
 * id that is already minted.
 */
export function playerIdToTokenId(playerId: string): number {
  let hash = 0
  for (let i = 0; i < playerId.length; i++) {
    hash = (hash << 5) - hash + playerId.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

/**
 * Ids that two or more players share.
 *
 * The hash is 31 bits of usable space and the roster is a few thousand
 * players, so a collision is unlikely but not impossible — and its
 * consequence is severe rather than cosmetic: two players sharing a
 * token id share a supply cap, and a wallet holding one is
 * indistinguishable from a wallet holding the other. There is no
 * recovery once either has been minted.
 *
 * Cheap to check, so it is checked — over the real roster, in the test
 * suite, on every run.
 */
export function findTokenIdCollisions(
  players: { id: string }[],
): { tokenId: number; playerIds: string[] }[] {
  const byId = new Map<number, string[]>()
  for (const p of players) {
    const t = playerIdToTokenId(p.id)
    const seen = byId.get(t)
    if (seen) seen.push(p.id)
    else byId.set(t, [p.id])
  }
  return [...byId.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([tokenId, playerIds]) => ({ tokenId, playerIds }))
}
