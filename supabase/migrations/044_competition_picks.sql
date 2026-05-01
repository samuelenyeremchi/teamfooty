-- Migration 044: competition_picks — per-user, per-comp, per-round picks
--
-- The submission ledger. One row per pick (per starter or bench slot).
-- For Vicente's: 8 starters + 3 bench = 11 rows per user per round.
-- For most stat comps: 3 starters + 2 bench = 5 rows per user per round.
-- For Thibaut's: 2 starters + 1 bench = 3 rows per user per round.
--
-- Total rows per active user per round = 11 (Vicente's) + 5 × 4 + 3 = 34.
-- Across 8 WC rounds = 272 rows per user. Across 50k users = 13.6M rows.
-- Indexes are tuned for the hot read path: "fetch this user's picks
-- for this comp + round" and "fetch all picks of this round at lock
-- for the scoring pipeline."
--
-- Slot semantics:
--   * Vicente's: position_slot ∈ {gk, def1, def2, def3, mid1, mid2,
--     mid3, fwd1} for starters, {bench_1, bench_2, bench_3} for bench.
--     Mirrors the existing squads schema slot keys.
--   * Stat comps: position_slot ∈ {pick_1, pick_2, pick_3} for starters,
--     {bench_1, bench_2} for bench. Slot order conveys the user's
--     preference (no functional ordering — all picks count equally).
--   * Thibaut's: position_slot ∈ {pick_1, pick_2} starters,
--     {bench_1} bench.
--
-- The (user_id, competition_id, round_id, position_slot) unique
-- constraint prevents two picks for the same slot. Updates use
-- INSERT ... ON CONFLICT DO UPDATE (PUT semantics on the picks API).
--
-- is_captain: only set on Vicente's. Stat comps captain-free.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS competition_picks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  competition_id TEXT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  round_id TEXT NOT NULL REFERENCES competition_rounds(id) ON DELETE CASCADE,
  position_slot TEXT NOT NULL,                         -- e.g. 'gk', 'pick_1', 'bench_1'
  card_id UUID NOT NULL REFERENCES player_cards(id),
  is_bench BOOLEAN NOT NULL DEFAULT false,
  bench_order INTEGER,                                  -- 1, 2, 3 for bench slots; NULL for starters
  is_captain BOOLEAN NOT NULL DEFAULT false,            -- Only set on Vicente's
  is_pre_filled BOOLEAN NOT NULL DEFAULT false,         -- True if heuristic picked it; flips false on user edit
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One pick per (user, comp, round, slot). Composite uniqueness
-- enforces the slot-shape per comp at the API layer (the API rejects
-- 'gk' for Cristiano's, etc. — schema doesn't enforce slot vocab).
CREATE UNIQUE INDEX IF NOT EXISTS idx_competition_picks_unique_slot
  ON competition_picks (user_id, competition_id, round_id, position_slot);

-- Hot read path: fetch all picks for a user + comp + round (Team page,
-- Pick API GET).
CREATE INDEX IF NOT EXISTS idx_competition_picks_user_comp_round
  ON competition_picks (user_id, competition_id, round_id);

-- Pipeline read path: fetch all picks for a round at lock (scoring
-- pipeline reads this to know who picked what). Filter by
-- competition_id at query time.
CREATE INDEX IF NOT EXISTS idx_competition_picks_round
  ON competition_picks (round_id);

-- Card-side: "which picks reference this card?" Useful for marketplace
-- transfer events (when a card sells, picks pointing to it stay valid
-- — past picks frozen at round-lock — but new picks need swapping).
CREATE INDEX IF NOT EXISTS idx_competition_picks_card
  ON competition_picks (card_id);

-- Captain validation per round (Vicente's): there can be at most one
-- captain per (user, competition, round). Enforce with a partial index.
CREATE UNIQUE INDEX IF NOT EXISTS idx_competition_picks_one_captain
  ON competition_picks (user_id, competition_id, round_id)
  WHERE is_captain = true;

COMMENT ON TABLE competition_picks IS
  'Per-user, per-comp, per-round pick ledger. Frozen at round.lock_at — the API rejects writes after lock.';
COMMENT ON COLUMN competition_picks.position_slot IS
  'Slot identifier — vocab varies per comp (gk/def1/.../bench_3 for Vicente''s; pick_1/pick_2/pick_3/bench_1/bench_2 for stat comps).';
COMMENT ON COLUMN competition_picks.is_pre_filled IS
  'True when the heuristic populated this slot at pack-open. Flips false the moment the user manually edits the slot.';

-- ---- updated_at trigger ----

CREATE OR REPLACE FUNCTION competition_picks_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS competition_picks_updated_at ON competition_picks;
CREATE TRIGGER competition_picks_updated_at
  BEFORE UPDATE ON competition_picks
  FOR EACH ROW EXECUTE FUNCTION competition_picks_set_updated_at();

-- ---- RLS ----
--
-- Pattern:
--   * service_role  ALL    → API has full access
--   * authenticated SELECT → users read their own picks only
--   * authenticated INSERT/UPDATE/DELETE → users mutate their own picks
--     only (the API additionally gates by round.lock_at < now()).
--
-- The lock_at gate is enforced at the API layer not the DB. The DB
-- doesn't reject writes after lock — the API does. This keeps the
-- policy simple and lets admin tools do post-lock corrections via
-- the service role if needed.

ALTER TABLE competition_picks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competition_picks_service_all" ON competition_picks;
CREATE POLICY "competition_picks_service_all"
  ON competition_picks FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "competition_picks_read_own" ON competition_picks;
CREATE POLICY "competition_picks_read_own"
  ON competition_picks FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM users u
       WHERE u.id = competition_picks.user_id
         AND u.privy_id = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "competition_picks_write_own" ON competition_picks;
CREATE POLICY "competition_picks_write_own"
  ON competition_picks FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM users u
       WHERE u.id = competition_picks.user_id
         AND u.privy_id = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "competition_picks_update_own" ON competition_picks;
CREATE POLICY "competition_picks_update_own"
  ON competition_picks FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM users u
       WHERE u.id = competition_picks.user_id
         AND u.privy_id = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "competition_picks_delete_own" ON competition_picks;
CREATE POLICY "competition_picks_delete_own"
  ON competition_picks FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM users u
       WHERE u.id = competition_picks.user_id
         AND u.privy_id = auth.uid()::text
    )
  );
