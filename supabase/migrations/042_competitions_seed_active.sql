-- Migration 042: extend competitions + seed the 6 WC competitions
--
-- The competitions table was bootstrapped in migration 027 with one row
-- ('wc2026'). The post-pivot world has eight competitions for WC: one
-- lineup competition (Vicente's Patience) and seven stat competitions.
-- Five of the seven are active at WC launch; two (Juninho's, Sergio's)
-- are placeholders that ship S26/27 — visible-but-disabled in the UI.
--
-- This migration:
--   1. Adds `is_active BOOLEAN` so the UI can hide placeholder comps.
--   2. Seeds the 8 WC competition rows. The legacy 'wc2026' row from
--      migration 027 is preserved and renamed to 'wc2026-vicentes' is
--      kept *separate* — we don't repurpose the umbrella row, we add
--      eight scoped rows alongside it. Squads / picks / scores /
--      pools / leaderboards reference the scoped ids.
--
-- The umbrella 'wc2026' row stays for any code that references "the
-- World Cup as a tournament" (e.g. tournament_state, prize_distributions
-- before the reward_type extension). New code references the scoped
-- comp ids.
--
-- Apply manually in the Supabase SQL editor.

-- ---- competitions.is_active ----

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competitions' AND column_name = 'is_active'
  ) THEN
    ALTER TABLE competitions
      ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true;
  END IF;
END $$;

COMMENT ON COLUMN competitions.is_active IS
  'Visible-and-active flag. Inactive competitions still exist in DB but the UI hides them (placeholder Juninho''s + Sergio''s during WC).';

-- ---- WC competition seed (8 scoped rows) ----
--
-- Naming convention: <tournament>-<comp>. The umbrella 'wc2026' row
-- from migration 027 is unchanged.
--
-- Type: 'world_cup' for the lineup comp (Vicente's), 'world_cup' for
-- the stat comps too — they all run during WC. Future continental /
-- domestic comps will use other type values.
--
-- Phase: defaults to 'pre-start' (set by migration 041 default).
--
-- is_active: true for the 6 active comps, false for Juninho's + Sergio's.

INSERT INTO competitions (id, name, type, season_id, start_date, end_date, is_public, is_active)
VALUES
  ('wc2026-vicentes',   'Vicente''s Patience',    'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-cristianos', 'Cristiano''s Verdict',   'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-lionels',    'Lionel''s Needle',       'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-lukas',      'Luka''s Lenses',         'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-ngolos',     'Ngolo''s Shield',        'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-thibauts',   'Thibaut''s Wall',        'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-juninhos',   'Juninho''s Gambit',      'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, false),
  ('wc2026-sergios',    'Sergio''s Gamble',       'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, false)
ON CONFLICT (id) DO NOTHING;

-- ---- Backfill competition_entries for existing users ----
--
-- Migration 041 creates competition_entries. If 041 hasn't been applied
-- yet, this backfill skips silently — when 041 finally runs, it'll do
-- its own backfill into 'wc2026', and a re-run of 042 (idempotent) will
-- then populate the scoped rows.
--
-- With 8 scoped rows now seeded, opt every existing user into the 6
-- active comps (placeholders stay opt-out — users can't enter Juninho's
-- or Sergio's until S26/27).
--
-- New users get this entry list at signup via /api/user POST.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = 'competition_entries'
  ) THEN
    INSERT INTO competition_entries (user_id, competition_id)
    SELECT u.id, c.id
      FROM users u
      CROSS JOIN competitions c
     WHERE c.id IN (
       'wc2026-vicentes',
       'wc2026-cristianos',
       'wc2026-lionels',
       'wc2026-lukas',
       'wc2026-ngolos',
       'wc2026-thibauts'
     )
    ON CONFLICT (user_id, competition_id) DO NOTHING;
  END IF;
END $$;
