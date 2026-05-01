-- Migration 043: competition_rounds — per-comp, per-round metadata
--
-- A "round" is a unit of submission: users lock in their picks, the
-- round plays out across one or more fixtures, the scoring pipeline
-- writes per-user scores, then the next round opens. WC has 8 rounds
-- per active competition: MD1, MD2, MD3 (group), R32, R16, QF, SF, F.
--
-- All competitions share the same round cadence — Vicente's MD1 locks
-- at the same time as Cristiano's MD1, because both lock 1h before the
-- first fixture of that matchday. So lock_at and first_kickoff_at are
-- duplicated across the 6 active comps for the same round_label.
--
-- Schema design notes:
--   * `id` is the row PK and the FK target for competition_picks /
--     competition_scores. Composite would work but a single text id
--     keeps queries readable.
--   * `lock_at` is the wall clock at which picks freeze. Computed as
--     first_kickoff_at - 1h.
--   * `first_kickoff_at` is the wall clock of the round's first match.
--     Set to placeholders here (the actual schedule lands when FIFA
--     publishes the bracket; admin updates via /api/admin/rounds).
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS competition_rounds (
  id TEXT PRIMARY KEY,                          -- e.g. 'wc2026-vicentes-md1'
  competition_id TEXT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  round_label TEXT NOT NULL,                    -- 'MD1', 'MD2', 'MD3', 'R32', 'R16', 'QF', 'SF', 'F'
  round_number INTEGER NOT NULL,                -- 1..8 monotonic across the tournament
  stage TEXT NOT NULL CHECK (stage IN ('group', 'knockout')),
  first_kickoff_at TIMESTAMPTZ NOT NULL,
  lock_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_competition_rounds_competition
  ON competition_rounds (competition_id, round_number);

CREATE INDEX IF NOT EXISTS idx_competition_rounds_lock_at
  ON competition_rounds (lock_at);

COMMENT ON TABLE competition_rounds IS
  'Per-comp round metadata. Lock cadence + scoring window. WC has 8 rounds per active comp.';
COMMENT ON COLUMN competition_rounds.lock_at IS
  'Wall clock at which picks for this round freeze. = first_kickoff_at - 1h.';
COMMENT ON COLUMN competition_rounds.first_kickoff_at IS
  'Wall clock of the round''s first fixture. Updated when FIFA publishes the bracket.';

-- ---- Seed: 8 rounds × 6 active competitions = 48 rows ----
--
-- Placeholder lock + kickoff timestamps. Group stage matchdays are
-- spaced ~4 days apart starting June 11. KO rounds run roughly every
-- 3-4 days from June 27 to July 19 (final).
--
-- Real fixture timestamps come in via:
--   - Admin endpoint /api/admin/rounds (manual update)
--   - Optional: API-Football fixture sync once the paid tier is wired
--
-- Until then, these placeholders are good enough for: schema validation,
-- pipeline development, fixture-mock generation, and UI affordances
-- (countdown timers, lock chip rendering). The actual lock_at values
-- will be overwritten before WC kickoff.

INSERT INTO competition_rounds (id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at)
SELECT
  c.id || '-' || r.label_lower AS id,
  c.id AS competition_id,
  r.label AS round_label,
  r.round_number,
  r.stage,
  r.first_kickoff_at,
  r.first_kickoff_at - INTERVAL '1 hour' AS lock_at
FROM competitions c
CROSS JOIN (
  VALUES
    ('MD1', 'md1', 1, 'group',    TIMESTAMPTZ '2026-06-11 18:00:00+00'),
    ('MD2', 'md2', 2, 'group',    TIMESTAMPTZ '2026-06-15 18:00:00+00'),
    ('MD3', 'md3', 3, 'group',    TIMESTAMPTZ '2026-06-19 18:00:00+00'),
    ('R32', 'r32', 4, 'knockout', TIMESTAMPTZ '2026-06-27 18:00:00+00'),
    ('R16', 'r16', 5, 'knockout', TIMESTAMPTZ '2026-07-03 18:00:00+00'),
    ('QF',  'qf',  6, 'knockout', TIMESTAMPTZ '2026-07-09 18:00:00+00'),
    ('SF',  'sf',  7, 'knockout', TIMESTAMPTZ '2026-07-14 18:00:00+00'),
    ('F',   'f',   8, 'knockout', TIMESTAMPTZ '2026-07-19 19:00:00+00')
) AS r(label, label_lower, round_number, stage, first_kickoff_at)
WHERE c.id IN (
  'wc2026-vicentes',
  'wc2026-cristianos',
  'wc2026-lionels',
  'wc2026-lukas',
  'wc2026-ngolos',
  'wc2026-thibauts'
)
ON CONFLICT (id) DO NOTHING;

-- ---- RLS ----
--
-- Read: any authenticated/anon user (round metadata is public — countdowns
-- need to render before login).
-- Write: service role only.

ALTER TABLE competition_rounds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competition_rounds_read" ON competition_rounds;
CREATE POLICY "competition_rounds_read"
  ON competition_rounds FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "competition_rounds_service_write" ON competition_rounds;
CREATE POLICY "competition_rounds_service_write"
  ON competition_rounds FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);
