-- Migration 027: competition bootstrap for S26/27 multi-competition model
--
-- Adds a lightweight `competitions` table (seeded with the WC 2026 row) and
-- a `competition_id` column on `squads`. The defensive move lets us flip
-- S26/27 on as a data-only migration — every new competition is a new row
-- plus new squad inserts, no schema change, no code change.
--
-- See: SPRINT_PLAN.md "Architecture: The Competitions Model (S26/27+)" and
-- Day 8's "Competition model bootstrap" block (pulled forward to Day 3).
--
-- Apply manually in the Supabase SQL editor.

-- ---- competitions (minimal schema) ----
--
-- The full schema (participating_clubs JSONB, parent_competition_id, etc.)
-- lands in S26/27. For WC 2026 we only need id + name + date range so the
-- FK targets on squads + prize_distributions resolve.

CREATE TABLE IF NOT EXISTS competitions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('domestic', 'continental', 'world_cup', 'private')),
  season_id TEXT,
  start_date DATE,
  end_date DATE,
  participating_clubs JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT true,
  parent_competition_id TEXT REFERENCES competitions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed the single row for Season Zero. Squads / prize_distributions /
-- (future) competition_entries all default to this id.
INSERT INTO competitions (id, name, type, season_id, start_date, end_date, is_public)
VALUES ('wc2026', 'FIFA World Cup 2026', 'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE competitions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competitions_read_public" ON competitions;
CREATE POLICY "competitions_read_public"
  ON competitions FOR SELECT
  TO authenticated, anon
  USING (is_public = true);

DROP POLICY IF EXISTS "competitions_service_write" ON competitions;
CREATE POLICY "competitions_service_write"
  ON competitions FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

COMMENT ON TABLE competitions IS
  'All public + private competitions. WC 2026 seeded; S26/27 domestic leagues + UCL added later.';

-- ---- squads.competition_id ----
--
-- All existing rows backfill to 'wc2026'. New PK / UNIQUE pattern:
-- one squad per (user, competition) instead of one squad per user.
--
-- The (user_id) UNIQUE constraint created in 001 is replaced by a
-- composite (user_id, competition_id) unique. The surrogate `id` PK stays.

ALTER TABLE squads
  ADD COLUMN IF NOT EXISTS competition_id TEXT NOT NULL DEFAULT 'wc2026'
    REFERENCES competitions(id);

-- Drop the old single-column unique if present.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
     WHERE table_name = 'squads'
       AND constraint_name = 'squads_user_id_key'
  ) THEN
    ALTER TABLE squads DROP CONSTRAINT squads_user_id_key;
  END IF;
END $$;

-- Add composite uniqueness. Idempotent via IF NOT EXISTS pattern.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
     WHERE table_name = 'squads'
       AND constraint_name = 'squads_user_competition_unique'
  ) THEN
    ALTER TABLE squads
      ADD CONSTRAINT squads_user_competition_unique
      UNIQUE (user_id, competition_id);
  END IF;
END $$;

-- Helpful index for the hot path: "find this user's squad for this
-- competition". The unique index already satisfies this, but call it
-- out for anyone scanning schema docs.
CREATE INDEX IF NOT EXISTS idx_squads_user_competition
  ON squads (user_id, competition_id);

COMMENT ON COLUMN squads.competition_id IS
  'FK to competitions(id). WC squads are scoped by wc2026; S26/27 adds more.';
