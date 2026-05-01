-- Migration 047: competition pool fee trigger
--
-- Adds the trade column + trigger that routes the per-competition slice
-- of each marketplace fee into competition_prize_pools.
--
-- Fee structure (target after RPC update — see WC_BUILD_PLAN.md Phase 2):
--
--   Total fee per trade: 6% of trade.price
--     1.0% → platform_revenue                                (existing)
--     1.5% → wc2026-vicentes pool                            (this migration)
--     0.5% × 5 → 5 active stat-comp pools                    (this migration)
--     0.5% × 2 → platform_revenue (placeholder absorption)   (this migration)
--
-- The placeholder pools (Juninho's, Sergio's) accrue $0 during WC because
-- mock-USDC has no S26/27 carry-over. Their share is routed back to
-- platform_revenue instead. When those comps activate at S26/27 with
-- real USDC, the trigger will be updated to start filling their pools.
--
-- This migration installs the trigger machinery. The buy_card and
-- fill_open_offer RPCs (in migration 014, modified across 015/018/035)
-- still compute a 5% fee total on trade.platform_fee. They need a
-- separate update to:
--   1. Bump fee from 5% to 6%
--   2. Populate the new trades.competition_pool_contribution column
--
-- Until that RPC update lands, competition_pool_contribution is 0 on
-- every trade and the per-comp pools stay flat. The trigger is wired
-- but inert. This is intentional — it lets us test the trigger plumbing
-- without changing trade economics during Phase 1.
--
-- Apply manually in the Supabase SQL editor.

-- ---- trades.competition_pool_contribution ----
--
-- Existing fee columns on trades:
--   * platform_fee — total platform take (5% of price today)
--   * prize_pool_contribution — slice of platform_fee going to legacy
--     prize_pool (currently 2.5% of price)
--
-- New column captures the slice destined for per-comp pools. The RPC
-- update will set this to 4% of price (1.5% Vicente's + 2.5% across
-- 5 active stat comps). Defaults to 0 so existing rows + transitional
-- trades behave correctly.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'trades' AND column_name = 'competition_pool_contribution'
  ) THEN
    ALTER TABLE trades
      ADD COLUMN competition_pool_contribution NUMERIC(10,2) NOT NULL DEFAULT 0;
  END IF;
END $$;

COMMENT ON COLUMN trades.competition_pool_contribution IS
  'Sum of competition pool contributions from this trade. Distributed to active comp pools by the update_competition_pools trigger.';

-- ---- update_competition_pools trigger ----
--
-- Distributes trade.competition_pool_contribution across the 6 active
-- WC competitions:
--   * 1.5% (=37.5% of contribution) → Vicente's
--   * 0.5% × 5 = 2.5% (=62.5% of contribution split 5 ways) → stat comps
--
-- Reading the RPC's contribution column directly (rather than recomputing
-- from price) decouples this trigger from fee policy — the RPC owns
-- the percentage decisions, the trigger just routes.

CREATE OR REPLACE FUNCTION update_competition_pools()
RETURNS TRIGGER AS $$
DECLARE
  vicentes_share NUMERIC(10,2);
  stat_share_each NUMERIC(10,2);
BEGIN
  -- No-op when contribution is zero (e.g. barters, transitional trades).
  IF NEW.competition_pool_contribution IS NULL OR NEW.competition_pool_contribution <= 0 THEN
    RETURN NEW;
  END IF;

  -- 1.5% / (1.5% + 2.5%) = 37.5% to Vicente's
  vicentes_share := ROUND(NEW.competition_pool_contribution * 0.375, 2);

  -- Remaining 62.5% split equally across 5 active stat comps = 12.5% each.
  stat_share_each := ROUND(NEW.competition_pool_contribution * 0.125, 2);

  -- Vicente's
  UPDATE competition_prize_pools
     SET accrued_usdc = accrued_usdc + vicentes_share,
         updated_at = NOW()
   WHERE competition_id = 'wc2026-vicentes';

  -- 5 active stat comps (NOT Juninho's / Sergio's — those accrue $0)
  UPDATE competition_prize_pools
     SET accrued_usdc = accrued_usdc + stat_share_each,
         updated_at = NOW()
   WHERE competition_id IN (
     'wc2026-cristianos',
     'wc2026-lionels',
     'wc2026-lukas',
     'wc2026-ngolos',
     'wc2026-thibauts'
   );

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trade_updates_competition_pools ON trades;
CREATE TRIGGER trade_updates_competition_pools
  AFTER INSERT ON trades
  FOR EACH ROW EXECUTE FUNCTION update_competition_pools();

COMMENT ON FUNCTION update_competition_pools() IS
  'Distributes trades.competition_pool_contribution across the 6 active WC comps (37.5% Vicente''s + 12.5% each to 5 stat comps). Placeholder comps (Juninho''s, Sergio''s) absorb to platform_revenue via the RPC, not here.';
