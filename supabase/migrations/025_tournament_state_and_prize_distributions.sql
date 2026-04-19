-- Migration 025: tournament state + prize distributions
--
-- Two tables. Both feed the "operational readiness" surface area that
-- the scoring team / admin needs during the tournament.
--
-- 1. tournament_state — single source of truth for "what phase is the
--    tournament in right now, which teams are eliminated, which advanced?"
--    Consumed by burn mechanic, fee attribution, and UI unlocks. Written
--    by /api/admin/set-tournament-phase when phase flips.
--
-- 2. prize_distributions — one row per user per reward. Queued rewards
--    (packs, Elite cards) that get delivered on next user load. Decouples
--    "compute top N" from "actually send cards" so a bad scoring run can
--    be re-computed before anyone receives anything.
--
-- Apply manually in the Supabase SQL editor.

-- ---- tournament_state ----

CREATE TABLE IF NOT EXISTS tournament_state (
  id TEXT PRIMARY KEY,           -- e.g., 'wc2026'
  phase TEXT NOT NULL DEFAULT 'pre-start'
    CHECK (phase IN ('pre-start', 'group', 'ro32', 'ro16', 'qf', 'sf', 'final', 'complete')),
  eliminated_teams JSONB NOT NULL DEFAULT '[]'::jsonb,
  advancing_teams JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Optional audit fields
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT
);

-- Seed the single row for Season Zero so reads never return NULL.
INSERT INTO tournament_state (id, phase)
VALUES ('wc2026', 'pre-start')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE tournament_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tournament_state_read" ON tournament_state;
CREATE POLICY "tournament_state_read"
  ON tournament_state FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "tournament_state_service_write" ON tournament_state;
CREATE POLICY "tournament_state_service_write"
  ON tournament_state FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

COMMENT ON TABLE tournament_state IS
  'One row per tournament. Phase + eliminated/advancing team codes. Source of truth for burn unlock, fee attribution, UI state.';

-- ---- prize_distributions ----

CREATE TABLE IF NOT EXISTS prize_distributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id TEXT NOT NULL REFERENCES tournament_state(id),
  phase TEXT NOT NULL CHECK (phase IN ('group', 'final')),
  rank INT NOT NULL,                -- leaderboard position at the time of distribution
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_type TEXT NOT NULL CHECK (reward_type IN ('pack', 'elite_card', 'elite_bundle')),
  reward_ref TEXT,                  -- pack type identifier, player ID for elite_card, etc.
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'delivered', 'cancelled')),
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_prize_distributions_user_status
  ON prize_distributions (user_id, status);

CREATE INDEX IF NOT EXISTS idx_prize_distributions_tournament_phase
  ON prize_distributions (tournament_id, phase, rank);

ALTER TABLE prize_distributions ENABLE ROW LEVEL SECURITY;

-- Users can read their own queued/delivered rewards.
DROP POLICY IF EXISTS "prize_distributions_own_read" ON prize_distributions;
CREATE POLICY "prize_distributions_own_read"
  ON prize_distributions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Only service role writes (admin flow + delivery worker).
DROP POLICY IF EXISTS "prize_distributions_service_write" ON prize_distributions;
CREATE POLICY "prize_distributions_service_write"
  ON prize_distributions FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

COMMENT ON TABLE prize_distributions IS
  'Queued Season Zero rewards. status=queued until the delivery worker mints the reward card/pack to the user.';
