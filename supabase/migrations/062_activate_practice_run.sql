-- Migration 062: activate the pre-WC 2026 practice tournament run
--
-- Inserts (or activates) a practice_runs row that the
-- /api/cron/practice-tournament route picks up. The engine
-- (src/lib/practice-engine.ts) derives the slot schedule from
-- `started_at` directly — slots are 6h apart within a day, days
-- are 24h apart, 94 slots total covers the full 47-round cyclic
-- round-robin across all 48 qualified nations.
--
-- The `simulated_matchday_map` column is required by the schema
-- (migration 056) but no longer consulted — pass an empty object
-- to satisfy NOT NULL. Reusing `last_advanced_matchday` as the
-- slot watermark to avoid a schema migration; the cron just treats
-- the value as "highest advanced slot index".
--
-- Idempotent — if a row with this label already exists, this script
-- just bumps it to is_active = TRUE; otherwise inserts fresh.
--
-- Apply manually in the Supabase SQL editor.

-- Deactivate any other active runs so the unique-active index holds.
UPDATE practice_runs
   SET is_active = FALSE
 WHERE is_active = TRUE
   AND label <> 'Pre-WC 2026 Practice (continuous)';

-- Upsert the canonical pre-WC practice run.
INSERT INTO practice_runs (
  label,
  comp_id_prefix,
  is_active,
  started_at,
  ends_at,
  simulated_matchday_map,
  last_advanced_matchday
)
VALUES (
  'Pre-WC 2026 Practice (continuous)',
  'wc2026',
  TRUE,
  NOW(),
  '2026-06-11T00:00:00Z',   -- real WC kickoff — cron stops advancing past here
  '{}'::JSONB,
  -1                         -- start before slot 0 so the first cron tick fires it
)
ON CONFLICT DO NOTHING;

-- If the row already existed (re-run of this migration), make sure
-- it's flipped active again.
UPDATE practice_runs
   SET is_active = TRUE
 WHERE label = 'Pre-WC 2026 Practice (continuous)';
