-- Migration 048: extend prize_distributions.reward_type with 'usdc'
--
-- Migration 025 created prize_distributions for Season Zero rewards
-- (packs + Elite cards). With the 6-comp pivot, settlements now also
-- pay test-USDC at end-of-group + end-of-final. The reward_type CHECK
-- needs to allow 'usdc' so settlement rows write cleanly.
--
-- New columns added too:
--   * `competition_id` — which comp paid this out (FK to competitions).
--     The legacy 'pack' / 'elite_card' rows from prize_distributions
--     created in migration 025 don't have a comp_id (they're WC-wide
--     rewards), so the column is nullable.
--   * `amount_usdc` — payout amount for usdc-type rewards. NULL for
--     pack/elite_card.
--   * `wallet_address` — destination address for the USDC airdrop.
--     Captured at settlement time so retries don't re-resolve from
--     the user's current wallet (which could rotate via Privy).
--   * `tx_hash` — on-chain transaction hash from the MockUSDC transfer.
--     Filled by the payout worker when delivery succeeds.
--
-- The phase CHECK is also extended: settlement runs at end-of-group
-- (existing 'group' value) and end-of-final ('final' value). Both
-- pre-exist; no change needed there.
--
-- Apply manually in the Supabase SQL editor.

-- ---- Drop and re-create the CHECK constraint to allow 'usdc' ----

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.constraint_column_usage
     WHERE table_name = 'prize_distributions'
       AND constraint_name = 'prize_distributions_reward_type_check'
  ) THEN
    ALTER TABLE prize_distributions
      DROP CONSTRAINT prize_distributions_reward_type_check;
  END IF;
END $$;

ALTER TABLE prize_distributions
  ADD CONSTRAINT prize_distributions_reward_type_check
  CHECK (reward_type IN ('pack', 'elite_card', 'elite_bundle', 'usdc'));

-- ---- New columns for USDC payouts ----

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'competition_id'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN competition_id TEXT REFERENCES competitions(id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'amount_usdc'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN amount_usdc NUMERIC(12,2);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'wallet_address'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN wallet_address TEXT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'tx_hash'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN tx_hash TEXT;
  END IF;
END $$;

COMMENT ON COLUMN prize_distributions.competition_id IS
  'Which competition paid this distribution. Nullable for legacy WC-wide pack/elite_card rewards.';
COMMENT ON COLUMN prize_distributions.amount_usdc IS
  'Payout amount in mock-USDC for reward_type=usdc rows. NULL for pack/elite_card.';
COMMENT ON COLUMN prize_distributions.wallet_address IS
  'Destination address captured at settlement time. Stable for retries even if Privy rotates the user''s wallet.';
COMMENT ON COLUMN prize_distributions.tx_hash IS
  'On-chain MockUSDC transfer tx hash. Set by the payout worker on successful delivery.';

-- ---- Helpful indexes for settlement + payout-worker hot paths ----

-- Worker: "give me all queued usdc rows to deliver". Filter by status
-- + reward_type so the existing user-status index doesn't carry the
-- whole queue.
CREATE INDEX IF NOT EXISTS idx_prize_distributions_queued_usdc
  ON prize_distributions (reward_type, status)
  WHERE reward_type = 'usdc' AND status = 'queued';

-- Settlement: "all USDC payouts for this comp + phase". Drives the
-- Profile Earnings sub-section + the per-comp settlement detail modal.
CREATE INDEX IF NOT EXISTS idx_prize_distributions_comp_phase
  ON prize_distributions (competition_id, phase)
  WHERE competition_id IS NOT NULL;
