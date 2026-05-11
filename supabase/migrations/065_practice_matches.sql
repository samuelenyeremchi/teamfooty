-- Migration 065: practice_matches — persisted metadata for practice slots
--
-- The practice tournament cron generates 12 matches per slot, writes
-- per-player stats to match_scores, then forgets the match-level
-- metadata. This was fine when the Fixtures > Matches tab was empty
-- by design (pre-WC); now that we want practice matches to surface
-- there as warmup content, we need a queryable place to store the
-- aggregate match info.
--
-- Schema mirrors the MatchFixture type the /fixtures page consumes:
--   id              matches match_scores.match_id (FK target by name,
--                    not enforced because match_scores is the bulky
--                    table and we'd rather keep its writes cheap)
--   slot            0..93, also exposed as matchday on the API
--   round           0..46, just for debugging — slots collapse to
--                    rounds via floor(slot/2)
--   home_code/away  FIFA TLA (BRA, ARG, etc.)
--   home_goals/away the simulated score
--   kickoff_utc     scheduledTimeForSlot(run.started_at, slot)
--   match_date      ISO date in UTC, used by the matches list to
--                    group by day
--
-- The Fixtures > Standings tab is unaffected by practice matches —
-- those compute from real WC '26 group-stage results once they
-- exist, not from the round-robin. Keeping practice and real data
-- in separate tables makes the swap clean on June 11.

CREATE TABLE IF NOT EXISTS practice_matches (
  id TEXT PRIMARY KEY,
  slot INTEGER NOT NULL,
  round INTEGER NOT NULL,
  home_code TEXT NOT NULL,
  away_code TEXT NOT NULL,
  home_goals INTEGER NOT NULL,
  away_goals INTEGER NOT NULL,
  kickoff_utc TIMESTAMPTZ NOT NULL,
  match_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Hot read paths: list by slot (the matchday selector on /fixtures),
-- and order-by kickoff for the "recent" view + standings drift.
CREATE INDEX IF NOT EXISTS idx_practice_matches_slot
  ON practice_matches (slot);
CREATE INDEX IF NOT EXISTS idx_practice_matches_kickoff
  ON practice_matches (kickoff_utc DESC);

-- ---- RLS ----
--
-- Read: public (fixtures page renders for unauthed visitors too).
-- Write: service role only (cron + admin re-seeders).

ALTER TABLE practice_matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "practice_matches_read_public" ON practice_matches;
CREATE POLICY "practice_matches_read_public"
  ON practice_matches FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "practice_matches_service_write" ON practice_matches;
CREATE POLICY "practice_matches_service_write"
  ON practice_matches FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);
