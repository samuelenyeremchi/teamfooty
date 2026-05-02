-- Migration 053: Merkle-claim columns on prize_distributions
--
-- The post-pivot rewards-pool flow pays USDC via on-chain merkle
-- claims against TeamFootyRewardsPool. The settlement run computes
-- the per-comp merkle tree off-chain, calls pool.settleCycle() to
-- publish the roots, and writes one prize_distributions row per
-- entitled user with the proof needed to redeem.
--
-- Columns added:
--   * cycle_id_bytes32   — the on-chain cycle key (e.g.
--                          keccak256("wc2026")). Stored hex with 0x
--                          prefix; the pool contract reads bytes32.
--   * comp_id_bytes32    — keccak256("wc2026-vicentes") etc.
--   * cumulative_usdc    — full lifetime entitlement for this user
--                          under the active root. Diff-claim semantics
--                          mean an amended root with a higher value
--                          can be re-claimed without resetting prior
--                          claims.
--   * merkle_proof       — JSONB array of 0x-prefixed hex siblings.
--                          Read by the worker into pool.claim().
--   * claim_attempts     — drained by the worker on each retry.
--   * last_claim_error   — surfaces revert reason / RPC failure so
--                          admin can triage stuck rows.
--
-- Existing columns (status, delivered_at, tx_hash, wallet_address,
-- amount_usdc) remain as-is; the worker now sets them off the success
-- of the merkle claim instead of off the success of a direct mint.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'cycle_id_bytes32'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN cycle_id_bytes32 TEXT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'comp_id_bytes32'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN comp_id_bytes32 TEXT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'cumulative_usdc'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN cumulative_usdc NUMERIC(12,2);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'merkle_proof'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN merkle_proof JSONB;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'claim_attempts'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN claim_attempts INTEGER NOT NULL DEFAULT 0;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'last_claim_error'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN last_claim_error TEXT;
  END IF;
END $$;

COMMENT ON COLUMN prize_distributions.cycle_id_bytes32 IS
  'On-chain bytes32 cycle key passed to pool.claim() — e.g. keccak256("wc2026") as 0x-hex.';
COMMENT ON COLUMN prize_distributions.comp_id_bytes32 IS
  'On-chain bytes32 comp key — e.g. keccak256("wc2026-vicentes") as 0x-hex.';
COMMENT ON COLUMN prize_distributions.cumulative_usdc IS
  'Lifetime cumulative entitlement under the active merkle root. Diff-claim semantics in the contract: claim amount = cumulative - claimedByUser.';
COMMENT ON COLUMN prize_distributions.merkle_proof IS
  'JSONB array of 0x-prefixed sibling hashes for pool.claim(). Generated at settle time; rotated if amendRoot publishes a new root.';
COMMENT ON COLUMN prize_distributions.claim_attempts IS
  'Number of on-chain claim attempts. Worker increments on failure.';
COMMENT ON COLUMN prize_distributions.last_claim_error IS
  'Most recent revert / RPC error from a failed claim. Cleared on success.';
