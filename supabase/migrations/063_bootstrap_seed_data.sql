-- Migration 063: bootstrap practice-mode seed data
--
-- Goal: dashboard rails (Wunderkinds, In Form This Week, Top Rated,
-- Hot News) populate immediately on prod launch, before real users
-- have generated organic content. Two writes:
--
--   1. Insert 30 bot manager rows into `users` with realistic
--      weighted_score / total_points / group_stage_points values.
--      `/api/managers/top` filters on weighted_score > 0 and ranks
--      by that field, so this alone makes Wunderkinds render with
--      data on first visit.
--
--   2. Backdate the active practice_runs.started_at by 3 days so
--      the next cron tick sees slots 0..5 (3 days × 2 slots/day)
--      all past-due and advances them in one pass. Each slot writes
--      ~250 match_scores rows; In Form / Top Rated / Hot News all
--      read from match_scores aggregates, so this gives every player
--      stat-leader rail something to show within minutes.
--
-- Idempotent: bot rows use stable IDs ("seed-bot-NN") and ON CONFLICT
-- DO NOTHING. Backdate UPDATE is safe to re-run (sets started_at to
-- now() - 3d each time, which is fine since cron tracks watermark).
--
-- These bots will naturally get displaced as real users sign up and
-- earn higher weighted_scores. They don't have squad picks +
-- competition_picks rows, so they don't show up on competition-
-- specific leaderboards — only on the global Wunderkinds rail.
--
-- Apply manually in the Supabase SQL editor.

-- ---------------- Seed bot managers ----------------

INSERT INTO users (id, privy_id, display_name, is_bot, has_claimed_pack,
                   total_points, group_stage_points, knockout_points, weighted_score,
                   created_at, updated_at)
VALUES
  (gen_random_uuid(), 'seed-bot-01', 'GegenPress',         TRUE, TRUE, 412.5, 412.5, 0, 144.4, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-02', 'TikiTakaThomas',     TRUE, TRUE, 398.2, 398.2, 0, 139.4, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-03', 'CatenaccioKid',      TRUE, TRUE, 387.0, 387.0, 0, 135.4, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-04', 'NumberNine',         TRUE, TRUE, 376.1, 376.1, 0, 131.6, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-05', 'WingbackWilson',     TRUE, TRUE, 364.7, 364.7, 0, 127.6, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-06', 'BoxToBox',           TRUE, TRUE, 351.2, 351.2, 0, 122.9, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-07', 'CleanSheetClub',     TRUE, TRUE, 342.6, 342.6, 0, 119.9, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-08', 'HighPress',          TRUE, TRUE, 331.8, 331.8, 0, 116.1, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-09', 'TheLineup',          TRUE, TRUE, 318.4, 318.4, 0, 111.4, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-10', 'FalseNine',          TRUE, TRUE, 304.9, 304.9, 0, 106.7, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-11', 'TouchlineTactics',   TRUE, TRUE, 292.3, 292.3, 0, 102.3, NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-12', 'GhostHand',          TRUE, TRUE, 281.0, 281.0, 0, 98.4,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-13', 'PivoteSupreme',      TRUE, TRUE, 268.5, 268.5, 0, 94.0,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-14', 'WingerOnLoan',       TRUE, TRUE, 256.7, 256.7, 0, 89.8,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-15', 'BergkampBoy',        TRUE, TRUE, 245.1, 245.1, 0, 85.8,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-16', 'TheTrequartista',    TRUE, TRUE, 232.4, 232.4, 0, 81.3,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-17', 'PoacherPlanet',      TRUE, TRUE, 220.8, 220.8, 0, 77.3,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-18', 'DerbyDayDan',        TRUE, TRUE, 208.5, 208.5, 0, 73.0,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-19', 'StoppageTime',       TRUE, TRUE, 197.2, 197.2, 0, 69.0,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-20', 'XGOverlord',         TRUE, TRUE, 184.6, 184.6, 0, 64.6,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-21', 'FreeKickFiend',      TRUE, TRUE, 172.0, 172.0, 0, 60.2,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-22', 'ParkTheBus',         TRUE, TRUE, 159.4, 159.4, 0, 55.8,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-23', 'OffsideObsessed',    TRUE, TRUE, 147.8, 147.8, 0, 51.7,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-24', 'TouchlineGenius',    TRUE, TRUE, 135.5, 135.5, 0, 47.4,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-25', 'DimitarsAir',        TRUE, TRUE, 123.1, 123.1, 0, 43.1,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-26', 'CaptainArmband',     TRUE, TRUE, 110.7, 110.7, 0, 38.7,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-27', 'TheManager',         TRUE, TRUE, 98.2,  98.2,  0, 34.4,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-28', 'FormGuide',          TRUE, TRUE, 85.4,  85.4,  0, 29.9,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-29', 'PoolBoy',            TRUE, TRUE, 72.8,  72.8,  0, 25.5,  NOW() - INTERVAL '3 days', NOW()),
  (gen_random_uuid(), 'seed-bot-30', 'TacticalTinker',     TRUE, TRUE, 60.1,  60.1,  0, 21.0,  NOW() - INTERVAL '3 days', NOW())
ON CONFLICT (privy_id) DO NOTHING;

-- ---------------- Backdate practice run ----------------

UPDATE practice_runs
   SET started_at = NOW() - INTERVAL '3 days'
 WHERE is_active = TRUE
   AND label = 'Pre-WC 2026 Practice (continuous)';
