-- Migration 041: competitions.phase + competition_entries
--
-- Continues the multi-competition bootstrap that 027 started. Three
-- additions, all idempotent:
--
--   1. competitions.phase — enum-style column tracking where the
--      competition is in its lifecycle. The S26/27 fee-routing table
--      reads this to attribute marketplace-fee shares between
--      domestic vs UCL pools (see SPRINT_PLAN.md "S26/27 Season Pool
--      mechanics"). For WC 2026 the phase advances 'group' →
--      'knockouts' → 'complete'.
--
--   2. competition_entries — many-to-many of users × competitions.
--      WC 2026 has implicit entry (every signup gets a wc2026 squad);
--      from S26/27 onward users opt into competitions individually
--      and entries gate which leaderboards / squads are scoped to
--      them. Backfilled with one wc2026 row per existing user.
--
--   3. RLS — users read their own entries; service role writes.
--
-- Apply manually in the Supabase SQL editor.

-- ---------------- competitions.phase ----------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competitions' AND column_name = 'phase'
  ) THEN
    ALTER TABLE competitions
      ADD COLUMN phase TEXT NOT NULL DEFAULT 'pre-start'
      CHECK (phase IN ('pre-start', 'group', 'knockouts', 'complete'));
  END IF;
END $$;

COMMENT ON COLUMN competitions.phase IS
  'Lifecycle stage: pre-start (sign-ups open, no fixtures) | group (group stage) | knockouts (post-group) | complete (paid out). S26/27 fee routing reads this column.';

-- WC 2026 starts in pre-start by default; flip to group once the
-- tournament kicks off. The actual flip happens via the existing
-- /api/admin/set-tournament-phase endpoint on cutover day. We seed
-- here only if the column was just created with the default.
UPDATE competitions
   SET phase = 'pre-start'
 WHERE id = 'wc2026' AND phase IS NULL;

-- ---------------- competition_entries ----------------

CREATE TABLE IF NOT EXISTS competition_entries (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  competition_id TEXT NOT NULL REFERENCES competitions(id),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, competition_id)
);

CREATE INDEX IF NOT EXISTS idx_competition_entries_competition
  ON competition_entries (competition_id);

COMMENT ON TABLE competition_entries IS
  'Users x competitions. WC 2026 is implicit (everyone joined); S26/27 onward, users opt in. Squads + leaderboards scope by competition_id; an entry gates participation.';

-- Backfill: every existing user is implicitly in wc2026 (they signed
-- up during Season Zero, so they got a wc2026 squad). ON CONFLICT
-- keeps the migration safe to re-run.
INSERT INTO competition_entries (user_id, competition_id)
SELECT id, 'wc2026' FROM users
ON CONFLICT (user_id, competition_id) DO NOTHING;

-- RLS
ALTER TABLE competition_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competition_entries_read_own" ON competition_entries;
CREATE POLICY "competition_entries_read_own"
  ON competition_entries FOR SELECT
  TO authenticated
  USING (user_id::text = auth.jwt()->>'sub' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "competition_entries_service_write" ON competition_entries;
CREATE POLICY "competition_entries_service_write"
  ON competition_entries FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);
