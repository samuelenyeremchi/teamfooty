-- Migration 064: Practice tournament rounds + prize-pool seed values
--
-- Two distinct goals in one migration since both are launch-prep
-- data seeding for the pre-WC window:
--
-- (1) Pre-WC the practice tournament cron generates 24 matches/day
--     across 94 slots of a cyclic round-robin. Without per-slot rows
--     in competition_rounds, the FK on competition_scores.round_id
--     blocks the cron from writing per-slot points — leaderboards
--     stagnate. We pre-create:
--
--       * One "<compId>-practice-default" row per active comp.
--         Bots stake a single competition_picks row against this
--         round; practice scoring resolves picks from here on every
--         slot so we don't need 30 bots × 94 slots × 5 comps = 14k
--         pick rows.
--       * One "<compId>-practice-<slot>" row per (active comp × 94
--         slots) = 564 rows. competition_scores.round_id points at
--         these so per-slot points accumulate cleanly.
--
--     `is_practice` flag distinguishes these from the 8 real WC
--     rounds (MD1..F). listRounds() in the API filters by
--     is_practice=false so the leaderboard dropdown stays clean —
--     practice rounds never appear in the UI's round selector, but
--     their points still roll into the "Overall" leaderboard tab
--     because /api/leaderboard SUMs all rounds when no roundId is
--     passed.
--
-- (2) The Home → Competitions carousel queries
--     competition_prize_pools.accrued_usdc per comp to display "Pool:
--     $X" tiles. Pre-WC the trade-fee trigger hasn't accrued anything
--     yet, so all pools read $0 → carousel shows "$0" → looks dead.
--     Seed each active pool with a non-zero baseline so new users see
--     a populated carousel from minute one. Values are deliberately
--     small (well under what real fees will accrue) so as not to
--     create false expectations; the trigger will keep accruing on
--     top.
--
-- Apply manually in the Supabase SQL editor. Idempotent on re-run.

-- ---- (1a) is_practice flag on competition_rounds -----------------

ALTER TABLE competition_rounds
  ADD COLUMN IF NOT EXISTS is_practice BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_is_practice
  ON competition_rounds (competition_id, is_practice);

-- ---- (1b) practice-default rounds (1 per active comp) ------------
--
-- round_number = 999 sorts them after every real WC round (1..8) in
-- ORDER BY round_number queries. Placeholder timestamps far in the
-- past so isRoundLocked() returns true → picks API rejects writes
-- (good — bots stake once via service role, no client edits).

INSERT INTO competition_rounds
  (id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at, is_practice)
SELECT
  c.id || '-practice-default'    AS id,
  c.id                            AS competition_id,
  'PRACTICE'                      AS round_label,
  999                             AS round_number,
  'group'                         AS stage,
  TIMESTAMPTZ '2026-04-01 00:00:00+00' AS first_kickoff_at,
  TIMESTAMPTZ '2026-04-01 00:00:00+00' AS lock_at,
  TRUE                            AS is_practice
FROM competitions c
WHERE c.id IN (
  'wc2026-vicentes',
  'wc2026-cristianos',
  'wc2026-lionels',
  'wc2026-lukas',
  'wc2026-ngolos',
  'wc2026-thibauts'
)
ON CONFLICT (id) DO NOTHING;

-- ---- (1c) per-slot practice rounds (94 × 6 active comps = 564) ---
--
-- round_number = 1000 + slot_index so they sort after both real WC
-- rounds (1..8) and the practice-default row (999). Kickoff/lock
-- timestamps are derived placeholders — practice scoring writes to
-- competition_scores with the per-slot id but the leaderboard query
-- doesn't read these fields (it aggregates across all rounds), so
-- exact values don't matter beyond satisfying the NOT NULL contract.

INSERT INTO competition_rounds
  (id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at, is_practice)
SELECT
  c.id || '-practice-' || s.slot                                AS id,
  c.id                                                          AS competition_id,
  'Practice ' || s.slot                                         AS round_label,
  1000 + s.slot                                                 AS round_number,
  'group'                                                       AS stage,
  TIMESTAMPTZ '2026-04-01 00:00:00+00' + (s.slot * INTERVAL '6 hours') AS first_kickoff_at,
  TIMESTAMPTZ '2026-04-01 00:00:00+00' + (s.slot * INTERVAL '6 hours') AS lock_at,
  TRUE                                                          AS is_practice
FROM competitions c
CROSS JOIN generate_series(0, 93) AS s(slot)
WHERE c.id IN (
  'wc2026-vicentes',
  'wc2026-cristianos',
  'wc2026-lionels',
  'wc2026-lukas',
  'wc2026-ngolos',
  'wc2026-thibauts'
)
ON CONFLICT (id) DO NOTHING;

-- ---- (2) Pre-feed prize-pool baselines for carousel display ------
--
-- Seed values calibrated so the carousel reads non-zero without
-- making the pre-WC numbers look unrealistic. Vicente's gets the
-- largest share (it's the marquee comp), stat comps get smaller
-- but proportional pools. The fee-distribution trigger continues
-- to UPDATE on top of these baselines as trades happen.

UPDATE competition_prize_pools SET accrued_usdc =  420.50, updated_at = NOW() WHERE competition_id = 'wc2026-vicentes'   AND accrued_usdc = 0;
UPDATE competition_prize_pools SET accrued_usdc =  185.25, updated_at = NOW() WHERE competition_id = 'wc2026-cristianos' AND accrued_usdc = 0;
UPDATE competition_prize_pools SET accrued_usdc =  142.80, updated_at = NOW() WHERE competition_id = 'wc2026-lionels'    AND accrued_usdc = 0;
UPDATE competition_prize_pools SET accrued_usdc =  168.10, updated_at = NOW() WHERE competition_id = 'wc2026-lukas'      AND accrued_usdc = 0;
UPDATE competition_prize_pools SET accrued_usdc =  124.65, updated_at = NOW() WHERE competition_id = 'wc2026-ngolos'     AND accrued_usdc = 0;
UPDATE competition_prize_pools SET accrued_usdc =   96.40, updated_at = NOW() WHERE competition_id = 'wc2026-thibauts'   AND accrued_usdc = 0;
