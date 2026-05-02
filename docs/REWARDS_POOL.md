# TeamFootyRewardsPool — operational notes

This pool is fit for **WC2026 only** as deployed. The architecture
generalizes to multi-cycle (post-WC monthly cycles) but the contract
has not been audited against the multi-cycle case yet. Two known
limitations are called out below; both must be addressed before the
contract carries a second cycle's funds.

## Per-trade fee flow

```
buyer → seller             94%
buyer → platform wallet     1%
buyer → rewards pool        5%   (raw ERC-20 transfer; no contract call)
```

`src/app/api/marketplace/route.ts:settleTrade` does the three transfers.
The pool's authoritative balance is `token.balanceOf(pool)` — there is
no `deposit()` entry point. (An earlier draft had `notifyDeposit`; it
was removed because the production marketplace path uses
admin-controlled `adminTransfer` and never calls it, so the metric
became misleading.)

## End-of-cycle settlement

Single end-of-final settlement for WC2026. Run by an admin endpoint
that snapshots the pool, builds one merkle tree per active comp, and
calls `pool.settleCycle()` once.

```
pool.settleCycle(
  cycleId          = keccak256("wc2026"),
  compIds          = [vicentes, cristianos, lionels, lukas, ngolos, thibauts],
  sharesBps        = [3000, 1000, 1000, 1000, 1000, 1000],
  roots            = [r1, r2, r3, r4, r5, r6],
  platformShareBps = 2000,                             // Juninho's + Sergio's absorbed
  platformWallet   = 0x...                             // platform overflow recipient
)
```

`sum(sharesBps) + platformShareBps` MUST equal `10_000` (100.00%). The
contract enforces it. The off-chain settle endpoint never publishes a
partial cycle — it's all comps or none. See **Idempotency** below.

## Per-user claim flow

`pool.claim(claimant, cycleId, compId, cumulative, proof)` is
**permissionless in `claimant`** — anyone with the proof can call it,
and tokens always go to `claimant`, not `msg.sender`. The payout
worker uses this to auto-deliver USDC earnings without requiring the
user to sign a tx. Users can also self-claim from their own wallet if
they prefer.

Cumulative-leaf semantics: a user's leaf is `(claimant, cumulative)`.
Re-claims against a higher cumulative under an amended root pull only
the diff. Already-claimed amounts are never refunded.

## Known limitations (must fix before multi-cycle)

### Single-cycle pool snapshot (`H1`)

`settleCycle` does `snapshot = token.balanceOf(this)`. That balance
includes any **still-claimable** allocation from prior cycles. With one
cycle (WC2026) this is fine: nothing claimable existed before.

For S26/27 monthly cycles this would re-distribute month N-1's
unclaimed funds into month N's pool — double-spending those
entitlements. **Before the second cycle ever runs, the contract must
track `reservedBalance = Σ(amount - paidOut - swept_amount)` across
all live allocs and use `available = balance - reserved` as the
snapshot.** Either redeploy with that change or bolt on a separate
"cycle treasury" contract per month.

### Mixed-state idempotency (`H2`)

The off-chain `settleWc2026Cycle` is now **all-or-nothing**:

- All 6 active comps unsettled → proceeds to publish.
- All 6 already on-chain → returns `alreadySettled = true`.
- Mixed (some on-chain, some not) → returns a fatal error with the
  recovery options spelled out.

The mixed state is unreachable through the admin endpoint alone (the
on-chain `settleCycle` is one tx that does all comps atomically). It
can only happen if the contract is poked manually via Etherscan or
another deployment. If it happens, the recovery is manual: either
amend the on-chain comps to a no-op root and `sweepUnclaimed` after
the 90-day delay, or accept the on-chain partial settlement and
manually publish the missing comps' allocations off-chain.

## Wallet rotation caveat (`M5`)

The merkle proof binds a payout to the address that was on file at
**settle time**. If a user rotates their Privy wallet between the
settlement run and their claim, the worker calls `claim()` with the
**old** wallet address — that's what's in the proof — so tokens land
in the old wallet.

The Privy keys are still attached to the user's account, so the funds
aren't lost (they can sign tx from the old wallet via Privy's wallet
switcher). But the UX surface should call this out explicitly when
showing earnings: "delivered to wallet 0xabc…ef0 — switch to that
wallet in Settings → Wallets to access."

This is inherent to address-bound merkle leaves and is the same
behavior every Uniswap-style merkle airdrop has. No on-chain fix.

## Roles

- **Owner** (multi-sig only): `settleCycle`, `amendRoot`,
  `sweepUnclaimed`, `proposeRescue`, `cancelRescue`, `executeRescue`.
- **Admin EOA** (the worker / marketplace API): no special role on
  the pool. Calls `claim()` permissionlessly on behalf of users
  (anyone could).
- **Users**: self-claim via `claim()` if they want to pay their own gas.

`Ownable.renounceOwnership` is overridden to `revert("renounce
disabled")` — there's no scenario where an unowned pool is desirable.

## Future password gate

When password-based sign-in ships post-S0, the recovery-phrase reveal
on `/settings/keys` will require the user's account password before
Privy's `exportWallet` modal opens. See `docs/AUTH_PASSWORD.md`. The
rewards pool is unaffected — claims have always been permissionless
in claimant.
