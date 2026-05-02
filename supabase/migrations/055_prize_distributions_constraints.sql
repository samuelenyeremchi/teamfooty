-- Migration 055: prize_distributions constraints
--
-- Two changes flagged by the post-pivot audit:
--
-- (A7) Add a uniqueness constraint on (competition_id, phase, user_id,
--      rank) for usdc rows so concurrent /api/admin/settle-cycle calls
--      can't create duplicate payout rows. The on-chain settle is
--      idempotent (reverts if a comp is already settled), but the DB
--      writes happen after the on-chain success — two concurrent
--      runs that race the all-or-nothing pre-check could both insert
--      before either's settle tx lands. The unique index makes that
--      impossible.
--
-- (A6) Extend the status CHECK to allow 'failed_permanent'. The
--      payout worker flips rows to this status after MAX_CLAIM_ATTEMPTS
--      consecutive simulate / broadcast failures so subsequent drains
--      stop burning admin gas on rows that won't succeed without
--      manual intervention (stale proof, wrong wallet, etc.). Admin
--      either fixes the underlying issue and flips back to 'queued',
--      or leaves the row terminal.
--
-- Apply manually in the Supabase SQL editor.

-- ---- (A6) Extend status CHECK ----

ALTER TABLE prize_distributions
  DROP CONSTRAINT IF EXISTS prize_distributions_status_check;

ALTER TABLE prize_distributions
  ADD CONSTRAINT prize_distributions_status_check
  CHECK (status IN ('queued', 'delivered', 'cancelled', 'failed_permanent'));

-- ---- (A7) Unique partial index ----
--
-- Scoped to reward_type='usdc' so legacy pack/elite_card rows from
-- mig 025 (which can have legitimate duplicates per user across
-- multiple Season-Zero distributions) aren't affected.

CREATE UNIQUE INDEX IF NOT EXISTS uq_prize_distributions_usdc_rank
  ON prize_distributions (competition_id, phase, user_id, rank)
  WHERE reward_type = 'usdc';

COMMENT ON INDEX uq_prize_distributions_usdc_rank IS
  'Prevents duplicate USDC payout rows from concurrent settle-cycle runs (A7).';
