-- Migration 067: tournament_state row for the practice tournament.
--
-- Burn / Combine / Replace in the forge surface key off
-- isBurnMechanicActive() (src/lib/burn.ts) which reads
-- tournament_state. The real WC row is id='wc2026'. We add a second
-- row id='wc2026-practice' so the forge surface can light up during
-- the practice tournament with the practice-specific eliminated /
-- advancing team lists, without touching the real WC state.
--
-- The practice cron (post-MD3 of each practice run) writes to this
-- row:
--   phase           — flips through ro32/ro16/qf/sf/final as the
--                     practice bracket advances
--   eliminated_teams — ISO alpha-2 codes of teams that didn't make
--                     the cut at each stage. Matches the seed's
--                     player.nationalityCode shape (ISO, not FIFA).
--   advancing_teams  — ISO alpha-2 codes of teams still alive,
--                     used by generateBurnRewardCards() to pick
--                     replacement targets.
--
-- Between T1 and T2 the operator resets the DB; the row is
-- re-seeded by this migration on the next apply, or by an admin
-- route that flips phase back to 'pre-start' and clears the lists.
--
-- Apply manually in the Supabase SQL editor. Idempotent.

INSERT INTO tournament_state (id, phase, eliminated_teams, advancing_teams, updated_by)
VALUES ('wc2026-practice', 'pre-start', '[]'::jsonb, '[]'::jsonb, 'migration-067')
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE tournament_state IS
  'One row per tournament. id=''wc2026'' for the real WC, id=''wc2026-practice'' for the pre-WC practice tourney. Phase + eliminated/advancing team codes (ISO alpha-2 matching seed nationalityCode). Source of truth for burn unlock, fee attribution, UI state.';
