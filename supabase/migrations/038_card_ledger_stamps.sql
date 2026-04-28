-- Migration 038: card-as-ledger stamps + match_scores opponent
--
-- Per-card-instance narrative stamps (the TeamFooty signature surfaced on
-- the composite modal's Stats slide as the "This card" block). Until now
-- those values were hash-seeded from card.id at render time; this migration
-- moves them onto persistent columns so the scoring pipeline can write
-- real values from real matchday data.
--
-- Stamps:
--   captained_count       — times this card was the captain when its player
--                           played a scoring fixture
--   captain_bonus_points  — sum of the captain x0.5 bonus accrued by this
--                           instance (so the UI can display "+45 PTS FROM
--                           CAPTAIN BONUS")
--   motm_count            — Man-of-the-Match awards earned during the life
--                           of this card-instance
--   best_round_points     — highest single-fixture points this card has
--                           scored under any owner (NULL pre-tournament)
--   best_round_opponent   — opponent TLA of the best-round fixture
--                           (e.g. "ESP", "BRA"); NULL until best is set
--   qualified_to_knockouts_at — stamped once when the player's nation flips
--                           to a knockout stage AND this card-instance
--                           existed at that moment. Cards minted later
--                           don't get the stamp.
--
-- match_scores additions:
--   opponent_tla, opponent_name — captures the opponent at scoring time so
--   the ledger best_round can record it AND the composite Match Log slide
--   can render real fixtures (replacing hash-seeded MATCH_LOG_OPPONENTS).
--
-- Captain attribution uses the SIMPLE route: at scoring time we read each
-- squad's current captain_card_id rather than maintaining a captain history
-- table. Trade-off: if a user changes captain after a match was scored,
-- only the captain at scoring time gets the stamp. Acceptable for v0; a
-- captain_history table can land in v1 without a schema break.
--
-- Apply manually in the Supabase SQL editor.

-- ---------------- player_cards ledger stamps ----------------

ALTER TABLE player_cards
  ADD COLUMN IF NOT EXISTS captained_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS captain_bonus_points NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS motm_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS best_round_points NUMERIC(8,2),
  ADD COLUMN IF NOT EXISTS best_round_opponent TEXT,
  ADD COLUMN IF NOT EXISTS qualified_to_knockouts_at TIMESTAMPTZ;

COMMENT ON COLUMN player_cards.captained_count IS
  'Times this card-instance was the captain when its player played a scoring fixture (>0 minutes). Increments per scoring pass.';
COMMENT ON COLUMN player_cards.captain_bonus_points IS
  'Sum of the captain x0.5 bonus this instance has earned (points * 0.5 each fixture).';
COMMENT ON COLUMN player_cards.motm_count IS
  'Man-of-the-Match awards earned during the life of this card-instance.';
COMMENT ON COLUMN player_cards.best_round_points IS
  'Best single-fixture points this card-instance has scored. NULL pre-tournament.';
COMMENT ON COLUMN player_cards.best_round_opponent IS
  'Opponent TLA of the best-round fixture (e.g. ESP, BRA). NULL until best_round_points is set.';
COMMENT ON COLUMN player_cards.qualified_to_knockouts_at IS
  'Stamped once when the player nation reaches a knockout stage AND this card existed at that moment. Cards minted later do not get the stamp.';

-- Light indexes — we'll surface "ledger leaders" queries eventually
-- (e.g. "most captained" badges), and these keep that fast without
-- penalising writes (PARTIAL on > 0).
CREATE INDEX IF NOT EXISTS idx_player_cards_motm_count
  ON player_cards(motm_count) WHERE motm_count > 0;
CREATE INDEX IF NOT EXISTS idx_player_cards_captained_count
  ON player_cards(captained_count) WHERE captained_count > 0;

-- ---------------- match_scores opponent ----------------

ALTER TABLE match_scores
  ADD COLUMN IF NOT EXISTS opponent_tla TEXT,
  ADD COLUMN IF NOT EXISTS opponent_name TEXT;

COMMENT ON COLUMN match_scores.opponent_tla IS
  'Opponent nation TLA (3-letter). Powers card-ledger best_round_opponent and the composite Match Log slide.';
COMMENT ON COLUMN match_scores.opponent_name IS
  'Opponent display name (full text). Optional; falls back to opponent_tla in UI.';
