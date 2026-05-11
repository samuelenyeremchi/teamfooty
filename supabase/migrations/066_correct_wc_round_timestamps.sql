-- Migration 066: Correct WC '26 competition round kickoff timestamps
--
-- Migration 043 seeded placeholder first_kickoff_at values at
-- 18:00:00+00 (2pm EDT) for MD1..SF and 19:00:00+00 for the Final.
-- Reality: the opening match is Thursday June 11, 2026 at 3pm ET
-- (15:00 EDT = 19:00 UTC) per the FIFA schedule. The matching
-- WORLD_CUP_START constant on the client was off by an hour the same
-- way and is fixed in the same patch.
--
-- This migration shifts MD1..SF placeholders from 18:00 → 19:00 UTC
-- so the picks lock window (= first_kickoff_at - 1h) matches the
-- countdown the rest of the app shows. Per-fixture exact times still
-- need to be set via /api/admin/rounds once FIFA publishes the full
-- bracket, but the round-level placeholders now anchor at the real
-- opening kickoff instead of an arbitrary 14:00 ET.
--
-- Idempotent: WHERE clause matches only rows still at the original
-- 18:00 placeholder, so re-running won't override admin-applied
-- real-fixture times.
--
-- Apply manually in the Supabase SQL editor.

UPDATE competition_rounds
   SET first_kickoff_at = first_kickoff_at + INTERVAL '1 hour',
       lock_at          = lock_at          + INTERVAL '1 hour'
 WHERE is_practice = FALSE
   AND EXTRACT(HOUR FROM first_kickoff_at AT TIME ZONE 'UTC') = 18
   AND first_kickoff_at >= TIMESTAMPTZ '2026-06-11 00:00:00+00'
   AND first_kickoff_at <  TIMESTAMPTZ '2026-07-20 00:00:00+00';
