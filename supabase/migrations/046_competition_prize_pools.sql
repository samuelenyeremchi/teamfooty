-- Migration 046: competition_prize_pools — per-comp accrued pool tracking
--
-- Each active competition has its own prize pool, fed by a slice of
-- the marketplace fee. Per the design:
--   * Total fee per trade: 6% (was 5%; bumped at S26/27 RPC update)
--   * 1% → platform_revenue (existing flow)
--   * 1.5% → Vicente's pool (lineup competition)
--   * 0.5% × 5 = 2.5% → split equally across the 5 active stat comps
--   * 0.5% × 2 = 1% → routed back to platform_revenue (Juninho's +
--     Sergio's are placeholders during WC; mock-USDC has no S26/27
--     carry, so their share is absorbed rather than accrued)
--
-- This migration creates only the schema. The fee distribution trigger
-- lives in 047. The RPC update that bumps the trade fee from 5% to 6%
-- and populates `competition_pool_contribution` on trades is a
-- separate Phase 2 step in WC_BUILD_PLAN.md.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS competition_prize_pools (
  competition_id TEXT PRIMARY KEY REFERENCES competitions(id) ON DELETE CASCADE,
  accrued_usdc NUMERIC(12,2) NOT NULL DEFAULT 0,             -- Cumulative inflow from fees
  paid_out_usdc NUMERIC(12,2) NOT NULL DEFAULT 0,            -- Cumulative outflow at settlements
  pending_payout_usdc NUMERIC(12,2) NOT NULL DEFAULT 0,      -- Computed but not yet airdropped
  last_settled_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE competition_prize_pools IS
  'Per-comp accrued pool. Inflow from trade-fee trigger (047); outflow from settlement engine (Phase 6).';
COMMENT ON COLUMN competition_prize_pools.accrued_usdc IS
  'Cumulative pool inflow since competition started. Includes both paid-out and pending.';
COMMENT ON COLUMN competition_prize_pools.pending_payout_usdc IS
  'Settled but not yet airdropped. Drains as the payout worker delivers.';

-- ---- Seed: one row per active comp + placeholders ----
--
-- Pre-create rows for ALL 8 WC competitions (active + placeholder) so
-- the trigger can UPDATE rather than INSERT-OR-UPDATE. Placeholder
-- pools stay at $0 during WC because the fee trigger routes their
-- share to platform_revenue instead. They're here for completeness +
-- the post-WC reset that activates them at S26/27.

INSERT INTO competition_prize_pools (competition_id)
SELECT id
  FROM competitions
 WHERE id IN (
   'wc2026-vicentes',
   'wc2026-cristianos',
   'wc2026-lionels',
   'wc2026-lukas',
   'wc2026-ngolos',
   'wc2026-thibauts',
   'wc2026-juninhos',
   'wc2026-sergios'
 )
ON CONFLICT (competition_id) DO NOTHING;

-- ---- updated_at trigger ----

CREATE OR REPLACE FUNCTION competition_prize_pools_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS competition_prize_pools_updated_at ON competition_prize_pools;
CREATE TRIGGER competition_prize_pools_updated_at
  BEFORE UPDATE ON competition_prize_pools
  FOR EACH ROW EXECUTE FUNCTION competition_prize_pools_set_updated_at();

-- ---- RLS ----
--
-- Read: public (pool widgets render on Leaderboard + Profile + carousel).
-- Write: service role only (trigger executes under elevated privs).

ALTER TABLE competition_prize_pools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competition_prize_pools_read_public" ON competition_prize_pools;
CREATE POLICY "competition_prize_pools_read_public"
  ON competition_prize_pools FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "competition_prize_pools_service_write" ON competition_prize_pools;
CREATE POLICY "competition_prize_pools_service_write"
  ON competition_prize_pools FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);
