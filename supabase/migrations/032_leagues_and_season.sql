-- Migration 032: private-league primitives + season-bound cards
--
-- Day 8 of the WC 2026 sprint. This is a "non-slip" migration — the UX for
-- private leagues lands post-sprint, but the schema must be right now so
-- the S26/27 launch is a data-only migration rather than a restructure.
--
-- Two league modes, locked at creation:
--   * casual — barter-only; no money moves
--   * open   — cash trades allowed (via MockUSDC on Base Sepolia)
--
-- League cards live ENTIRELY off-chain (Supabase only). Main-collection
-- `player_cards` (on-chain ERC-1155) and `league_cards` share NO code path;
-- the boundary is enforced by separate tables and a comment on each.
--
-- Apply manually in the Supabase SQL editor.

-- =============================================================
-- 1. leagues
-- =============================================================
CREATE TABLE IF NOT EXISTS leagues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season_id TEXT NOT NULL DEFAULT 'wc2026',
  mode TEXT NOT NULL CHECK (mode IN ('casual', 'open')) DEFAULT 'casual',
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  invite_code TEXT UNIQUE NOT NULL
    DEFAULT substr(md5(gen_random_uuid()::text), 1, 10),
  max_members INTEGER NOT NULL DEFAULT 20 CHECK (max_members BETWEEN 2 AND 500),
  -- Freeform payout schedule: { "places": [{ "rank": 1, "share": 0.5 }, ...] }
  -- UX reads this at settlement time; schema stays flexible through S26/27.
  payout_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leagues_created_by ON leagues (created_by);
CREATE INDEX IF NOT EXISTS idx_leagues_season ON leagues (season_id);

COMMENT ON TABLE leagues IS
  'Private leagues. Mode is locked at creation — casual = barter only, open = cash + barter.';
COMMENT ON COLUMN leagues.mode IS
  'casual | open. Casual leagues reject cash trades at the API layer.';
COMMENT ON COLUMN leagues.invite_code IS
  'Short opaque join code. Surfaced in UI as the invite link.';

-- =============================================================
-- 2. league_members
-- =============================================================
CREATE TABLE IF NOT EXISTS league_members (
  league_id UUID NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')) DEFAULT 'member',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (league_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_league_members_user ON league_members (user_id);

COMMENT ON TABLE league_members IS
  'Membership roll. One row per user per league. `owner` has exactly one row per league (enforced at API layer).';

-- =============================================================
-- 3. league_invites
-- =============================================================
-- One row per invite-token issued. Separate from leagues.invite_code so
-- owners can hand out time-bounded single-use invites without rotating
-- the league's canonical join code.
CREATE TABLE IF NOT EXISTS league_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id UUID NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL
    DEFAULT substr(md5(gen_random_uuid()::text), 1, 10),
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  used_at TIMESTAMPTZ,
  used_by UUID REFERENCES users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_league_invites_league ON league_invites (league_id);
CREATE INDEX IF NOT EXISTS idx_league_invites_code ON league_invites (code) WHERE used_at IS NULL;

-- =============================================================
-- 4. league_cards
--
-- OFF-CHAIN ONLY. League cards are pure Supabase rows. They share NO
-- storage, minting, or transfer code with main-collection `player_cards`
-- (which are ERC-1155 tokens on Base Sepolia). A card on `player_cards`
-- cannot be "brought into" a league — leagues mint their own supply.
--
-- This is deliberate: league economies are isolated, per-season, and
-- cheaper to iterate without an audited contract. Keep the boundary tight.
-- =============================================================
CREATE TABLE IF NOT EXISTS league_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id UUID NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,
  rank TEXT NOT NULL,
  mint_number INTEGER NOT NULL,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_listed BOOLEAN NOT NULL DEFAULT FALSE,
  list_price NUMERIC(10, 2),
  source TEXT NOT NULL CHECK (source IN ('pack', 'barter', 'cash_trade')) DEFAULT 'pack'
);

-- One copy of (league, player, mint_number) — prevents accidental duplicates
-- during seed/backfill.
CREATE UNIQUE INDEX IF NOT EXISTS idx_league_cards_unique
  ON league_cards (league_id, player_id, mint_number);

CREATE INDEX IF NOT EXISTS idx_league_cards_owner ON league_cards (owner_id);
CREATE INDEX IF NOT EXISTS idx_league_cards_league ON league_cards (league_id);
CREATE INDEX IF NOT EXISTS idx_league_cards_listed
  ON league_cards (league_id, is_listed) WHERE is_listed = TRUE;

COMMENT ON TABLE league_cards IS
  'OFF-CHAIN league-bound cards. NO shared code path with player_cards (on-chain). League supplies are independent, per-season, Supabase-only.';

-- Mirror the boundary note on player_cards so anyone inspecting the
-- on-chain side sees it too.
COMMENT ON TABLE player_cards IS
  'Main-collection cards. ERC-1155 on Base Sepolia (via token_id). Completely separate code path from league_cards — they are not convertible either direction.';

