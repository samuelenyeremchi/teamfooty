-- Migration 065: Sync DB to the scoring-spec overhaul (commit f0f7edb)
--
-- The code overhaul retired Luka's Lenses (depended on Opta-only
-- big-chances data) and promoted Sergio's Gamble to the 5th active
-- stat comp. scoring/index.ts now registers Sergio's; competitions-
-- meta.ts marks Lukas isActive=false and Sergios isActive=true.
-- Migrations 042/043/046/047 were written before the swap and still
-- treat Lukas as active.
--
-- This migration realigns the DB:
--   1. competitions.is_active — flip Lukas off, Sergios on
--   2. competition_rounds — seed 8 rounds for Sergios mirroring the
--      placeholders Lukas already has
--   3. update_competition_pools() trigger — route stat-comp fees to
--      Sergios instead of Lukas
--
-- Lukas's row in competitions stays (is_active=false), as do its 8
-- existing competition_rounds rows. They're inert — no scorer is
-- registered for the id, so the recompute pipeline silently skips
-- it. Keeping them avoids cascading deletes against any historical
-- data.
--
-- Apply manually in the Supabase SQL editor. Idempotent.

-- ---- (1) Flip active flags ----------------------------------------

UPDATE competitions
   SET is_active = false
 WHERE id = 'wc2026-lukas';

UPDATE competitions
   SET is_active = true
 WHERE id = 'wc2026-sergios';

-- ---- (2) Seed competition_rounds for Sergios ----------------------
--
-- Same 8-round placeholder schedule as the other 5 stat comps.
-- Timestamps match the corrected 19:00 UTC kickoffs already in
-- the table (every other active comp shares this cadence).

INSERT INTO competition_rounds
  (id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at)
SELECT
  'wc2026-sergios-' || r.label_lower AS id,
  'wc2026-sergios'                   AS competition_id,
  r.label                            AS round_label,
  r.round_number                     AS round_number,
  r.stage                            AS stage,
  r.first_kickoff_at                 AS first_kickoff_at,
  r.first_kickoff_at - INTERVAL '1 hour' AS lock_at
FROM (
  VALUES
    ('MD1', 'md1', 1, 'group',    TIMESTAMPTZ '2026-06-11 19:00:00+00'),
    ('MD2', 'md2', 2, 'group',    TIMESTAMPTZ '2026-06-15 19:00:00+00'),
    ('MD3', 'md3', 3, 'group',    TIMESTAMPTZ '2026-06-19 19:00:00+00'),
    ('R32', 'r32', 4, 'knockout', TIMESTAMPTZ '2026-06-27 19:00:00+00'),
    ('R16', 'r16', 5, 'knockout', TIMESTAMPTZ '2026-07-03 19:00:00+00'),
    ('QF',  'qf',  6, 'knockout', TIMESTAMPTZ '2026-07-09 19:00:00+00'),
    ('SF',  'sf',  7, 'knockout', TIMESTAMPTZ '2026-07-14 19:00:00+00'),
    ('F',   'f',   8, 'knockout', TIMESTAMPTZ '2026-07-19 19:00:00+00')
) AS r(label, label_lower, round_number, stage, first_kickoff_at)
ON CONFLICT (id) DO NOTHING;

-- ---- (3) Swap fee routing Lukas → Sergios in the trigger ---------
--
-- Replaces the existing function body so the IN list now references
-- Sergio's. The trigger declaration (created in 047) keeps pointing
-- at this function name, no DROP/CREATE needed on the trigger
-- itself.

CREATE OR REPLACE FUNCTION update_competition_pools()
RETURNS TRIGGER AS $$
DECLARE
  vicentes_share NUMERIC(10,2);
  stat_share_each NUMERIC(10,2);
BEGIN
  IF NEW.competition_pool_contribution IS NULL OR NEW.competition_pool_contribution <= 0 THEN
    RETURN NEW;
  END IF;

  vicentes_share := ROUND(NEW.competition_pool_contribution * 0.375, 2);
  stat_share_each := ROUND(NEW.competition_pool_contribution * 0.125, 2);

  UPDATE competition_prize_pools
     SET accrued_usdc = accrued_usdc + vicentes_share,
         updated_at = NOW()
   WHERE competition_id = 'wc2026-vicentes';

  -- 5 active stat comps: Cristiano's / Lionel's / Sergio's / Ngolo's
  -- / Thibaut's. Luka's was retired in the scoring overhaul; Juninho's
  -- remains a placeholder pending S26/27.
  UPDATE competition_prize_pools
     SET accrued_usdc = accrued_usdc + stat_share_each,
         updated_at = NOW()
   WHERE competition_id IN (
     'wc2026-cristianos',
     'wc2026-lionels',
     'wc2026-sergios',
     'wc2026-ngolos',
     'wc2026-thibauts'
   );

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION update_competition_pools() IS
  'Distributes trades.competition_pool_contribution across the 6 active WC comps (37.5% Vicente''s + 12.5% each to 5 stat comps: Cristiano''s / Lionel''s / Sergio''s / Ngolo''s / Thibaut''s). Migration 065 swapped Luka''s out for Sergio''s.';