-- =============================================================
-- 5. league_trades
--
-- Records every settled barter and (in Open-mode leagues) every cash
-- trade. Cash trades in Open-mode reference an on-chain MockUSDC transfer
-- via `onchain_tx_hash`; the card flip itself stays DB-only.
-- =============================================================
CREATE TABLE IF NOT EXISTS league_trades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id UUID NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  card_id UUID NOT NULL REFERENCES league_cards(id) ON DELETE CASCADE,
  from_user UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('barter', 'cash')),
  amount_usdc NUMERIC(10, 2),
  onchain_tx_hash TEXT,
  settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_league_trades_league ON league_trades (league_id, settled_at DESC);
CREATE INDEX IF NOT EXISTS idx_league_trades_card ON league_trades (card_id);

-- Cash trades must carry both an amount and a tx hash; barters must carry
-- neither. Pushes "right data for the type" into the schema.
ALTER TABLE league_trades
  DROP CONSTRAINT IF EXISTS league_trades_type_payload_ck;
ALTER TABLE league_trades
  ADD CONSTRAINT league_trades_type_payload_ck
  CHECK (
    (type = 'cash'    AND amount_usdc IS NOT NULL AND onchain_tx_hash IS NOT NULL)
    OR
    (type = 'barter'  AND amount_usdc IS NULL     AND onchain_tx_hash IS NULL)
  );

-- =============================================================
-- 6. RLS — members-only reads, owner-only writes on league settings
-- =============================================================
-- The app currently talks to the DB via the service role, which bypasses
-- RLS. These policies are a defense-in-depth layer for when the client
-- eventually reads league data directly.
--
-- Pattern:
--   * service_role  ALL           → server-side API has full access
--   * authenticated SELECT        → members see their own league's rows
--   * nothing else

ALTER TABLE leagues ENABLE ROW LEVEL SECURITY;
ALTER TABLE league_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE league_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE league_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE league_trades ENABLE ROW LEVEL SECURITY;

-- service_role bypass (catch-all for API routes)
DROP POLICY IF EXISTS "leagues_service_all" ON leagues;
CREATE POLICY "leagues_service_all" ON leagues FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "league_members_service_all" ON league_members;
CREATE POLICY "league_members_service_all" ON league_members FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "league_invites_service_all" ON league_invites;
CREATE POLICY "league_invites_service_all" ON league_invites FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "league_cards_service_all" ON league_cards;
CREATE POLICY "league_cards_service_all" ON league_cards FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "league_trades_service_all" ON league_trades;
CREATE POLICY "league_trades_service_all" ON league_trades FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Helper: map a Privy-authed client to their users.id. Kept inline as a
-- subquery so anyone reading the policy sees the join explicitly.
-- Members-only SELECT on each table. Non-members get zero rows.

DROP POLICY IF EXISTS "leagues_read_members" ON leagues;
CREATE POLICY "leagues_read_members"
  ON leagues FOR SELECT TO authenticated
  USING (
    is_public = TRUE
    OR EXISTS (
      SELECT 1 FROM league_members lm
       JOIN users u ON u.id = lm.user_id
       WHERE lm.league_id = leagues.id
         AND u.privy_id = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "league_members_read_self" ON league_members;
CREATE POLICY "league_members_read_self"
  ON league_members FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM league_members me
       JOIN users u ON u.id = me.user_id
       WHERE me.league_id = league_members.league_id
         AND u.privy_id = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "league_invites_read_members" ON league_invites;
CREATE POLICY "league_invites_read_members"
  ON league_invites FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM league_members lm
       JOIN users u ON u.id = lm.user_id
       WHERE lm.league_id = league_invites.league_id
         AND u.privy_id = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "league_cards_read_members" ON league_cards;
CREATE POLICY "league_cards_read_members"
  ON league_cards FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM league_members lm
       JOIN users u ON u.id = lm.user_id
       WHERE lm.league_id = league_cards.league_id
         AND u.privy_id = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "league_trades_read_members" ON league_trades;
CREATE POLICY "league_trades_read_members"
  ON league_trades FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM league_members lm
       JOIN users u ON u.id = lm.user_id
       WHERE lm.league_id = league_trades.league_id
         AND u.privy_id = auth.uid()::text
    )
  );

-- =============================================================
-- 7. player_cards.season_id — season-bound cards
--
-- Non-slip: if we ship post-WC without this, a migration to attach
-- season_id to existing rows under active scoring would be painful.
-- Backfill all existing cards to 'wc2026' now.
-- =============================================================
ALTER TABLE player_cards
  ADD COLUMN IF NOT EXISTS season_id TEXT NOT NULL DEFAULT 'wc2026';

CREATE INDEX IF NOT EXISTS idx_player_cards_season ON player_cards (season_id);

COMMENT ON COLUMN player_cards.season_id IS
  'Bound season for this card. WC = wc2026. Post-WC: non-persistent players carry-over via burn-only same-class exchange (see SPRINT_PLAN).';
