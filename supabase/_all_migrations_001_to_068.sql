-- =============================================================================
-- ONE-SHOT WIPE + REPLAY — applies the full migration chain 001..068
-- against a clean public schema.
--
-- Use this when the DB state has drifted (e.g. partial migrations from a
-- prior branch's work). The DROP SCHEMA at the top nukes every user table
-- in the public schema — Supabase's auth.* and storage.* schemas survive.
--
-- Paste the entire file into the Supabase SQL editor of the TARGET PROJECT
-- (verify the project id matches Vercel's NEXT_PUBLIC_SUPABASE_URL before
-- running) and click Run. Idempotent on re-run.
--
-- Pre-launch use only — any existing public.* data is destroyed.
-- =============================================================================

DROP SCHEMA public CASCADE;
CREATE SCHEMA public;

-- Schema-level grants. DROP SCHEMA wiped both schema-level and
-- table-level privileges; we restore the schema ones here and the
-- default privileges below so every CREATE TABLE in the migrations
-- that follow auto-grants access to Supabase's three runtime roles.
-- Without this, service_role can't even SELECT on the tables the
-- migrations create — every API route then 500s with "permission
-- denied for table X" even though my code uses the service client.
GRANT ALL ON SCHEMA public TO postgres;
GRANT ALL ON SCHEMA public TO anon;
GRANT ALL ON SCHEMA public TO authenticated;
GRANT ALL ON SCHEMA public TO service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Default privileges — apply to every table/sequence/function
-- created after this statement runs (i.e. by the migrations below).
-- Granting ALL doesn't bypass RLS; it just lets the role attempt
-- operations. RLS policies on each table filter what's actually
-- allowed per row.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- The 68 migrations follow, concatenated in numeric order.
-- -----------------------------------------------------------------------------
-- TeamFooty: World Cup 2026 — Initial Database Schema
-- Run this in Supabase SQL Editor or via CLI

-- ============================================
-- USERS
-- ============================================
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  privy_id TEXT UNIQUE NOT NULL,
  wallet_address TEXT UNIQUE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  has_claimed_pack BOOLEAN DEFAULT FALSE,
  total_points NUMERIC(10,1) DEFAULT 0,
  group_stage_points NUMERIC(10,1) DEFAULT 0,
  knockout_points NUMERIC(10,1) DEFAULT 0,
  weighted_score NUMERIC(10,1) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_users_privy_id ON users(privy_id);
CREATE INDEX idx_users_weighted_score ON users(weighted_score DESC);
CREATE INDEX idx_users_wallet ON users(wallet_address);

-- ============================================
-- PLAYER CARDS (user's card collection)
-- ============================================
CREATE TABLE player_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id TEXT NOT NULL,           -- references static player data (e.g., "e-fwd-1")
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mint_number INTEGER NOT NULL,
  is_listed BOOLEAN DEFAULT FALSE,
  list_price NUMERIC(10,2),
  acquired_at TIMESTAMPTZ DEFAULT NOW(),
  token_id BIGINT                    -- on-chain ERC-1155 token ID (null until minted)
);

CREATE INDEX idx_cards_owner ON player_cards(owner_id);
CREATE INDEX idx_cards_player ON player_cards(player_id);
CREATE INDEX idx_cards_listed ON player_cards(is_listed) WHERE is_listed = TRUE;

-- Max 22 cards per user (enforced at app level + this constraint)
CREATE OR REPLACE FUNCTION check_max_cards()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM player_cards WHERE owner_id = NEW.owner_id) >= 22 THEN
    RAISE EXCEPTION 'User cannot hold more than 22 cards';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enforce_max_cards
  BEFORE INSERT ON player_cards
  FOR EACH ROW EXECUTE FUNCTION check_max_cards();

-- ============================================
-- SQUADS (user's active team selection)
-- ============================================
CREATE TABLE squads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gk_card_id UUID REFERENCES player_cards(id),
  def1_card_id UUID REFERENCES player_cards(id),
  def2_card_id UUID REFERENCES player_cards(id),
  def3_card_id UUID REFERENCES player_cards(id),
  mid1_card_id UUID REFERENCES player_cards(id),
  mid2_card_id UUID REFERENCES player_cards(id),
  mid3_card_id UUID REFERENCES player_cards(id),
  fwd1_card_id UUID REFERENCES player_cards(id),
  bench1_card_id UUID REFERENCES player_cards(id),
  bench2_card_id UUID REFERENCES player_cards(id),
  bench3_card_id UUID REFERENCES player_cards(id),
  captain_card_id UUID REFERENCES player_cards(id),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- MATCH SCORES (per-player, per-match fantasy points)
-- ============================================
CREATE TABLE match_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  matchday INTEGER NOT NULL,
  minutes_played INTEGER DEFAULT 0,
  goals INTEGER DEFAULT 0,
  assists INTEGER DEFAULT 0,
  yellow_cards INTEGER DEFAULT 0,
  red_cards INTEGER DEFAULT 0,
  own_goals INTEGER DEFAULT 0,
  clean_sheet BOOLEAN DEFAULT FALSE,
  saves INTEGER DEFAULT 0,
  goals_conceded INTEGER DEFAULT 0,
  penalty_saves INTEGER DEFAULT 0,
  tackles_won INTEGER DEFAULT 0,
  interceptions INTEGER DEFAULT 0,
  blocks INTEGER DEFAULT 0,
  clearances INTEGER DEFAULT 0,
  chances_created INTEGER DEFAULT 0,
  key_passes INTEGER DEFAULT 0,
  through_balls INTEGER DEFAULT 0,
  dribbles_completed INTEGER DEFAULT 0,
  pass_completion_pct NUMERIC(5,2) DEFAULT 0,
  shots_on_target INTEGER DEFAULT 0,
  big_chances_missed INTEGER DEFAULT 0,
  dribbled_past INTEGER DEFAULT 0,
  errors_leading_to_goal INTEGER DEFAULT 0,
  man_of_the_match BOOLEAN DEFAULT FALSE,
  total_points NUMERIC(6,1) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(player_id, match_id)
);

CREATE INDEX idx_scores_player ON match_scores(player_id);
CREATE INDEX idx_scores_matchday ON match_scores(matchday);

-- ============================================
-- TRADES (marketplace transaction history)
-- ============================================
CREATE TABLE trades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id UUID NOT NULL REFERENCES player_cards(id),
  seller_id UUID NOT NULL REFERENCES users(id),
  buyer_id UUID NOT NULL REFERENCES users(id),
  price NUMERIC(10,2) NOT NULL,
  platform_fee NUMERIC(10,2) NOT NULL,       -- 5% of price
  prize_pool_contribution NUMERIC(10,2) NOT NULL, -- 2.5% of price (half of fee)
  traded_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_trades_card ON trades(card_id);
CREATE INDEX idx_trades_seller ON trades(seller_id);
CREATE INDEX idx_trades_buyer ON trades(buyer_id);
CREATE INDEX idx_trades_date ON trades(traded_at DESC);

-- ============================================
-- PRIZE POOL (running total)
-- ============================================
CREATE TABLE prize_pool (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  total_amount NUMERIC(12,2) DEFAULT 0,
  group_stage_paid NUMERIC(12,2) DEFAULT 0,
  final_paid NUMERIC(12,2) DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert single prize pool row
INSERT INTO prize_pool (total_amount) VALUES (0);

-- Auto-update prize pool on new trade
CREATE OR REPLACE FUNCTION update_prize_pool()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE prize_pool
  SET total_amount = total_amount + NEW.prize_pool_contribution,
      updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trade_updates_prize_pool
  AFTER INSERT ON trades
  FOR EACH ROW EXECUTE FUNCTION update_prize_pool();

-- ============================================
-- ROW LEVEL SECURITY
-- ============================================
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE player_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE squads ENABLE ROW LEVEL SECURITY;
ALTER TABLE trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE prize_pool ENABLE ROW LEVEL SECURITY;

-- Users can read all users (leaderboard), update only themselves
CREATE POLICY "Users are viewable by everyone" ON users FOR SELECT USING (true);
CREATE POLICY "Users can update own profile" ON users FOR UPDATE USING (auth.uid()::text = privy_id);

-- Cards are viewable by everyone (marketplace), users manage their own
CREATE POLICY "Cards are viewable by everyone" ON player_cards FOR SELECT USING (true);
CREATE POLICY "Users can insert own cards" ON player_cards FOR INSERT WITH CHECK (
  owner_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
);
CREATE POLICY "Users can update own cards" ON player_cards FOR UPDATE USING (
  owner_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
);

-- Squads: viewable by everyone (could show other users' teams), editable by owner
CREATE POLICY "Squads are viewable by everyone" ON squads FOR SELECT USING (true);
CREATE POLICY "Users can manage own squad" ON squads FOR ALL USING (
  user_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
);

-- Trades: viewable by everyone
CREATE POLICY "Trades are viewable by everyone" ON trades FOR SELECT USING (true);
CREATE POLICY "Authenticated users can insert trades" ON trades FOR INSERT WITH CHECK (true);

-- Match scores: viewable by everyone, only admin inserts (via service role)
CREATE POLICY "Scores are viewable by everyone" ON match_scores FOR SELECT USING (true);

-- Prize pool: viewable by everyone
CREATE POLICY "Prize pool is viewable by everyone" ON prize_pool FOR SELECT USING (true);
-- TeamFooty: Marketplace — Listings + Offers
-- Run this in Supabase SQL Editor after 001_initial_schema.sql

-- ============================================
-- OFFERS (buyers make offers on cards)
-- ============================================
CREATE TABLE IF NOT EXISTS offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id UUID NOT NULL REFERENCES player_cards(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,              -- denormalized for fast queries
  buyer_id UUID NOT NULL REFERENCES users(id),
  amount NUMERIC(10,2) NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offers_card ON offers(card_id);
CREATE INDEX IF NOT EXISTS idx_offers_buyer ON offers(buyer_id);
CREATE INDEX IF NOT EXISTS idx_offers_status ON offers(status) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_offers_player ON offers(player_id);

-- RLS
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Offers viewable by everyone" ON offers FOR SELECT USING (true);
CREATE POLICY "Authenticated users can create offers" ON offers FOR INSERT WITH CHECK (true);
CREATE POLICY "Offer buyer can cancel" ON offers FOR UPDATE USING (
  buyer_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
);

-- ============================================
-- LISTINGS VIEW (active listings with player + seller info)
-- ============================================
CREATE OR REPLACE VIEW active_listings AS
SELECT
  pc.id AS card_id,
  pc.player_id,
  pc.owner_id AS seller_id,
  pc.list_price,
  pc.mint_number,
  pc.acquired_at,
  pc.token_id,
  u.display_name AS seller_name,
  (SELECT COUNT(*) FROM offers WHERE card_id = pc.id AND status = 'pending') AS offer_count,
  (SELECT MAX(amount) FROM offers WHERE card_id = pc.id AND status = 'pending') AS highest_offer
FROM player_cards pc
JOIN users u ON pc.owner_id = u.id
WHERE pc.is_listed = TRUE AND pc.list_price IS NOT NULL
ORDER BY pc.list_price DESC;

-- ============================================
-- HELPER: Auto-expire old offers
-- ============================================
CREATE OR REPLACE FUNCTION expire_old_offers()
RETURNS void AS $$
BEGIN
  UPDATE offers SET status = 'expired'
  WHERE status = 'pending' AND expires_at < NOW();
END;
$$ LANGUAGE plpgsql;
-- TeamFooty: Notifications
-- Run in Supabase SQL Editor

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('trade_sold', 'trade_bought', 'offer_received', 'offer_accepted', 'offer_declined', 'scoring_update', 'prize_earned', 'system')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  data JSONB,                          -- extra context (card_id, trade_id, points, etc.)
  read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id, read) WHERE read = FALSE;

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own notifications" ON notifications FOR SELECT USING (true);
CREATE POLICY "System can insert notifications" ON notifications FOR INSERT WITH CHECK (true);
CREATE POLICY "Users can update own notifications" ON notifications FOR UPDATE USING (true);
-- TeamFooty: User Balance (mock USDC for testing)
-- Run in Supabase SQL Editor

-- Add balance column to users
ALTER TABLE users ADD COLUMN IF NOT EXISTS balance NUMERIC(12,2) DEFAULT 0;

-- Track balance transactions
CREATE TABLE IF NOT EXISTS balance_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('faucet', 'trade_buy', 'trade_sell', 'trade_fee')),
  amount NUMERIC(12,2) NOT NULL,   -- positive = credit, negative = debit
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_balance_tx_user ON balance_transactions(user_id);

ALTER TABLE balance_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own transactions" ON balance_transactions FOR SELECT USING (true);
CREATE POLICY "System can insert transactions" ON balance_transactions FOR INSERT WITH CHECK (true);
-- TeamFooty: Player-level open offers (buy orders)
-- "I want to buy ANY Mbappé card for $5"

CREATE TABLE IF NOT EXISTS open_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,                -- e.g. "e-fwd-1" for Mbappé
  price_per_card NUMERIC(10,2) NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,    -- how many cards they want
  filled INTEGER NOT NULL DEFAULT 0,      -- how many have been filled
  status TEXT DEFAULT 'open' CHECK (status IN ('open', 'filled', 'cancelled')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '7 days')
);

CREATE INDEX IF NOT EXISTS idx_open_offers_player ON open_offers(player_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_open_offers_buyer ON open_offers(buyer_id);

ALTER TABLE open_offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Open offers viewable by everyone" ON open_offers FOR SELECT USING (true);
CREATE POLICY "System can manage open offers" ON open_offers FOR ALL WITH CHECK (true);
-- TeamFooty V2: Evolution history, barter, burns, anti-sybil, 30-card cap

-- ============================================
-- CARD EVOLUTION HISTORY
-- ============================================
CREATE TABLE IF NOT EXISTS rank_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id TEXT NOT NULL,
  rank TEXT NOT NULL,
  season TEXT NOT NULL,        -- e.g. "World Cup 2026", "2026/27 Season"
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rank_history_player ON rank_history(player_id);

-- ============================================
-- BARTER TRADES (card-for-card, fee-free)
-- ============================================
CREATE TABLE IF NOT EXISTS barter_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposer_id UUID NOT NULL REFERENCES users(id),
  target_card_id UUID NOT NULL REFERENCES player_cards(id),
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Cards offered in the barter (proposer's cards)
CREATE TABLE IF NOT EXISTS barter_offer_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barter_offer_id UUID NOT NULL REFERENCES barter_offers(id) ON DELETE CASCADE,
  card_id UUID NOT NULL REFERENCES player_cards(id)
);

CREATE INDEX IF NOT EXISTS idx_barter_offers_target ON barter_offers(target_card_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_barter_offers_proposer ON barter_offers(proposer_id);

ALTER TABLE barter_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE barter_offer_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Barter offers viewable by everyone" ON barter_offers FOR SELECT USING (true);
CREATE POLICY "System can manage barter offers" ON barter_offers FOR ALL WITH CHECK (true);
CREATE POLICY "Barter offer cards viewable" ON barter_offer_cards FOR SELECT USING (true);
CREATE POLICY "System can manage barter cards" ON barter_offer_cards FOR ALL WITH CHECK (true);

-- ============================================
-- BURN LOG
-- ============================================
CREATE TABLE IF NOT EXISTS burn_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  burn_type TEXT NOT NULL CHECK (burn_type IN ('upward', 'downward', 'retirement', 'elimination')),
  input_card_ids UUID[] NOT NULL,
  output_card_ids UUID[],
  input_ranks TEXT[],
  output_ranks TEXT[],
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_burn_log_user ON burn_log(user_id);

ALTER TABLE burn_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Burn log viewable by everyone" ON burn_log FOR SELECT USING (true);
CREATE POLICY "System can insert burn log" ON burn_log FOR INSERT WITH CHECK (true);

-- ============================================
-- ANTI-SYBIL: Add columns to users + player_cards
-- ============================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS has_played_matchday BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS device_fingerprint TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_ip TEXT;

ALTER TABLE player_cards ADD COLUMN IF NOT EXISTS listable_after TIMESTAMPTZ;  -- 48hr lockout

-- ============================================
-- UPDATE CARD CAP: 22 → 30
-- ============================================
CREATE OR REPLACE FUNCTION check_max_cards()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM player_cards WHERE owner_id = NEW.owner_id) >= 30 THEN
    RAISE EXCEPTION 'User cannot hold more than 30 cards';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- Fix: prize_pool update trigger needs WHERE clause
-- Run this in Supabase SQL Editor

CREATE OR REPLACE FUNCTION update_prize_pool()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE prize_pool
  SET total_amount = total_amount + NEW.prize_pool_contribution,
      updated_at = NOW()
  WHERE id = (SELECT id FROM prize_pool LIMIT 1);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- Extra squad slots for flexible formations (1-3-2-2, 1-2-3-2, 1-2-2-3)
ALTER TABLE squads ADD COLUMN IF NOT EXISTS def4_card_id UUID REFERENCES player_cards(id);
ALTER TABLE squads ADD COLUMN IF NOT EXISTS mid4_card_id UUID REFERENCES player_cards(id);
ALTER TABLE squads ADD COLUMN IF NOT EXISTS fwd2_card_id UUID REFERENCES player_cards(id);
ALTER TABLE squads ADD COLUMN IF NOT EXISTS fwd3_card_id UUID REFERENCES player_cards(id);
ALTER TABLE squads ADD COLUMN IF NOT EXISTS formation_id TEXT DEFAULT '1-3-3-1';
-- Open barter offers (player-level, like buy orders but card-for-card)
CREATE TABLE IF NOT EXISTS open_barter_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposer_id UUID NOT NULL REFERENCES users(id),
  wanted_player_id TEXT NOT NULL,            -- player they want
  offered_card_ids UUID[] NOT NULL,          -- cards they're offering
  status TEXT DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'declined', 'cancelled')),
  accepted_by UUID REFERENCES users(id),
  accepted_card_id UUID REFERENCES player_cards(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '7 days')
);

CREATE INDEX IF NOT EXISTS idx_open_barter_wanted ON open_barter_offers(wanted_player_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_open_barter_proposer ON open_barter_offers(proposer_id);

ALTER TABLE open_barter_offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Open barter offers viewable" ON open_barter_offers FOR SELECT USING (true);
CREATE POLICY "System can manage open barter" ON open_barter_offers FOR ALL WITH CHECK (true);
-- Barter negotiation: counter-offers
ALTER TABLE open_barter_offers ADD COLUMN IF NOT EXISTS counter_by UUID REFERENCES users(id);
ALTER TABLE open_barter_offers ADD COLUMN IF NOT EXISTS counter_card_ids UUID[];  -- cards the counter-offerer wants instead
ALTER TABLE open_barter_offers ADD COLUMN IF NOT EXISTS counter_message TEXT;
ALTER TABLE open_barter_offers ADD COLUMN IF NOT EXISTS counter_status TEXT CHECK (counter_status IN ('pending', 'accepted', 'declined') OR counter_status IS NULL);
-- Barter negotiation thread — replaces single counter fields
-- Each round is a message in the thread

CREATE TABLE IF NOT EXISTS barter_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barter_offer_id UUID NOT NULL REFERENCES open_barter_offers(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id),
  message_type TEXT NOT NULL CHECK (message_type IN ('initial', 'counter', 'accept', 'decline', 'cancel')),
  offered_card_ids UUID[],          -- cards this sender is offering in this round
  message TEXT,                     -- optional text message
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_barter_msgs_offer ON barter_messages(barter_offer_id);

ALTER TABLE barter_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Barter messages viewable" ON barter_messages FOR SELECT USING (true);
CREATE POLICY "System can manage barter messages" ON barter_messages FOR ALL WITH CHECK (true);
-- TeamFooty: Data integrity constraints + performance indexes
-- Run after all previous migrations

-- ============================================
-- UNIQUE constraint: prevent duplicate mint numbers per player
-- ============================================
CREATE UNIQUE INDEX IF NOT EXISTS uq_player_mint
  ON player_cards(player_id, mint_number);

-- ============================================
-- Performance indexes
-- ============================================

-- Composite index for scoring queries (lookup scores by matchday + player)
CREATE INDEX IF NOT EXISTS idx_scores_matchday_player
  ON match_scores(matchday, player_id);

-- Offer expiration index (for filtering/cleanup of expired offers)
CREATE INDEX IF NOT EXISTS idx_offers_expires
  ON offers(expires_at)
  WHERE status = 'pending';

-- Balance transaction history per user
CREATE INDEX IF NOT EXISTS idx_balance_tx_user_date
  ON balance_transactions(user_id, created_at DESC);

-- Open offer expiration index
CREATE INDEX IF NOT EXISTS idx_open_offers_expires
  ON open_offers(expires_at)
  WHERE status = 'open';
-- Migration 013: RLS Security Fixes
-- Fixes critical privacy leaks found in audit:
-- 1. Notifications: USING (true) allowed any user to read/update all notifications
-- 2. Balance transactions: USING (true) allowed any user to read all balance history
-- 3. Trades INSERT: WITH CHECK (true) allowed fake trade insertion
-- 4. Add balance non-negative constraint
-- 5. Add missing barter_messages index

-- ======================================
-- 1. FIX NOTIFICATIONS RLS
-- ======================================

DROP POLICY IF EXISTS "Users can view own notifications" ON notifications;
DROP POLICY IF EXISTS "System can insert notifications" ON notifications;
DROP POLICY IF EXISTS "Users can update own notifications" ON notifications;

-- Only allow users to read their own notifications
CREATE POLICY "Users can view own notifications" ON notifications
  FOR SELECT USING (
    user_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
  );

-- Notifications are created by the server (service role bypasses RLS)
-- No client-side insert allowed
CREATE POLICY "Service role can insert notifications" ON notifications
  FOR INSERT WITH CHECK (false); -- service role bypasses this

-- Users can only mark their own notifications as read
CREATE POLICY "Users can update own notifications" ON notifications
  FOR UPDATE USING (
    user_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
  );

-- ======================================
-- 2. FIX BALANCE TRANSACTIONS RLS
-- ======================================

DROP POLICY IF EXISTS "Users can view own transactions" ON balance_transactions;
DROP POLICY IF EXISTS "System can insert transactions" ON balance_transactions;

-- Only allow users to read their own transactions
CREATE POLICY "Users can view own transactions" ON balance_transactions
  FOR SELECT USING (
    user_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
  );

-- Transactions inserted by server only (service role bypasses RLS)
CREATE POLICY "Service role can insert transactions" ON balance_transactions
  FOR INSERT WITH CHECK (false); -- service role bypasses this

-- No client-side update or delete of transaction history
CREATE POLICY "No client update on transactions" ON balance_transactions
  FOR UPDATE USING (false);

CREATE POLICY "No client delete on transactions" ON balance_transactions
  FOR DELETE USING (false);

-- ======================================
-- 3. RESTRICT TRADES INSERT
-- ======================================

DROP POLICY IF EXISTS "Authenticated users can insert trades" ON trades;

-- Trades are only inserted by the server (service role bypasses RLS)
-- No client can directly insert trade records
CREATE POLICY "Service role only trades insert" ON trades
  FOR INSERT WITH CHECK (false); -- service role bypasses this

-- Keep existing SELECT policy (trades are public for price history)

-- ======================================
-- 4. RESTRICT OPEN OFFERS / BARTER (overly broad "manage all" policies)
-- ======================================

-- These tables are managed exclusively by server-side API routes
-- Clients should never directly insert/update/delete these rows

DROP POLICY IF EXISTS "System can manage open offers" ON open_offers;
CREATE POLICY "Service role manages open offers" ON open_offers
  FOR ALL WITH CHECK (false); -- service role bypasses this

DROP POLICY IF EXISTS "Users can view open offers" ON open_offers;
CREATE POLICY "Users can view open offers" ON open_offers
  FOR SELECT USING (true); -- open offers are public (browseable)

-- ======================================
-- 5. BALANCE NON-NEGATIVE CONSTRAINT
-- ======================================

-- Add CHECK constraint to prevent negative balances at DB level
-- This is a safety net; application code should also prevent this
ALTER TABLE users
  ADD CONSTRAINT users_balance_non_negative CHECK (balance >= 0);

-- ======================================
-- 6. MISSING INDEX: barter_messages sender_id
-- ======================================

CREATE INDEX IF NOT EXISTS idx_barter_msgs_sender
  ON barter_messages(sender_id);

-- ======================================
-- 7. ADD UNIQUE CONSTRAINT ON privy_id TO PREVENT DUPLICATE USERS
-- ======================================

-- Prevents race condition where two simultaneous logins create duplicate users
-- May fail if duplicates already exist — run AFTER deduplicating
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_privy_id_unique'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_privy_id_unique UNIQUE (privy_id);
  END IF;
END $$;
-- Migration 014: Atomic RPC Functions for Race-Condition-Free Transactions
-- Wraps multi-step operations in Postgres transactions with row-level locking.
-- Called via db.rpc() from Next.js API routes using the service role client.

-- ======================================
-- 1. EXECUTE_CARD_PURCHASE
-- Atomically buys a listed card.
-- Prevents: double-buy, oversell, balance underflow, card-limit bypass.
-- ======================================

CREATE OR REPLACE FUNCTION execute_card_purchase(
  p_buyer_id    text,
  p_card_id     text,
  p_expected_price numeric,
  p_max_cards   int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_buyer        record;
  v_seller       record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
BEGIN
  -- Lock the card row first to prevent concurrent buys of the same card
  SELECT id, player_id, owner_id, is_listed, list_price
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF NOT v_card.is_listed THEN
    RETURN jsonb_build_object('error', 'Card not listed', 'code', 'NOT_LISTED');
  END IF;

  IF v_card.owner_id = p_buyer_id THEN
    RETURN jsonb_build_object('error', 'Can''t buy your own card', 'code', 'OWN_CARD');
  END IF;

  IF v_card.list_price <> p_expected_price THEN
    RETURN jsonb_build_object('error', 'Price has changed', 'code', 'PRICE_CHANGED');
  END IF;

  -- Lock buyer row to prevent concurrent balance drains
  SELECT id, balance
    INTO v_buyer
    FROM users
   WHERE id = p_buyer_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND');
  END IF;

  IF v_buyer.balance < p_expected_price THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. You have $%s but need $%s.',
        round(v_buyer.balance, 2), round(p_expected_price, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  -- Check buyer card limit
  SELECT count(*) INTO v_buyer_count
    FROM player_cards
   WHERE owner_id = p_buyer_id;

  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object(
      'error', format('Max %s cards per user', p_max_cards),
      'code', 'CARD_LIMIT'
    );
  END IF;

  -- Lock seller row
  SELECT id, balance
    INTO v_seller
    FROM users
   WHERE id = v_card.owner_id
   FOR UPDATE;

  -- Calculate fees
  v_platform_fee  := round(p_expected_price * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_price - v_platform_fee;

  -- Deduct from buyer
  UPDATE users SET balance = balance - p_expected_price WHERE id = p_buyer_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id, 'trade_buy', -p_expected_price, 'Bought card');

  -- Credit seller
  UPDATE users SET balance = balance + v_seller_credit WHERE id = v_card.owner_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (v_card.owner_id, 'trade_sell', v_seller_credit, 'Sold card');

  -- Record trade
  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id, v_card.owner_id, p_buyer_id, p_expected_price, v_platform_fee, v_prize_contrib);

  -- Transfer ownership and delist
  UPDATE player_cards
     SET owner_id   = p_buyer_id,
         is_listed  = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id;

  -- Expire pending offers on this card
  UPDATE offers
     SET status = 'expired'
   WHERE card_id = p_card_id AND status = 'pending';

  RETURN jsonb_build_object(
    'success',      true,
    'seller_id',    v_card.owner_id,
    'player_id',    v_card.player_id,
    'price',        p_expected_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- ======================================
-- 2. CLAIM_FAUCET
-- Atomically claims a faucet reward.
-- Prevents: double-claim within cooldown window via user-row lock.
-- ======================================

CREATE OR REPLACE FUNCTION claim_faucet(
  p_user_id       text,
  p_amount        numeric DEFAULT 100,
  p_cooldown_hours int    DEFAULT 24
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user       record;
  v_last_claim record;
  v_hours_since numeric;
  v_hours_left  int;
BEGIN
  -- Lock the user row — serializes concurrent faucet calls for the same user
  SELECT id, balance
    INTO v_user
    FROM users
   WHERE id = p_user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'User not found', 'code', 'USER_NOT_FOUND');
  END IF;

  -- Now check cooldown safely (we hold the lock, so no concurrent insert can sneak in)
  SELECT created_at
    INTO v_last_claim
    FROM balance_transactions
   WHERE user_id = p_user_id AND type = 'faucet'
   ORDER BY created_at DESC
   LIMIT 1;

  IF FOUND THEN
    v_hours_since := extract(epoch FROM (now() - v_last_claim.created_at)) / 3600;
    IF v_hours_since < p_cooldown_hours THEN
      v_hours_left := ceil(p_cooldown_hours - v_hours_since);
      RETURN jsonb_build_object(
        'error', format('Faucet cooldown: try again in %s hours', v_hours_left),
        'code',  'COOLDOWN',
        'hoursLeft', v_hours_left
      );
    END IF;
  END IF;

  -- Apply faucet
  UPDATE users SET balance = balance + p_amount WHERE id = p_user_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_user_id, 'faucet', p_amount, format('Claimed $%s from faucet', p_amount));

  RETURN jsonb_build_object(
    'success', true,
    'balance', v_user.balance + p_amount,
    'amount',  p_amount
  );
END;
$$;

-- ======================================
-- 3. EXECUTE_OFFER_ACCEPT
-- Atomically accepts a buyer offer (seller-initiated).
-- Prevents: double-accept, expired offer acceptance, balance underrun.
-- ======================================

CREATE OR REPLACE FUNCTION execute_offer_accept(
  p_seller_id      text,
  p_offer_id       text,
  p_card_id        text,
  p_expected_amount numeric,
  p_buyer_id       text,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_offer        record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
BEGIN
  -- Lock the card row
  SELECT id, player_id, owner_id
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF v_card.owner_id <> p_seller_id THEN
    RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER');
  END IF;

  -- Lock the offer row
  SELECT id, status, amount, buyer_id, expires_at
    INTO v_offer
    FROM offers
   WHERE id = p_offer_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'OFFER_NOT_FOUND');
  END IF;

  IF v_offer.status <> 'pending' THEN
    RETURN jsonb_build_object('error', 'Offer no longer valid', 'code', 'OFFER_STALE');
  END IF;

  IF v_offer.expires_at < now() THEN
    RETURN jsonb_build_object('error', 'Offer has expired', 'code', 'OFFER_EXPIRED');
  END IF;

  IF v_offer.buyer_id <> p_buyer_id THEN
    RETURN jsonb_build_object('error', 'Buyer mismatch', 'code', 'BUYER_MISMATCH');
  END IF;

  IF round(v_offer.amount::numeric, 2) <> round(p_expected_amount::numeric, 2) THEN
    RETURN jsonb_build_object('error', 'Offer amount mismatch', 'code', 'AMOUNT_MISMATCH');
  END IF;

  -- Check buyer card limit
  SELECT count(*) INTO v_buyer_count
    FROM player_cards
   WHERE owner_id = p_buyer_id;

  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', 'Buyer at max cards', 'code', 'CARD_LIMIT');
  END IF;

  -- Calculate fees
  v_platform_fee  := round(p_expected_amount * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_amount - v_platform_fee;

  -- Record trade
  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id, p_seller_id, p_buyer_id, p_expected_amount, v_platform_fee, v_prize_contrib);

  -- Transfer ownership
  UPDATE player_cards
     SET owner_id   = p_buyer_id,
         is_listed  = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id;

  -- Credit seller (buyer already paid when offer was created — no extra deduct needed)
  -- Note: offers don't escrow funds; this mirrors the existing app behavior
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id, 'trade_sell', v_seller_credit, 'Sold card via offer');

  -- Mark this offer accepted, expire others on same card
  UPDATE offers SET status = 'accepted' WHERE id = p_offer_id;
  UPDATE offers
     SET status = 'expired'
   WHERE card_id = p_card_id AND status = 'pending' AND id <> p_offer_id;

  RETURN jsonb_build_object(
    'success',      true,
    'player_id',    v_card.player_id,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- Grant execute to service role (anon/authenticated roles should NOT call these directly)
REVOKE EXECUTE ON FUNCTION execute_card_purchase FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION claim_faucet FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION execute_offer_accept FROM PUBLIC;

GRANT EXECUTE ON FUNCTION execute_card_purchase TO service_role;
GRANT EXECUTE ON FUNCTION claim_faucet TO service_role;
GRANT EXECUTE ON FUNCTION execute_offer_accept TO service_role;
-- Migration 015: Atomic RPC for open-offer operations
-- Fixes race conditions in create/cancel/fill open offers

-- ======================================
-- 1. CREATE OPEN OFFER (atomic reserve funds)
-- ======================================

CREATE OR REPLACE FUNCTION create_open_offer(
  p_buyer_id     text,
  p_player_id    text,
  p_price_per_card numeric,
  p_quantity     int DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user       record;
  v_total_cost numeric;
  v_existing   record;
BEGIN
  v_total_cost := p_price_per_card * p_quantity;

  -- Lock buyer row
  SELECT id, balance INTO v_user FROM users WHERE id = p_buyer_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'User not found', 'code', 'USER_NOT_FOUND');
  END IF;

  IF v_user.balance < v_total_cost THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. Need $%s, have $%s', round(v_total_cost, 2), round(v_user.balance, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  -- Check for duplicate open offer on same player
  SELECT id INTO v_existing FROM open_offers
   WHERE buyer_id = p_buyer_id AND player_id = p_player_id AND status = 'open'
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('error', 'You already have an open offer on this player', 'code', 'DUPLICATE');
  END IF;

  -- Reserve funds
  UPDATE users SET balance = balance - v_total_cost WHERE id = p_buyer_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id, 'trade_buy', -v_total_cost,
      format('Reserved for open offer: %sx %s @ $%s', p_quantity, p_player_id, p_price_per_card));

  -- Create the offer
  INSERT INTO open_offers(buyer_id, player_id, price_per_card, quantity)
    VALUES (p_buyer_id, p_player_id, p_price_per_card, p_quantity);

  RETURN jsonb_build_object('success', true, 'reserved', v_total_cost);
END;
$$;

-- ======================================
-- 2. CANCEL OPEN OFFER (atomic refund)
-- ======================================

CREATE OR REPLACE FUNCTION cancel_open_offer(
  p_user_id  text,
  p_offer_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer  record;
  v_refund numeric;
BEGIN
  -- Lock the offer row
  SELECT id, buyer_id, status, quantity, filled, price_per_card
    INTO v_offer
    FROM open_offers
   WHERE id = p_offer_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND');
  END IF;

  IF v_offer.buyer_id <> p_user_id THEN
    RETURN jsonb_build_object('error', 'Not your offer', 'code', 'NOT_OWNER');
  END IF;

  IF v_offer.status <> 'open' THEN
    RETURN jsonb_build_object('error', 'Offer already closed', 'code', 'ALREADY_CLOSED');
  END IF;

  v_refund := (v_offer.quantity - v_offer.filled) * v_offer.price_per_card;

  -- Lock user row and refund atomically
  UPDATE users SET balance = balance + v_refund WHERE id = p_user_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_user_id, 'trade_buy', v_refund, 'Refund: cancelled open offer');

  -- Mark offer cancelled
  UPDATE open_offers SET status = 'cancelled' WHERE id = p_offer_id;

  RETURN jsonb_build_object('success', true, 'refunded', v_refund);
END;
$$;

-- ======================================
-- 3. FILL OPEN OFFER (atomic fill + balance credit)
-- ======================================

CREATE OR REPLACE FUNCTION fill_open_offer(
  p_seller_id       text,
  p_offer_id        text,
  p_card_id         text,
  p_fee_rate        numeric DEFAULT 0.05,
  p_prize_share     numeric DEFAULT 0.5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer       record;
  v_card        record;
  v_price       numeric;
  v_fee         numeric;
  v_prize       numeric;
  v_seller_credit numeric;
  v_new_filled  int;
BEGIN
  -- Lock the offer row to prevent double-fill
  SELECT id, buyer_id, player_id, price_per_card, quantity, filled, status
    INTO v_offer
    FROM open_offers
   WHERE id = p_offer_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND');
  END IF;

  IF v_offer.status <> 'open' THEN
    RETURN jsonb_build_object('error', 'Offer not available', 'code', 'NOT_OPEN');
  END IF;

  IF v_offer.filled >= v_offer.quantity THEN
    RETURN jsonb_build_object('error', 'Offer already fully filled', 'code', 'ALREADY_FILLED');
  END IF;

  -- Lock the card row
  SELECT id, player_id, owner_id
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF v_card.owner_id <> p_seller_id THEN
    RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER');
  END IF;

  IF v_card.player_id <> v_offer.player_id THEN
    RETURN jsonb_build_object('error', 'Card does not match offer player', 'code', 'PLAYER_MISMATCH');
  END IF;

  -- Calculate fees
  v_price := v_offer.price_per_card;
  v_fee := round(v_price * p_fee_rate * 100) / 100;
  v_prize := round(v_fee * p_prize_share * 100) / 100;
  v_seller_credit := v_price - v_fee;

  -- Record trade
  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id, p_seller_id, v_offer.buyer_id, v_price, v_fee, v_prize);

  -- Transfer card ownership
  UPDATE player_cards
     SET owner_id = v_offer.buyer_id,
         is_listed = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id;

  -- Credit seller atomically (balance + v_seller_credit, not read-then-write)
  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id, 'trade_sell', v_seller_credit, 'Sold card via open offer');

  -- Update fill count atomically
  v_new_filled := v_offer.filled + 1;
  UPDATE open_offers
     SET filled = v_new_filled,
         status = CASE WHEN v_new_filled >= v_offer.quantity THEN 'filled' ELSE 'open' END
   WHERE id = p_offer_id;

  RETURN jsonb_build_object(
    'success', true,
    'buyer_id', v_offer.buyer_id,
    'player_id', v_offer.player_id,
    'price', v_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- Grant execute to service role only
REVOKE EXECUTE ON FUNCTION create_open_offer FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION cancel_open_offer FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_open_offer TO service_role;
GRANT EXECUTE ON FUNCTION cancel_open_offer TO service_role;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;
-- Migration 016: Atomic barter swap + burn cleanup + trades FK cascade

-- ======================================
-- 1. ATOMIC BARTER SWAP
-- Transfers multiple cards between two parties in a single transaction.
-- Used by accept-open-barter and accept-counter actions.
-- ======================================

CREATE OR REPLACE FUNCTION execute_barter_swap(
  p_give_card_ids   text[],    -- card IDs moving from giver to receiver
  p_receive_card_ids text[],   -- card IDs moving from receiver to giver
  p_giver_id        text,      -- user giving p_give_card_ids
  p_receiver_id     text,      -- user giving p_receive_card_ids
  p_offer_id        text       -- barter offer to mark as accepted
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card record;
  cid text;
BEGIN
  -- Verify giver owns all give cards
  FOR cid IN SELECT unnest(p_give_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_giver_id THEN
      RETURN jsonb_build_object('error', format('Card %s not owned by giver', cid), 'code', 'NOT_OWNER');
    END IF;
  END LOOP;

  -- Verify receiver owns all receive cards
  FOR cid IN SELECT unnest(p_receive_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_receiver_id THEN
      RETURN jsonb_build_object('error', format('Card %s not owned by receiver', cid), 'code', 'NOT_OWNER');
    END IF;
  END LOOP;

  -- Transfer give cards → receiver
  UPDATE player_cards
     SET owner_id = p_receiver_id, acquired_at = now(), is_listed = false, list_price = null
   WHERE id = ANY(SELECT unnest(p_give_card_ids)::uuid);

  -- Transfer receive cards → giver
  UPDATE player_cards
     SET owner_id = p_giver_id, acquired_at = now(), is_listed = false, list_price = null
   WHERE id = ANY(SELECT unnest(p_receive_card_ids)::uuid);

  -- Mark barter as accepted
  UPDATE open_barter_offers SET status = 'accepted' WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- ======================================
-- 2. ATOMIC BURN CLEANUP
-- Clears all FK references to a set of card IDs before deletion.
-- ======================================

CREATE OR REPLACE FUNCTION cleanup_card_refs(p_card_ids text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  cid uuid;
  col text;
  slot_columns text[] := ARRAY[
    'gk_card_id','def1_card_id','def2_card_id','def3_card_id','def4_card_id',
    'mid1_card_id','mid2_card_id','mid3_card_id','mid4_card_id',
    'fwd1_card_id','fwd2_card_id','fwd3_card_id',
    'bench1_card_id','bench2_card_id','bench3_card_id','captain_card_id'
  ];
BEGIN
  FOREACH cid IN ARRAY (SELECT array_agg(unnest::uuid) FROM unnest(p_card_ids)) LOOP
    -- Clear squad slot references
    FOREACH col IN ARRAY slot_columns LOOP
      EXECUTE format('UPDATE squads SET %I = NULL WHERE %I = $1', col, col) USING cid;
    END LOOP;

    -- Delete trade references
    DELETE FROM trades WHERE card_id = cid;

    -- Delete offer references (may not exist)
    DELETE FROM offers WHERE card_id = cid;

    -- Delete legacy barter offer cards
    BEGIN
      DELETE FROM barter_offer_cards WHERE card_id = cid;
    EXCEPTION WHEN undefined_table THEN
      -- Table may not exist in all environments
    END;
  END LOOP;
END;
$$;

-- ======================================
-- 3. ADD ON DELETE CASCADE TO TRADES FKs
-- Prevents orphaned trade records when users/cards are deleted.
-- ======================================

-- Drop existing constraints and re-add with CASCADE
DO $$
BEGIN
  -- trades.card_id
  IF EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'trades_card_id_fkey') THEN
    ALTER TABLE trades DROP CONSTRAINT trades_card_id_fkey;
  END IF;
  ALTER TABLE trades ADD CONSTRAINT trades_card_id_fkey
    FOREIGN KEY (card_id) REFERENCES player_cards(id) ON DELETE CASCADE;

  -- trades.seller_id
  IF EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'trades_seller_id_fkey') THEN
    ALTER TABLE trades DROP CONSTRAINT trades_seller_id_fkey;
  END IF;
  ALTER TABLE trades ADD CONSTRAINT trades_seller_id_fkey
    FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE CASCADE;

  -- trades.buyer_id
  IF EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'trades_buyer_id_fkey') THEN
    ALTER TABLE trades DROP CONSTRAINT trades_buyer_id_fkey;
  END IF;
  ALTER TABLE trades ADD CONSTRAINT trades_buyer_id_fkey
    FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE CASCADE;
END $$;

-- Grant execute
REVOKE EXECUTE ON FUNCTION execute_barter_swap FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION cleanup_card_refs FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_barter_swap TO service_role;
GRANT EXECUTE ON FUNCTION cleanup_card_refs TO service_role;
-- Migration 017: Fix UUID casting in ALL RPC functions
-- Fixes: "operator does not exist: uuid = text"
-- All p_*_id parameters are text but table columns are uuid — need explicit ::uuid casts.
-- This migration recreates ALL RPC functions from 014 and 015 with proper casts.

-- ======================================
-- 1. EXECUTE_CARD_PURCHASE (from 014, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION execute_card_purchase(
  p_buyer_id    text,
  p_card_id     text,
  p_expected_price numeric,
  p_max_cards   int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_buyer        record;
  v_seller       record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
BEGIN
  SELECT id, player_id, owner_id, is_listed, list_price
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF NOT v_card.is_listed THEN
    RETURN jsonb_build_object('error', 'Card not listed', 'code', 'NOT_LISTED');
  END IF;

  IF v_card.owner_id = p_buyer_id::uuid THEN
    RETURN jsonb_build_object('error', 'Can''t buy your own card', 'code', 'OWN_CARD');
  END IF;

  IF v_card.list_price <> p_expected_price THEN
    RETURN jsonb_build_object('error', 'Price has changed', 'code', 'PRICE_CHANGED');
  END IF;

  SELECT id, balance
    INTO v_buyer
    FROM users
   WHERE id = p_buyer_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND');
  END IF;

  IF v_buyer.balance < p_expected_price THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. You have $%s but need $%s.',
        round(v_buyer.balance, 2), round(p_expected_price, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count
    FROM player_cards
   WHERE owner_id = p_buyer_id::uuid;

  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object(
      'error', format('Max %s cards per user', p_max_cards),
      'code', 'CARD_LIMIT'
    );
  END IF;

  SELECT id, balance
    INTO v_seller
    FROM users
   WHERE id = v_card.owner_id
   FOR UPDATE;

  v_platform_fee  := round(p_expected_price * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_price - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_price WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -p_expected_price, 'Bought card');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = v_card.owner_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (v_card.owner_id, 'trade_sell', v_seller_credit, 'Sold card');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, v_card.owner_id, p_buyer_id::uuid, p_expected_price, v_platform_fee, v_prize_contrib);

  UPDATE player_cards
     SET owner_id   = p_buyer_id::uuid,
         is_listed  = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE offers
     SET status = 'expired'
   WHERE card_id = p_card_id::uuid AND status = 'pending';

  RETURN jsonb_build_object(
    'success',      true,
    'seller_id',    v_card.owner_id,
    'player_id',    v_card.player_id,
    'price',        p_expected_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- ======================================
-- 2. CLAIM_FAUCET (from 014, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION claim_faucet(
  p_user_id       text,
  p_amount        numeric DEFAULT 100,
  p_cooldown_hours int    DEFAULT 24
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user       record;
  v_last_claim record;
  v_hours_since numeric;
  v_hours_left  int;
BEGIN
  SELECT id, balance
    INTO v_user
    FROM users
   WHERE id = p_user_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'User not found', 'code', 'USER_NOT_FOUND');
  END IF;

  SELECT created_at
    INTO v_last_claim
    FROM balance_transactions
   WHERE user_id = p_user_id::uuid AND type = 'faucet'
   ORDER BY created_at DESC
   LIMIT 1;

  IF FOUND THEN
    v_hours_since := extract(epoch FROM (now() - v_last_claim.created_at)) / 3600;
    IF v_hours_since < p_cooldown_hours THEN
      v_hours_left := ceil(p_cooldown_hours - v_hours_since);
      RETURN jsonb_build_object(
        'error', format('Faucet cooldown: try again in %s hours', v_hours_left),
        'code',  'COOLDOWN',
        'hoursLeft', v_hours_left
      );
    END IF;
  END IF;

  UPDATE users SET balance = balance + p_amount WHERE id = p_user_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_user_id::uuid, 'faucet', p_amount, format('Claimed $%s from faucet', p_amount));

  RETURN jsonb_build_object(
    'success', true,
    'balance', v_user.balance + p_amount,
    'amount',  p_amount
  );
END;
$$;

-- ======================================
-- 3. EXECUTE_OFFER_ACCEPT (from 014, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION execute_offer_accept(
  p_seller_id      text,
  p_offer_id       text,
  p_card_id        text,
  p_expected_amount numeric,
  p_buyer_id       text,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_offer        record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
BEGIN
  SELECT id, player_id, owner_id
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF v_card.owner_id <> p_seller_id::uuid THEN
    RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER');
  END IF;

  SELECT id, status, amount, buyer_id, expires_at
    INTO v_offer
    FROM offers
   WHERE id = p_offer_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'OFFER_NOT_FOUND');
  END IF;

  IF v_offer.status <> 'pending' THEN
    RETURN jsonb_build_object('error', 'Offer no longer valid', 'code', 'OFFER_STALE');
  END IF;

  IF v_offer.expires_at < now() THEN
    RETURN jsonb_build_object('error', 'Offer has expired', 'code', 'OFFER_EXPIRED');
  END IF;

  IF v_offer.buyer_id <> p_buyer_id::uuid THEN
    RETURN jsonb_build_object('error', 'Buyer mismatch', 'code', 'BUYER_MISMATCH');
  END IF;

  IF round(v_offer.amount::numeric, 2) <> round(p_expected_amount::numeric, 2) THEN
    RETURN jsonb_build_object('error', 'Offer amount mismatch', 'code', 'AMOUNT_MISMATCH');
  END IF;

  SELECT count(*) INTO v_buyer_count
    FROM player_cards
   WHERE owner_id = p_buyer_id::uuid;

  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', 'Buyer at max cards', 'code', 'CARD_LIMIT');
  END IF;

  v_platform_fee  := round(p_expected_amount * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_amount - v_platform_fee;

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, p_buyer_id::uuid, p_expected_amount, v_platform_fee, v_prize_contrib);

  UPDATE player_cards
     SET owner_id   = p_buyer_id::uuid,
         is_listed  = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id::uuid;

  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via offer');

  UPDATE offers SET status = 'accepted' WHERE id = p_offer_id::uuid;
  UPDATE offers
     SET status = 'expired'
   WHERE card_id = p_card_id::uuid AND status = 'pending' AND id <> p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success',      true,
    'player_id',    v_card.player_id,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- ======================================
-- 4. CREATE OPEN OFFER (from 015, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION create_open_offer(
  p_buyer_id     text,
  p_player_id    text,
  p_price_per_card numeric,
  p_quantity     int DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user       record;
  v_total_cost numeric;
  v_existing   record;
BEGIN
  v_total_cost := p_price_per_card * p_quantity;

  SELECT id, balance INTO v_user FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'User not found', 'code', 'USER_NOT_FOUND');
  END IF;

  IF v_user.balance < v_total_cost THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. Need $%s, have $%s', round(v_total_cost, 2), round(v_user.balance, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT id INTO v_existing FROM open_offers
   WHERE buyer_id = p_buyer_id::uuid AND player_id = p_player_id AND status = 'open'
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('error', 'You already have an open offer on this player', 'code', 'DUPLICATE');
  END IF;

  UPDATE users SET balance = balance - v_total_cost WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -v_total_cost,
      format('Reserved for open offer: %sx %s @ $%s', p_quantity, p_player_id, p_price_per_card));

  INSERT INTO open_offers(buyer_id, player_id, price_per_card, quantity)
    VALUES (p_buyer_id::uuid, p_player_id, p_price_per_card, p_quantity);

  RETURN jsonb_build_object('success', true, 'reserved', v_total_cost);
END;
$$;

-- ======================================
-- 5. CANCEL OPEN OFFER (from 015, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION cancel_open_offer(
  p_user_id  text,
  p_offer_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer  record;
  v_refund numeric;
BEGIN
  SELECT id, buyer_id, status, quantity, filled, price_per_card
    INTO v_offer
    FROM open_offers
   WHERE id = p_offer_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND');
  END IF;

  IF v_offer.buyer_id <> p_user_id::uuid THEN
    RETURN jsonb_build_object('error', 'Not your offer', 'code', 'NOT_OWNER');
  END IF;

  IF v_offer.status <> 'open' THEN
    RETURN jsonb_build_object('error', 'Offer already closed', 'code', 'ALREADY_CLOSED');
  END IF;

  v_refund := (v_offer.quantity - v_offer.filled) * v_offer.price_per_card;

  UPDATE users SET balance = balance + v_refund WHERE id = p_user_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_user_id::uuid, 'trade_buy', v_refund, 'Refund: cancelled open offer');

  UPDATE open_offers SET status = 'cancelled' WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object('success', true, 'refunded', v_refund);
END;
$$;

-- ======================================
-- 6. FILL OPEN OFFER (from 015, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION fill_open_offer(
  p_seller_id       text,
  p_offer_id        text,
  p_card_id         text,
  p_fee_rate        numeric DEFAULT 0.05,
  p_prize_share     numeric DEFAULT 0.5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer       record;
  v_card        record;
  v_price       numeric;
  v_fee         numeric;
  v_prize       numeric;
  v_seller_credit numeric;
  v_new_filled  int;
BEGIN
  SELECT id, buyer_id, player_id, price_per_card, quantity, filled, status
    INTO v_offer
    FROM open_offers
   WHERE id = p_offer_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND');
  END IF;

  IF v_offer.status <> 'open' THEN
    RETURN jsonb_build_object('error', 'Offer not available', 'code', 'NOT_OPEN');
  END IF;

  IF v_offer.filled >= v_offer.quantity THEN
    RETURN jsonb_build_object('error', 'Offer already fully filled', 'code', 'ALREADY_FILLED');
  END IF;

  SELECT id, player_id, owner_id
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF v_card.owner_id <> p_seller_id::uuid THEN
    RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER');
  END IF;

  IF v_card.player_id <> v_offer.player_id THEN
    RETURN jsonb_build_object('error', 'Card does not match offer player', 'code', 'PLAYER_MISMATCH');
  END IF;

  v_price := v_offer.price_per_card;
  v_fee := round(v_price * p_fee_rate * 100) / 100;
  v_prize := round(v_fee * p_prize_share * 100) / 100;
  v_seller_credit := v_price - v_fee;

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, v_offer.buyer_id, v_price, v_fee, v_prize);

  UPDATE player_cards
     SET owner_id = v_offer.buyer_id,
         is_listed = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via open offer');

  v_new_filled := v_offer.filled + 1;
  UPDATE open_offers
     SET filled = v_new_filled,
         status = CASE WHEN v_new_filled >= v_offer.quantity THEN 'filled' ELSE 'open' END
   WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success', true,
    'buyer_id', v_offer.buyer_id,
    'player_id', v_offer.player_id,
    'price', v_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- Re-grant permissions for all functions
REVOKE EXECUTE ON FUNCTION execute_card_purchase FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION claim_faucet FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION execute_offer_accept FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION create_open_offer FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION cancel_open_offer FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;

GRANT EXECUTE ON FUNCTION execute_card_purchase TO service_role;
GRANT EXECUTE ON FUNCTION claim_faucet TO service_role;
GRANT EXECUTE ON FUNCTION execute_offer_accept TO service_role;
GRANT EXECUTE ON FUNCTION create_open_offer TO service_role;
GRANT EXECUTE ON FUNCTION cancel_open_offer TO service_role;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;

-- Fix notification type constraint to allow barter_update
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('trade_sold', 'trade_bought', 'offer_received', 'offer_accepted', 'offer_declined', 'scoring_update', 'prize_earned', 'system', 'barter_update'));
-- Migration 018: Fix execute_offer_accept — add missing buyer balance deduction
-- BUG: When a seller accepts an offer, the seller was credited but the buyer's
-- balance was never deducted. This allowed buyers to get cards for free via offers.
-- FIX: Lock buyer row, verify sufficient balance, deduct before crediting seller.

CREATE OR REPLACE FUNCTION execute_offer_accept(
  p_seller_id      text,
  p_offer_id       text,
  p_card_id        text,
  p_expected_amount numeric,
  p_buyer_id       text,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_offer        record;
  v_buyer        record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
BEGIN
  -- Lock the card row
  SELECT id, player_id, owner_id
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF v_card.owner_id <> p_seller_id THEN
    RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER');
  END IF;

  -- Lock the offer row
  SELECT id, status, amount, buyer_id, expires_at
    INTO v_offer
    FROM offers
   WHERE id = p_offer_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'OFFER_NOT_FOUND');
  END IF;

  IF v_offer.status <> 'pending' THEN
    RETURN jsonb_build_object('error', 'Offer no longer valid', 'code', 'OFFER_STALE');
  END IF;

  IF v_offer.expires_at < now() THEN
    RETURN jsonb_build_object('error', 'Offer has expired', 'code', 'OFFER_EXPIRED');
  END IF;

  IF v_offer.buyer_id <> p_buyer_id THEN
    RETURN jsonb_build_object('error', 'Buyer mismatch', 'code', 'BUYER_MISMATCH');
  END IF;

  IF round(v_offer.amount::numeric, 2) <> round(p_expected_amount::numeric, 2) THEN
    RETURN jsonb_build_object('error', 'Offer amount mismatch', 'code', 'AMOUNT_MISMATCH');
  END IF;

  -- Lock buyer row to prevent concurrent balance drains
  SELECT id, balance
    INTO v_buyer
    FROM users
   WHERE id = p_buyer_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND');
  END IF;

  -- Verify buyer can still afford the offer
  IF v_buyer.balance < p_expected_amount THEN
    RETURN jsonb_build_object(
      'error', format('Buyer has insufficient balance ($%s available, $%s needed)',
        round(v_buyer.balance, 2), round(p_expected_amount, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  -- Check buyer card limit
  SELECT count(*) INTO v_buyer_count
    FROM player_cards
   WHERE owner_id = p_buyer_id;

  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', 'Buyer at max cards', 'code', 'CARD_LIMIT');
  END IF;

  -- Calculate fees
  v_platform_fee  := round(p_expected_amount * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_amount - v_platform_fee;

  -- Deduct from buyer
  UPDATE users SET balance = balance - p_expected_amount WHERE id = p_buyer_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id, 'trade_buy', -p_expected_amount, 'Bought card via offer');

  -- Credit seller
  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id, 'trade_sell', v_seller_credit, 'Sold card via offer');

  -- Record trade
  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id, p_seller_id, p_buyer_id, p_expected_amount, v_platform_fee, v_prize_contrib);

  -- Transfer ownership
  UPDATE player_cards
     SET owner_id   = p_buyer_id,
         is_listed  = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id;

  -- Mark this offer accepted, expire others on same card
  UPDATE offers SET status = 'accepted' WHERE id = p_offer_id;
  UPDATE offers
     SET status = 'expired'
   WHERE card_id = p_card_id AND status = 'pending' AND id <> p_offer_id;

  RETURN jsonb_build_object(
    'success',      true,
    'player_id',    v_card.player_id,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- Re-grant permissions (CREATE OR REPLACE keeps existing grants, but be explicit)
REVOKE EXECUTE ON FUNCTION execute_offer_accept FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_offer_accept TO service_role;
-- ============================================================================
-- 019: Unified offers + listing/offer expiry
-- ============================================================================
-- Offers become player-level (merged into open_offers). Card-specific offers
-- kept their own table `offers` but every new bid now writes into open_offers.
-- Listings get an explicit expiry so the marketplace auto-ages old listings
-- instead of them sitting forever.
-- ============================================================================

-- Listings expiry (nullable — NULL = no expiry, shows forever until cancelled).
-- We add it nullable so existing listings aren't retroactively yanked; app code
-- treats NULL as "doesn't expire" and the migration endpoint can backfill a
-- 14-day default for any live listing at migration time if we want.
ALTER TABLE player_cards
  ADD COLUMN IF NOT EXISTS list_expires_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_cards_list_expires
  ON player_cards(list_expires_at)
  WHERE is_listed = TRUE;

-- open_offers already has expires_at (created in 005_open_offers.sql).
-- Just widen it to allow NULL for "no expiry" when a user picks that option.
-- (Existing default of NOW() + 7 days stays for rows that don't specify.)
ALTER TABLE open_offers
  ALTER COLUMN expires_at DROP NOT NULL;

-- Useful compound index for the "is this offer still live?" read pattern:
-- status=open AND (expires_at > now OR expires_at IS NULL)
CREATE INDEX IF NOT EXISTS idx_open_offers_alive
  ON open_offers(player_id, expires_at)
  WHERE status = 'open';
-- Track on-chain settlement status on barter offers so failed settlements are
-- visible (rather than log-and-swallow) and can be retried out-of-band.
--
-- The DB swap (`execute_barter_swap`) is authoritative for gameplay, but the
-- on-chain NFT transfers are best-effort today. With these columns we can
-- surface failures to the frontend, run an admin retry, and audit sync drift.

ALTER TABLE open_barter_offers
  ADD COLUMN IF NOT EXISTS on_chain_status TEXT
    CHECK (on_chain_status IS NULL OR on_chain_status IN ('pending', 'settled', 'failed')),
  ADD COLUMN IF NOT EXISTS on_chain_tx_hashes TEXT[],
  ADD COLUMN IF NOT EXISTS on_chain_error TEXT,
  ADD COLUMN IF NOT EXISTS on_chain_settled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS on_chain_attempt_count INTEGER NOT NULL DEFAULT 0;

-- Partial index so the retry sweeper can find failed settlements cheaply.
CREATE INDEX IF NOT EXISTS idx_open_barter_on_chain_failed
  ON open_barter_offers(on_chain_status)
  WHERE on_chain_status = 'failed';
-- Migration 021: Track on-chain settlement for marketplace trades
-- Same approach as migration 020 (barter on-chain tracking): record the
-- outcome of NFT transfer + USDC settlement on every trade row so failures
-- are observable and retryable rather than log-and-swallowed.

ALTER TABLE trades
  ADD COLUMN IF NOT EXISTS on_chain_status TEXT
    CHECK (on_chain_status IS NULL OR on_chain_status IN ('pending', 'settled', 'failed', 'partial')),
  ADD COLUMN IF NOT EXISTS on_chain_tx_hashes TEXT[],
  ADD COLUMN IF NOT EXISTS on_chain_error TEXT,
  ADD COLUMN IF NOT EXISTS on_chain_settled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS on_chain_attempt_count INTEGER NOT NULL DEFAULT 0;

-- Partial index so a retry sweep can cheaply find unsettled trades.
CREATE INDEX IF NOT EXISTS idx_trades_on_chain_failed
  ON trades(on_chain_status)
  WHERE on_chain_status IN ('failed', 'partial');

-- ======================================
-- Recreate the three trade-writing RPCs so they return the new trade_id.
-- Every line of logic is identical to the prior version (014 / 015 / 018) —
-- the only change is RETURNING id on the trades insert + adding trade_id to
-- the jsonb result so the API handler can record on-chain status against
-- the exact row it just created.
-- ======================================

CREATE OR REPLACE FUNCTION execute_card_purchase(
  p_buyer_id    text,
  p_card_id     text,
  p_expected_price numeric,
  p_max_cards   int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_buyer        record;
  v_seller       record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id, is_listed, list_price
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id
   FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF NOT v_card.is_listed THEN RETURN jsonb_build_object('error', 'Card not listed', 'code', 'NOT_LISTED'); END IF;
  IF v_card.owner_id = p_buyer_id THEN RETURN jsonb_build_object('error', 'Can''t buy your own card', 'code', 'OWN_CARD'); END IF;
  IF v_card.list_price <> p_expected_price THEN RETURN jsonb_build_object('error', 'Price has changed', 'code', 'PRICE_CHANGED'); END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;

  IF v_buyer.balance < p_expected_price THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. You have $%s but need $%s.',
        round(v_buyer.balance, 2), round(p_expected_price, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', format('Max %s cards per user', p_max_cards), 'code', 'CARD_LIMIT');
  END IF;

  SELECT id, balance INTO v_seller FROM users WHERE id = v_card.owner_id FOR UPDATE;

  v_platform_fee  := round(p_expected_price * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_price - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_price WHERE id = p_buyer_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id, 'trade_buy', -p_expected_price, 'Bought card');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = v_card.owner_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (v_card.owner_id, 'trade_sell', v_seller_credit, 'Sold card');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id, v_card.owner_id, p_buyer_id, p_expected_price, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = p_buyer_id, is_listed = false, list_price = null, acquired_at = now()
   WHERE id = p_card_id;

  UPDATE offers SET status = 'expired' WHERE card_id = p_card_id AND status = 'pending';

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'seller_id',    v_card.owner_id,
    'player_id',    v_card.player_id,
    'price',        p_expected_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_card_purchase FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_card_purchase TO service_role;


CREATE OR REPLACE FUNCTION execute_offer_accept(
  p_seller_id      text,
  p_offer_id       text,
  p_card_id        text,
  p_expected_amount numeric,
  p_buyer_id       text,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_offer        record;
  v_buyer        record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;

  SELECT id, status, amount, buyer_id, expires_at INTO v_offer FROM offers WHERE id = p_offer_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'OFFER_NOT_FOUND'); END IF;
  IF v_offer.status <> 'pending' THEN RETURN jsonb_build_object('error', 'Offer no longer valid', 'code', 'OFFER_STALE'); END IF;
  IF v_offer.expires_at < now() THEN RETURN jsonb_build_object('error', 'Offer has expired', 'code', 'OFFER_EXPIRED'); END IF;
  IF v_offer.buyer_id <> p_buyer_id THEN RETURN jsonb_build_object('error', 'Buyer mismatch', 'code', 'BUYER_MISMATCH'); END IF;
  IF round(v_offer.amount::numeric, 2) <> round(p_expected_amount::numeric, 2) THEN
    RETURN jsonb_build_object('error', 'Offer amount mismatch', 'code', 'AMOUNT_MISMATCH');
  END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;

  IF v_buyer.balance < p_expected_amount THEN
    RETURN jsonb_build_object(
      'error', format('Buyer has insufficient balance ($%s available, $%s needed)',
        round(v_buyer.balance, 2), round(p_expected_amount, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', 'Buyer at max cards', 'code', 'CARD_LIMIT');
  END IF;

  v_platform_fee  := round(p_expected_amount * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_amount - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_amount WHERE id = p_buyer_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id, 'trade_buy', -p_expected_amount, 'Bought card via offer');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id, 'trade_sell', v_seller_credit, 'Sold card via offer');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id, p_seller_id, p_buyer_id, p_expected_amount, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = p_buyer_id, is_listed = false, list_price = null, acquired_at = now()
   WHERE id = p_card_id;

  UPDATE offers SET status = 'accepted' WHERE id = p_offer_id;
  UPDATE offers SET status = 'expired'
    WHERE card_id = p_card_id AND status = 'pending' AND id <> p_offer_id;

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'player_id',    v_card.player_id,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_offer_accept FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_offer_accept TO service_role;


CREATE OR REPLACE FUNCTION fill_open_offer(
  p_seller_id       text,
  p_offer_id        text,
  p_card_id         text,
  p_fee_rate        numeric DEFAULT 0.05,
  p_prize_share     numeric DEFAULT 0.5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer       record;
  v_card        record;
  v_price       numeric;
  v_fee         numeric;
  v_prize       numeric;
  v_seller_credit numeric;
  v_new_filled  int;
  v_trade_id    uuid;
BEGIN
  SELECT id, buyer_id, player_id, price_per_card, quantity, filled, status
    INTO v_offer FROM open_offers WHERE id = p_offer_id FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND'); END IF;
  IF v_offer.status <> 'open' THEN RETURN jsonb_build_object('error', 'Offer not available', 'code', 'NOT_OPEN'); END IF;
  IF v_offer.filled >= v_offer.quantity THEN RETURN jsonb_build_object('error', 'Offer already fully filled', 'code', 'ALREADY_FILLED'); END IF;

  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;
  IF v_card.player_id <> v_offer.player_id THEN RETURN jsonb_build_object('error', 'Card does not match offer player', 'code', 'PLAYER_MISMATCH'); END IF;

  v_price := v_offer.price_per_card;
  v_fee := round(v_price * p_fee_rate * 100) / 100;
  v_prize := round(v_fee * p_prize_share * 100) / 100;
  v_seller_credit := v_price - v_fee;

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id, p_seller_id, v_offer.buyer_id, v_price, v_fee, v_prize)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = v_offer.buyer_id, is_listed = false, list_price = null, acquired_at = now()
   WHERE id = p_card_id;

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id, 'trade_sell', v_seller_credit, 'Sold card via open offer');

  v_new_filled := v_offer.filled + 1;
  UPDATE open_offers
     SET filled = v_new_filled,
         status = CASE WHEN v_new_filled >= v_offer.quantity THEN 'filled' ELSE 'open' END
   WHERE id = p_offer_id;

  RETURN jsonb_build_object(
    'success', true,
    'trade_id', v_trade_id,
    'buyer_id', v_offer.buyer_id,
    'player_id', v_offer.player_id,
    'price', v_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;
-- Migration 022: Fix execute_barter_swap (missing from 017's uuid-cast sweep) and
-- surface a useful error when the ownership check fails.
--
-- Two issues being addressed:
--   1. The function compares `player_cards.owner_id` (uuid) with `p_giver_id`
--      / `p_receiver_id` (text) without explicit casts, same bug 017 fixed
--      across the other RPCs. Depending on the Postgres version this either
--      errors out or mis-evaluates.
--   2. The previous NOT_OWNER error returned only the card id, with no hint
--      about which user was checked or who actually owns the card — making
--      stale-counter scenarios (proposer sold a card between counter and
--      accept) impossible to diagnose from the frontend.

CREATE OR REPLACE FUNCTION execute_barter_swap(
  p_give_card_ids   text[],    -- card IDs moving from giver to receiver
  p_receive_card_ids text[],   -- card IDs moving from receiver to giver
  p_giver_id        text,      -- user giving p_give_card_ids
  p_receiver_id     text,      -- user giving p_receive_card_ids
  p_offer_id        text       -- barter offer to mark as accepted
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card record;
  cid text;
BEGIN
  -- Verify giver owns all give cards
  FOR cid IN SELECT unnest(p_give_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_giver_id::uuid THEN
      RETURN jsonb_build_object(
        'error', format('Card %s not owned by expected giver (expected %s, actual owner %s)',
          cid, p_giver_id, v_card.owner_id),
        'code', 'NOT_OWNER',
        'card_id', cid,
        'expected_owner', p_giver_id,
        'actual_owner', v_card.owner_id
      );
    END IF;
  END LOOP;

  -- Verify receiver owns all receive cards
  FOR cid IN SELECT unnest(p_receive_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_receiver_id::uuid THEN
      RETURN jsonb_build_object(
        'error', format('Card %s not owned by expected receiver (expected %s, actual owner %s)',
          cid, p_receiver_id, v_card.owner_id),
        'code', 'NOT_OWNER',
        'card_id', cid,
        'expected_owner', p_receiver_id,
        'actual_owner', v_card.owner_id
      );
    END IF;
  END LOOP;

  -- Transfer give cards → receiver
  UPDATE player_cards
     SET owner_id = p_receiver_id::uuid, acquired_at = now(), is_listed = false, list_price = null
   WHERE id = ANY(SELECT unnest(p_give_card_ids)::uuid);

  -- Transfer receive cards → giver
  UPDATE player_cards
     SET owner_id = p_giver_id::uuid, acquired_at = now(), is_listed = false, list_price = null
   WHERE id = ANY(SELECT unnest(p_receive_card_ids)::uuid);

  -- Mark barter as accepted
  UPDATE open_barter_offers SET status = 'accepted' WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_barter_swap FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_barter_swap TO service_role;
-- Migration 023: one-time Season Zero faucet
--
-- Day 1 moved the faucet to "once per user, forever" at the application layer.
-- That check was vulnerable to a TOCTOU race: two concurrent POSTs could both
-- observe zero prior claims, both credit $100, both insert a faucet transaction.
--
-- This migration enforces one-time-ness at the database layer via a unique
-- partial index and exposes an atomic RPC so route code doesn't have to
-- juggle consistency between the balance update and the transaction row.
--
-- Apply manually in the Supabase SQL editor (see SPRINT_PLAN.md Day 2).

-- 1. Unique partial index — one faucet row per user, period.
--    Uses IF NOT EXISTS so re-running the migration is safe.
CREATE UNIQUE INDEX IF NOT EXISTS idx_balance_transactions_faucet_unique
  ON balance_transactions(user_id)
  WHERE type = 'faucet';

-- 2. Atomic RPC: insert the transaction and increment the balance in a single
--    transaction. If the unique index blocks the insert (someone already
--    claimed), return { success: false, code: 'ALREADY_CLAIMED' }. If the user
--    doesn't exist, return { success: false, code: 'USER_NOT_FOUND' }.
--
--    Callers:
--      SELECT claim_season_zero_faucet(
--        p_user_id := '...'::uuid,
--        p_amount := 100,
--        p_description := 'Season Zero one-time $100 faucet'
--      );
CREATE OR REPLACE FUNCTION claim_season_zero_faucet(
  p_user_id UUID,
  p_amount NUMERIC,
  p_description TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance NUMERIC;
BEGIN
  -- Record the faucet transaction. Unique partial index raises 23505
  -- (unique_violation) on a second attempt.
  INSERT INTO balance_transactions (user_id, type, amount, description)
  VALUES (p_user_id, 'faucet', p_amount, p_description);

  -- Increment the user's balance. Returns NULL if the user doesn't exist,
  -- in which case we roll back by raising an exception the caller can catch.
  UPDATE users
     SET balance = COALESCE(balance, 0) + p_amount
   WHERE id = p_user_id
  RETURNING balance INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'balance', v_new_balance
  );
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ALREADY_CLAIMED'
    );
  WHEN SQLSTATE 'P0002' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'USER_NOT_FOUND'
    );
END;
$$;

-- 3. Make sure the anon + authenticated roles can invoke the function.
GRANT EXECUTE ON FUNCTION claim_season_zero_faucet(UUID, NUMERIC, TEXT) TO anon, authenticated, service_role;

COMMENT ON FUNCTION claim_season_zero_faucet IS
  'Atomic one-time faucet claim for Season Zero (WC 2026). Returns { success, balance } or { success: false, code }.';
-- Migration 024: admin audit log
--
-- Every call to an /api/admin/* endpoint writes one row. Lets us answer
-- "who touched what, when, and did it succeed?" after the fact. Fire-and-
-- forget from the route handler so audit failures don't break ops.
--
-- Payload is stored as a hash (never raw) — audit trail integrity without
-- putting secret-laden bodies in the DB.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint TEXT NOT NULL,
  -- Best-effort attribution: what kind of secret was used if known.
  secret_type TEXT,              -- 'admin_api' | 'cron' | 'unknown' | null
  ip TEXT,
  user_agent TEXT,
  payload_hash TEXT,             -- sha-256 of the JSON body
  result_status INT NOT NULL,
  error TEXT,
  request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Query pattern: "show me the last N admin calls" — index by created_at desc.
CREATE INDEX IF NOT EXISTS idx_admin_audit_log_created
  ON admin_audit_log (created_at DESC);

-- Query pattern: "show me all calls to a specific endpoint" — index by endpoint.
CREATE INDEX IF NOT EXISTS idx_admin_audit_log_endpoint
  ON admin_audit_log (endpoint, created_at DESC);

-- RLS: service role writes, no one else. No public reads.
ALTER TABLE admin_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_audit_service_only_write" ON admin_audit_log;
CREATE POLICY "admin_audit_service_only_write"
  ON admin_audit_log
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

COMMENT ON TABLE admin_audit_log IS
  'One row per /api/admin/* call. Payload stored as SHA-256 hash; never raw.';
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
-- Migration 026: extend cleanup_card_refs to handle listings and open barters
--
-- The previous definition (016) cleared squad slots, trade records, and
-- legacy offer/barter_offer_cards tables. Two gaps remained, handled by
-- application-level code with no atomicity guarantees:
--
--   1. If a burned card was LISTED, the listing flag stayed true on the
--      row being deleted — visible briefly as a stale listing on any UI
--      reading from a cached index.
--   2. If a burned card appeared in an open_barter_offer's offered_card_ids
--      (or as an accepted_card_id / counter_card_ids), the offer became
--      logically invalid. The route handler would then call
--      adjustBartersForRemovedCard() in a separate non-transactional pass.
--
-- This migration folds both into the RPC so every burn path is atomic.
-- Callers no longer need to invoke application-level barter cleanup.

CREATE OR REPLACE FUNCTION cleanup_card_refs(p_card_ids text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  cid uuid;
  col text;
  slot_columns text[] := ARRAY[
    'gk_card_id','def1_card_id','def2_card_id','def3_card_id','def4_card_id',
    'mid1_card_id','mid2_card_id','mid3_card_id','mid4_card_id',
    'fwd1_card_id','fwd2_card_id','fwd3_card_id',
    'bench1_card_id','bench2_card_id','bench3_card_id','captain_card_id'
  ];
BEGIN
  FOREACH cid IN ARRAY (SELECT array_agg(unnest::uuid) FROM unnest(p_card_ids)) LOOP
    -- 1. Clear squad slot references across every formation column.
    FOREACH col IN ARRAY slot_columns LOOP
      EXECUTE format('UPDATE squads SET %I = NULL WHERE %I = $1', col, col) USING cid;
    END LOOP;

    -- 2. NEW: unlist the card on player_cards so the soon-to-be-deleted
    --    row doesn't momentarily look listed. Harmless if already unlisted.
    BEGIN
      UPDATE player_cards
         SET is_listed = false,
             list_price = NULL
       WHERE id = cid
         AND is_listed = true;
    EXCEPTION WHEN undefined_column THEN
      -- Older schemas may not have these columns — skip.
    END;

    -- 3. Delete trade refs (on-delete-cascade covers most cases, but be
    --    explicit in case constraints haven't been migrated).
    DELETE FROM trades WHERE card_id = cid;

    -- 4. Delete legacy offer refs (pre-open_offers model).
    DELETE FROM offers WHERE card_id = cid;

    -- 5. Delete legacy barter_offer_cards links.
    BEGIN
      DELETE FROM barter_offer_cards WHERE card_id = cid;
    EXCEPTION WHEN undefined_table THEN
      -- Not present in all environments.
    END;

    -- 6. NEW: cancel open_barter_offers that reference this card anywhere.
    --    Cases:
    --      - offered_card_ids UUID[] contains cid
    --      - accepted_card_id equals cid
    --      - counter_card_ids UUID[] contains cid
    --    We cancel rather than delete so the history / notifications chain
    --    stays intact. Only touch rows that are still active ('open' or
    --    'accepted' pending settlement); leave already-declined/cancelled
    --    rows alone.
    BEGIN
      UPDATE open_barter_offers
         SET status = 'cancelled'
       WHERE status IN ('open', 'accepted')
         AND (
              cid = ANY(offered_card_ids)
           OR accepted_card_id = cid
           OR (counter_card_ids IS NOT NULL AND cid = ANY(counter_card_ids))
         );
    EXCEPTION WHEN undefined_table THEN
      -- open_barter_offers not created yet in this environment.
    WHEN undefined_column THEN
      -- Older schema — retry without counter_card_ids.
      UPDATE open_barter_offers
         SET status = 'cancelled'
       WHERE status IN ('open', 'accepted')
         AND (
              cid = ANY(offered_card_ids)
           OR accepted_card_id = cid
         );
    END;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION cleanup_card_refs FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cleanup_card_refs TO service_role;

COMMENT ON FUNCTION cleanup_card_refs IS
  'Atomically clear every FK + soft reference to a set of card IDs. Call before DELETE FROM player_cards.';
-- Migration 027: competition bootstrap for S26/27 multi-competition model
--
-- Adds a lightweight `competitions` table (seeded with the WC 2026 row) and
-- a `competition_id` column on `squads`. The defensive move lets us flip
-- S26/27 on as a data-only migration — every new competition is a new row
-- plus new squad inserts, no schema change, no code change.
--
-- See: SPRINT_PLAN.md "Architecture: The Competitions Model (S26/27+)" and
-- Day 8's "Competition model bootstrap" block (pulled forward to Day 3).
--
-- Apply manually in the Supabase SQL editor.

-- ---- competitions (minimal schema) ----
--
-- The full schema (participating_clubs JSONB, parent_competition_id, etc.)
-- lands in S26/27. For WC 2026 we only need id + name + date range so the
-- FK targets on squads + prize_distributions resolve.

CREATE TABLE IF NOT EXISTS competitions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('domestic', 'continental', 'world_cup', 'private')),
  season_id TEXT,
  start_date DATE,
  end_date DATE,
  participating_clubs JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT true,
  parent_competition_id TEXT REFERENCES competitions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed the single row for Season Zero. Squads / prize_distributions /
-- (future) competition_entries all default to this id.
INSERT INTO competitions (id, name, type, season_id, start_date, end_date, is_public)
VALUES ('wc2026', 'FIFA World Cup 2026', 'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE competitions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competitions_read_public" ON competitions;
CREATE POLICY "competitions_read_public"
  ON competitions FOR SELECT
  TO authenticated, anon
  USING (is_public = true);

DROP POLICY IF EXISTS "competitions_service_write" ON competitions;
CREATE POLICY "competitions_service_write"
  ON competitions FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

COMMENT ON TABLE competitions IS
  'All public + private competitions. WC 2026 seeded; S26/27 domestic leagues + UCL added later.';

-- ---- squads.competition_id ----
--
-- All existing rows backfill to 'wc2026'. New PK / UNIQUE pattern:
-- one squad per (user, competition) instead of one squad per user.
--
-- The (user_id) UNIQUE constraint created in 001 is replaced by a
-- composite (user_id, competition_id) unique. The surrogate `id` PK stays.

ALTER TABLE squads
  ADD COLUMN IF NOT EXISTS competition_id TEXT NOT NULL DEFAULT 'wc2026'
    REFERENCES competitions(id);

-- Drop the old single-column unique if present.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
     WHERE table_name = 'squads'
       AND constraint_name = 'squads_user_id_key'
  ) THEN
    ALTER TABLE squads DROP CONSTRAINT squads_user_id_key;
  END IF;
END $$;

-- Add composite uniqueness. Idempotent via IF NOT EXISTS pattern.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
     WHERE table_name = 'squads'
       AND constraint_name = 'squads_user_competition_unique'
  ) THEN
    ALTER TABLE squads
      ADD CONSTRAINT squads_user_competition_unique
      UNIQUE (user_id, competition_id);
  END IF;
END $$;

-- Helpful index for the hot path: "find this user's squad for this
-- competition". The unique index already satisfies this, but call it
-- out for anyone scanning schema docs.
CREATE INDEX IF NOT EXISTS idx_squads_user_competition
  ON squads (user_id, competition_id);

COMMENT ON COLUMN squads.competition_id IS
  'FK to competitions(id). WC squads are scoped by wc2026; S26/27 adds more.';
-- Migration 028: drop redundant squads index
--
-- Migration 027 added BOTH a UNIQUE constraint on (user_id, competition_id)
-- AND a separate CREATE INDEX on the same columns. Postgres creates an
-- implicit btree index for every UNIQUE constraint, so the explicit index
-- was a duplicate — wastes disk, slows writes, confuses the query planner.
--
-- Apply after 027.

DROP INDEX IF EXISTS idx_squads_user_competition;
-- Migration 029: user push subscriptions
--
-- Stores Web Push PushSubscription objects per user. One user can have
-- multiple subscriptions (different browsers / devices). A subscription
-- is identified by its endpoint (URL). Disabling a subscription flips
-- disabled_at rather than deleting — lets the dispatcher skip it while
-- keeping the history.
--
-- p256dh + auth are the keys needed to encrypt push payloads. They come
-- from the browser's PushManager.subscribe() result.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS user_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  disabled_at TIMESTAMPTZ,
  UNIQUE (endpoint)
);

-- Common query: "active subscriptions for this user".
CREATE INDEX IF NOT EXISTS idx_push_subs_user_active
  ON user_push_subscriptions (user_id)
  WHERE disabled_at IS NULL;

ALTER TABLE user_push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Users can read their own subscriptions (to show the "you're subscribed
-- on N devices" indicator in settings).
DROP POLICY IF EXISTS "push_subs_own_read" ON user_push_subscriptions;
CREATE POLICY "push_subs_own_read"
  ON user_push_subscriptions FOR SELECT
  TO authenticated
  USING (
    user_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
  );

-- All writes happen server-side (service role) via /api/push/*.
DROP POLICY IF EXISTS "push_subs_service_write" ON user_push_subscriptions;
CREATE POLICY "push_subs_service_write"
  ON user_push_subscriptions FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

COMMENT ON TABLE user_push_subscriptions IS
  'Web Push subscription per device. Dispatcher (src/lib/push-server.ts) fans out notifyUser() calls to every active subscription.';
-- Migration 030: onboarding state on users
--
-- Tracks whether a user has seen the first-run coach-mark walkthrough.
-- Client checks this on mount; if null, shows the walkthrough and POSTs
-- the current timestamp once the user either completes or dismisses.
--
-- Apply manually in the Supabase SQL editor.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

COMMENT ON COLUMN users.onboarding_completed_at IS
  'Set once the user finishes or dismisses the first-run coach marks. Null = new, show walkthrough.';

-- Backfill: every existing user is treated as already-onboarded so the
-- walkthrough only fires for accounts created AFTER this migration.
-- Avoids dropping a coach-marks modal on every active user's next load.
UPDATE users
   SET onboarding_completed_at = NOW()
 WHERE onboarding_completed_at IS NULL;
-- Migration 031: referral system
--
-- Adds a per-user short referral code + a table tracking referrer→referee
-- relationships. Each referee can only be recorded once (a user can't be
-- "referred" more than one time). Reward plumbing will queue packs into
-- prize_distributions as a separate S27+ effort; for WC we surface counts
-- + badge tiers only.
--
-- Apply manually in the Supabase SQL editor.

-- 1. Per-user ref code. Short, URL-safe, unique.
ALTER TABLE users ADD COLUMN IF NOT EXISTS ref_code TEXT;

-- Backfill any existing users that don't have a code yet. 8-char hex gives
-- 4 billion possibilities — collision risk is negligible at our scale, and
-- the UNIQUE constraint (added below) would throw on the rare collision.
UPDATE users
   SET ref_code = substr(md5(gen_random_uuid()::text), 1, 8)
 WHERE ref_code IS NULL;

-- Lock it down: unique, required, auto-generated on insert for new rows.
ALTER TABLE users ALTER COLUMN ref_code SET NOT NULL;
ALTER TABLE users ALTER COLUMN ref_code
  SET DEFAULT substr(md5(gen_random_uuid()::text), 1, 8);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
     WHERE table_name = 'users' AND constraint_name = 'users_ref_code_unique'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_ref_code_unique UNIQUE (ref_code);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_ref_code ON users(ref_code);

COMMENT ON COLUMN users.ref_code IS
  'Short URL-safe referral code. Exposed via /?ref=<code> and profile invite UI.';

-- 2. user_referrals. One row per successful referral (a signup that arrived
-- with a valid ?ref=<code>).
CREATE TABLE IF NOT EXISTS user_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ref_code TEXT,              -- the code that was used, stored for audit
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  first_trade_at TIMESTAMPTZ, -- set when the referee completes their first trade
  reward_delivered_at TIMESTAMPTZ,
  reward_ref TEXT,
  UNIQUE (referee_id)         -- each user can only be referred once
);

-- Common query: "how many referrals for this user?" → index referrer_id.
CREATE INDEX IF NOT EXISTS idx_user_referrals_referrer
  ON user_referrals (referrer_id, created_at DESC);

ALTER TABLE user_referrals ENABLE ROW LEVEL SECURITY;

-- Readers: service role (server-side queries via API). Users don't read
-- the raw table directly; they hit /api/referrals.
DROP POLICY IF EXISTS "user_referrals_service" ON user_referrals;
CREATE POLICY "user_referrals_service"
  ON user_referrals FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

COMMENT ON TABLE user_referrals IS
  'Tracks referrer → referee on signup. Each referee appears once; UNIQUE on referee_id enforces.';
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
-- Migration 033: fix RLS recursion on league_members + related policies
--
-- The policies introduced in 032 query `league_members` from within a
-- `league_members` SELECT policy (plus four others that `EXISTS` into
-- it). Postgres enforces RLS on the sub-query too, which triggers
-- "infinite recursion detected in policy for relation league_members"
-- the moment any non-service role reads any of the five tables.
--
-- The app today talks to the DB exclusively via the service_role client,
-- which bypasses RLS, so production is NOT exploding. But the policies
-- must be correct before any authenticated-client reads land (S26/27 UX).
--
-- Fix: a SECURITY DEFINER helper function that does the membership
-- lookup with RLS disabled (implicit for SECURITY DEFINER + owner =
-- postgres). Every policy delegates to it.
--
-- Apply manually in the Supabase SQL editor.

-- =============================================================
-- Helper: is the given Privy-authed caller a member of this league?
--
-- SECURITY DEFINER means the function runs as the definer (postgres),
-- NOT the caller, so the SELECT against league_members does not
-- re-trigger the caller's RLS policies. SET search_path prevents
-- search-path injection attacks (Supabase's standard hardening).
-- =============================================================
CREATE OR REPLACE FUNCTION is_league_member(p_league_id UUID, p_privy_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM league_members lm
      JOIN users u ON u.id = lm.user_id
     WHERE lm.league_id = p_league_id
       AND u.privy_id = p_privy_id
  );
$$;

-- Lock down execute: only authenticated + service_role can call it.
-- Anon shouldn't be probing league membership.
REVOKE EXECUTE ON FUNCTION is_league_member(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_league_member(UUID, TEXT) TO authenticated, service_role;

COMMENT ON FUNCTION is_league_member IS
  'Membership check for RLS policies. SECURITY DEFINER escapes caller RLS so policies can reference league_members without recursing.';

-- =============================================================
-- Re-create the five SELECT policies using the helper.
-- Same intent as 032, minus the recursion.
-- =============================================================

-- leagues: members OR anyone for public leagues
DROP POLICY IF EXISTS "leagues_read_members" ON leagues;
CREATE POLICY "leagues_read_members"
  ON leagues FOR SELECT TO authenticated
  USING (
    is_public = TRUE
    OR is_league_member(leagues.id, auth.uid()::text)
  );

-- league_members: visible to other members of the same league
DROP POLICY IF EXISTS "league_members_read_self" ON league_members;
CREATE POLICY "league_members_read_self"
  ON league_members FOR SELECT TO authenticated
  USING (
    is_league_member(league_members.league_id, auth.uid()::text)
  );

-- league_invites: only members see the invite roll
DROP POLICY IF EXISTS "league_invites_read_members" ON league_invites;
CREATE POLICY "league_invites_read_members"
  ON league_invites FOR SELECT TO authenticated
  USING (
    is_league_member(league_invites.league_id, auth.uid()::text)
  );

-- league_cards: members-only
DROP POLICY IF EXISTS "league_cards_read_members" ON league_cards;
CREATE POLICY "league_cards_read_members"
  ON league_cards FOR SELECT TO authenticated
  USING (
    is_league_member(league_cards.league_id, auth.uid()::text)
  );

-- league_trades: members-only
DROP POLICY IF EXISTS "league_trades_read_members" ON league_trades;
CREATE POLICY "league_trades_read_members"
  ON league_trades FOR SELECT TO authenticated
  USING (
    is_league_member(league_trades.league_id, auth.uid()::text)
  );
-- Migration 034: age gate + terms-of-service acceptance
--
-- Day 10 of the WC 2026 sprint. We surface an 18+ confirmation and an
-- explicit "free-to-play, no cash prizes during WC 2026" acknowledgement
-- on sign-up, and stamp two columns so we can prove we asked.
--
-- No hard block: the acknowledgement is informational (per your call,
-- no formal legal review this sprint). Users who dismiss the gate can
-- still use the app. The columns only matter if we later need to
-- demonstrate we put the notice in front of every account.
--
-- Apply manually in the Supabase SQL editor.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS age_confirmed_at TIMESTAMPTZ;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS tos_accepted_at TIMESTAMPTZ;

-- Partial indexes — we'll query "has this user seen the gate?" often
-- during onboarding and almost never on the negative side.
CREATE INDEX IF NOT EXISTS idx_users_age_confirmed
  ON users (age_confirmed_at) WHERE age_confirmed_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_users_tos_accepted
  ON users (tos_accepted_at) WHERE tos_accepted_at IS NOT NULL;

COMMENT ON COLUMN users.age_confirmed_at IS
  'Stamped when user checks the 18+ box on first onboarding pass. NULL = not yet asked.';
COMMENT ON COLUMN users.tos_accepted_at IS
  'Stamped when user accepts the free-to-play / no-cash-prizes WC 2026 notice.';
-- Migration 035: Re-add UUID casts to trade RPCs
--
-- Migration 021 recreated `execute_card_purchase`, `execute_offer_accept`,
-- and `fill_open_offer` to return `trade_id`, but in the rewrite it dropped
-- every `::uuid` cast that migration 017 had added. `player_cards.id`,
-- `users.id`, all `*_id` foreign keys, and `offers.id` are `uuid`, and the
-- RPC parameters are `text`. Postgres throws:
--   operator does not exist: uuid = text
-- …the moment any of those `WHERE id = p_*_id` / `UPDATE ... WHERE id = ...`
-- clauses runs, which the API route wraps as "Purchase failed. Please try
-- again." for the user. Barters kept working because migration 022 fixed
-- their RPCs separately.
--
-- This migration recreates the three trade RPCs with casts restored. Logic
-- is identical to 021 otherwise — RETURNING trade_id, balance updates,
-- offer cleanup, etc. are all preserved.

-- ============================================================
-- 1. EXECUTE_CARD_PURCHASE
-- ============================================================

CREATE OR REPLACE FUNCTION execute_card_purchase(
  p_buyer_id    text,
  p_card_id     text,
  p_expected_price numeric,
  p_max_cards   int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_buyer        record;
  v_seller       record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id, is_listed, list_price
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF NOT v_card.is_listed THEN RETURN jsonb_build_object('error', 'Card not listed', 'code', 'NOT_LISTED'); END IF;
  IF v_card.owner_id = p_buyer_id::uuid THEN RETURN jsonb_build_object('error', 'Can''t buy your own card', 'code', 'OWN_CARD'); END IF;
  IF v_card.list_price <> p_expected_price THEN RETURN jsonb_build_object('error', 'Price has changed', 'code', 'PRICE_CHANGED'); END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;

  IF v_buyer.balance < p_expected_price THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. You have $%s but need $%s.',
        round(v_buyer.balance, 2), round(p_expected_price, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id::uuid;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', format('Max %s cards per user', p_max_cards), 'code', 'CARD_LIMIT');
  END IF;

  SELECT id, balance INTO v_seller FROM users WHERE id = v_card.owner_id FOR UPDATE;

  v_platform_fee  := round(p_expected_price * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_price - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_price WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -p_expected_price, 'Bought card');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = v_card.owner_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (v_card.owner_id, 'trade_sell', v_seller_credit, 'Sold card');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, v_card.owner_id, p_buyer_id::uuid, p_expected_price, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = p_buyer_id::uuid, is_listed = false, list_price = null, acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE offers SET status = 'expired' WHERE card_id = p_card_id::uuid AND status = 'pending';

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'seller_id',    v_card.owner_id,
    'player_id',    v_card.player_id,
    'price',        p_expected_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_card_purchase FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_card_purchase TO service_role;

-- ============================================================
-- 2. EXECUTE_OFFER_ACCEPT
-- ============================================================

CREATE OR REPLACE FUNCTION execute_offer_accept(
  p_seller_id      text,
  p_offer_id       text,
  p_card_id        text,
  p_expected_amount numeric,
  p_buyer_id       text,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_offer        record;
  v_buyer        record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id::uuid THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;

  SELECT id, status, amount, buyer_id, expires_at INTO v_offer FROM offers WHERE id = p_offer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'OFFER_NOT_FOUND'); END IF;
  IF v_offer.status <> 'pending' THEN RETURN jsonb_build_object('error', 'Offer no longer valid', 'code', 'OFFER_STALE'); END IF;
  IF v_offer.expires_at < now() THEN RETURN jsonb_build_object('error', 'Offer has expired', 'code', 'OFFER_EXPIRED'); END IF;
  IF v_offer.buyer_id <> p_buyer_id::uuid THEN RETURN jsonb_build_object('error', 'Buyer mismatch', 'code', 'BUYER_MISMATCH'); END IF;
  IF round(v_offer.amount::numeric, 2) <> round(p_expected_amount::numeric, 2) THEN
    RETURN jsonb_build_object('error', 'Offer amount mismatch', 'code', 'AMOUNT_MISMATCH');
  END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;

  IF v_buyer.balance < p_expected_amount THEN
    RETURN jsonb_build_object(
      'error', format('Buyer has insufficient balance ($%s available, $%s needed)',
        round(v_buyer.balance, 2), round(p_expected_amount, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id::uuid;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', 'Buyer at max cards', 'code', 'CARD_LIMIT');
  END IF;

  v_platform_fee  := round(p_expected_amount * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_amount - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_amount WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -p_expected_amount, 'Bought card via offer');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via offer');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, p_buyer_id::uuid, p_expected_amount, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = p_buyer_id::uuid, is_listed = false, list_price = null, acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE offers SET status = 'accepted' WHERE id = p_offer_id::uuid;
  UPDATE offers SET status = 'expired'
    WHERE card_id = p_card_id::uuid AND status = 'pending' AND id <> p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'player_id',    v_card.player_id,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_offer_accept FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_offer_accept TO service_role;

-- ============================================================
-- 3. FILL_OPEN_OFFER
-- ============================================================

CREATE OR REPLACE FUNCTION fill_open_offer(
  p_seller_id       text,
  p_offer_id        text,
  p_card_id         text,
  p_fee_rate        numeric DEFAULT 0.05,
  p_prize_share     numeric DEFAULT 0.5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer       record;
  v_card        record;
  v_price       numeric;
  v_fee         numeric;
  v_prize       numeric;
  v_seller_credit numeric;
  v_new_filled  int;
  v_trade_id    uuid;
BEGIN
  SELECT id, buyer_id, player_id, price_per_card, quantity, filled, status
    INTO v_offer FROM open_offers WHERE id = p_offer_id::uuid FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND'); END IF;
  IF v_offer.status <> 'open' THEN RETURN jsonb_build_object('error', 'Offer not available', 'code', 'NOT_OPEN'); END IF;
  IF v_offer.filled >= v_offer.quantity THEN RETURN jsonb_build_object('error', 'Offer already fully filled', 'code', 'ALREADY_FILLED'); END IF;

  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id::uuid THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;
  IF v_card.player_id <> v_offer.player_id THEN RETURN jsonb_build_object('error', 'Card does not match offer player', 'code', 'PLAYER_MISMATCH'); END IF;

  v_price := v_offer.price_per_card;
  v_fee := round(v_price * p_fee_rate * 100) / 100;
  v_prize := round(v_fee * p_prize_share * 100) / 100;
  v_seller_credit := v_price - v_fee;

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, v_offer.buyer_id, v_price, v_fee, v_prize)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = v_offer.buyer_id, is_listed = false, list_price = null, acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via open offer');

  v_new_filled := v_offer.filled + 1;
  UPDATE open_offers
     SET filled = v_new_filled,
         status = CASE WHEN v_new_filled >= v_offer.quantity THEN 'filled' ELSE 'open' END
   WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success', true,
    'trade_id', v_trade_id,
    'buyer_id', v_offer.buyer_id,
    'player_id', v_offer.player_id,
    'price', v_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;
-- ============================================================
-- 036 — Platform revenue running total + backfill from history
-- ============================================================
-- Mirrors the existing `prize_pool` running total, but for the OTHER
-- half of the 5% marketplace fee — the platform-revenue share.
--
-- Why a separate table instead of just SUM()ing trades on read:
--   1. /api/marketplace is hot path; cheap point-read beats GROUP-BY.
--   2. Atomic AFTER-INSERT trigger keeps the running total in lock-
--      step with prize_pool's, so a single trade's fee accounting is
--      always coherent across both surfaces.
--   3. Future-proofs distribution mechanics — admin can withdraw
--      cumulative-vs-paid like the prize pool does.
--
-- The platform share per trade is `platform_fee - prize_pool_contribution`,
-- already computed inside the existing buy_card / fill_open_offer RPCs.
-- We don't add a new column — just derive it inside the trigger.

CREATE TABLE IF NOT EXISTS platform_revenue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  total_amount  NUMERIC(12,2) DEFAULT 0,
  total_paid    NUMERIC(12,2) DEFAULT 0,    -- cumulative withdrawals (operational + payroll)
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- Single-row pattern, same as prize_pool. Insert the row only on a fresh
-- DB so re-running the migration doesn't double up.
INSERT INTO platform_revenue (total_amount)
SELECT 0
WHERE NOT EXISTS (SELECT 1 FROM platform_revenue);

-- Backfill from existing trades. The platform share is what's left of
-- platform_fee after prize_pool_contribution is subtracted. WHERE
-- clause is required by Supabase's safe-updates guard.
UPDATE platform_revenue
SET total_amount = COALESCE((
      SELECT SUM(t.platform_fee - t.prize_pool_contribution)
      FROM trades t
    ), 0),
    updated_at = NOW()
WHERE id = (SELECT id FROM platform_revenue LIMIT 1);

-- Auto-update on every new trade. Mirrors update_prize_pool exactly,
-- including the WHERE clause that satisfies Supabase's safe-updates
-- guard (see migration 007 — this exact bug bit prize_pool first).
CREATE OR REPLACE FUNCTION update_platform_revenue()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE platform_revenue
  SET total_amount = total_amount + (NEW.platform_fee - NEW.prize_pool_contribution),
      updated_at = NOW()
  WHERE id = (SELECT id FROM platform_revenue LIMIT 1);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trade_updates_platform_revenue ON trades;
CREATE TRIGGER trade_updates_platform_revenue
  AFTER INSERT ON trades
  FOR EACH ROW EXECUTE FUNCTION update_platform_revenue();

-- RLS — same posture as prize_pool: anon can read totals, only the
-- service role mutates. The DB trigger executes under elevated
-- privileges so the running total still updates regardless of RLS.
ALTER TABLE platform_revenue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_revenue_select ON platform_revenue;
CREATE POLICY platform_revenue_select
  ON platform_revenue FOR SELECT
  USING (true);

-- No INSERT/UPDATE/DELETE policies → blocked for everyone except
-- service-role, which bypasses RLS by design.
-- ============================================================
-- 037 — Fix update_platform_revenue trigger (WHERE clause)
-- ============================================================
-- Migration 036 introduced update_platform_revenue() with an UPDATE
-- statement that had no WHERE clause. Supabase enforces a safe-
-- updates guard ("UPDATE requires a WHERE clause") which blocks the
-- trigger and aborts every marketplace trade with the same error
-- the user sees in the UI banner.
--
-- The same pattern bit prize_pool first — see migration 007. This
-- migration is the platform_revenue equivalent.
--
-- CREATE OR REPLACE means existing deployments get the fix in place
-- without dropping/re-creating the trigger or losing accumulated
-- totals. Re-running on a fresh DB is a no-op (migration 036 now
-- ships the corrected version inline).

CREATE OR REPLACE FUNCTION update_platform_revenue()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE platform_revenue
  SET total_amount = total_amount + (NEW.platform_fee - NEW.prize_pool_contribution),
      updated_at = NOW()
  WHERE id = (SELECT id FROM platform_revenue LIMIT 1);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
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
-- Migration 039: acquisition_price on player_cards + RPC updates
--
-- Tracks what the current owner paid for the card (cash purchases only).
-- Powers the unrealized-P&L line on the composite Market slide:
--   Bought $82 · floor $127 · +$45 (+55%)
--
-- NULL = no recorded buy price. That covers two cases:
--   * Pack-claimed cards (no purchase price exists)
--   * Barter-acquired cards (trades in kind, not cashable)
-- The UI surfaces NULL as "Pack-sourced · floor $X" — distinguishing
-- pack vs. barter would need a separate `acquisition_source` column;
-- for v0 we share the NULL state.
--
-- Recreates the three cash-purchase RPCs (execute_card_purchase,
-- execute_offer_accept, fill_open_offer) so the buy price flows onto
-- the card row at ownership-flip time. Recreates execute_barter_swap
-- to reset acquisition_price to NULL on barter swaps (so a card that
-- was "bought $80, then bartered" doesn't keep showing P&L against
-- the previous owner's price).
--
-- Apply manually in the Supabase SQL editor.

-- ---------------- player_cards.acquisition_price ----------------

ALTER TABLE player_cards
  ADD COLUMN IF NOT EXISTS acquisition_price NUMERIC(10,2);

COMMENT ON COLUMN player_cards.acquisition_price IS
  'Cash price the current owner paid. NULL for pack-claimed and barter-sourced cards. Reset on every ownership transfer.';

-- ============================================================
-- 1. EXECUTE_CARD_PURCHASE — buy a listed card
-- ============================================================
--
-- Parameter order changed historically: 014/021 had
-- (p_buyer_id, p_card_id, ...); 035 swapped to (p_card_id, p_buyer_id, ...).
-- Postgres' CREATE OR REPLACE refuses to rename positional parameters,
-- so DROP the existing function first regardless of which prior
-- version is installed (DROP IF EXISTS is a no-op if absent). The
-- type signature (text,text,numeric,int) is unchanged across versions.

DROP FUNCTION IF EXISTS execute_card_purchase(text, text, numeric, int);

CREATE OR REPLACE FUNCTION execute_card_purchase(
  p_card_id        text,
  p_buyer_id       text,
  p_expected_price numeric,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_buyer        record;
  v_seller       record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id, is_listed, list_price
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF NOT v_card.is_listed THEN RETURN jsonb_build_object('error', 'Card not listed', 'code', 'NOT_LISTED'); END IF;
  IF v_card.owner_id = p_buyer_id::uuid THEN RETURN jsonb_build_object('error', 'Can''t buy your own card', 'code', 'OWN_CARD'); END IF;
  IF v_card.list_price <> p_expected_price THEN RETURN jsonb_build_object('error', 'Price has changed', 'code', 'PRICE_CHANGED'); END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;

  IF v_buyer.balance < p_expected_price THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. You have $%s but need $%s.',
        round(v_buyer.balance, 2), round(p_expected_price, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id::uuid;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', format('Max %s cards per user', p_max_cards), 'code', 'CARD_LIMIT');
  END IF;

  SELECT id, balance INTO v_seller FROM users WHERE id = v_card.owner_id FOR UPDATE;

  v_platform_fee  := round(p_expected_price * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_price - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_price WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -p_expected_price, 'Bought card');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = v_card.owner_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (v_card.owner_id, 'trade_sell', v_seller_credit, 'Sold card');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, v_card.owner_id, p_buyer_id::uuid, p_expected_price, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  -- Stamp acquisition_price on the new ownership.
  UPDATE player_cards
     SET owner_id = p_buyer_id::uuid,
         is_listed = false,
         list_price = null,
         acquired_at = now(),
         acquisition_price = p_expected_price
   WHERE id = p_card_id::uuid;

  UPDATE offers SET status = 'expired' WHERE card_id = p_card_id::uuid AND status = 'pending';

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'seller_id',    v_card.owner_id,
    'player_id',    v_card.player_id,
    'price',        p_expected_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_card_purchase FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_card_purchase TO service_role;

-- ============================================================
-- 2. EXECUTE_OFFER_ACCEPT — seller accepts a buyer's offer
-- ============================================================
--
-- Same DROP-first dance as execute_card_purchase — defensive in case
-- a prior migration parked a different parameter naming.

DROP FUNCTION IF EXISTS execute_offer_accept(text, text, text, numeric, text, int);

CREATE OR REPLACE FUNCTION execute_offer_accept(
  p_seller_id      text,
  p_offer_id       text,
  p_card_id        text,
  p_expected_amount numeric,
  p_buyer_id       text,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_offer        record;
  v_buyer        record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id::uuid THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;

  SELECT id, status, amount, buyer_id, expires_at INTO v_offer FROM offers WHERE id = p_offer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'OFFER_NOT_FOUND'); END IF;
  IF v_offer.status <> 'pending' THEN RETURN jsonb_build_object('error', 'Offer no longer valid', 'code', 'OFFER_STALE'); END IF;
  IF v_offer.expires_at < now() THEN RETURN jsonb_build_object('error', 'Offer has expired', 'code', 'OFFER_EXPIRED'); END IF;
  IF v_offer.buyer_id <> p_buyer_id::uuid THEN RETURN jsonb_build_object('error', 'Buyer mismatch', 'code', 'BUYER_MISMATCH'); END IF;
  IF round(v_offer.amount::numeric, 2) <> round(p_expected_amount::numeric, 2) THEN
    RETURN jsonb_build_object('error', 'Offer amount mismatch', 'code', 'AMOUNT_MISMATCH');
  END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;

  IF v_buyer.balance < p_expected_amount THEN
    RETURN jsonb_build_object(
      'error', format('Buyer has insufficient balance ($%s available, $%s needed)',
        round(v_buyer.balance, 2), round(p_expected_amount, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id::uuid;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', 'Buyer at max cards', 'code', 'CARD_LIMIT');
  END IF;

  v_platform_fee  := round(p_expected_amount * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_amount - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_amount WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -p_expected_amount, 'Bought card via offer');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via offer');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, p_buyer_id::uuid, p_expected_amount, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = p_buyer_id::uuid,
         is_listed = false,
         list_price = null,
         acquired_at = now(),
         acquisition_price = p_expected_amount
   WHERE id = p_card_id::uuid;

  UPDATE offers SET status = 'accepted' WHERE id = p_offer_id::uuid;
  UPDATE offers SET status = 'expired'
    WHERE card_id = p_card_id::uuid AND status = 'pending' AND id <> p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'player_id',    v_card.player_id,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_offer_accept FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_offer_accept TO service_role;

-- ============================================================
-- 3. FILL_OPEN_OFFER — seller fills a player-level open buy order
-- ============================================================
--
-- Same DROP-first dance as the other two trade RPCs.

DROP FUNCTION IF EXISTS fill_open_offer(text, text, text, numeric, numeric);

CREATE OR REPLACE FUNCTION fill_open_offer(
  p_seller_id       text,
  p_offer_id        text,
  p_card_id         text,
  p_fee_rate        numeric DEFAULT 0.05,
  p_prize_share     numeric DEFAULT 0.5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer       record;
  v_card        record;
  v_price       numeric;
  v_fee         numeric;
  v_prize       numeric;
  v_seller_credit numeric;
  v_new_filled  int;
  v_trade_id    uuid;
BEGIN
  SELECT id, buyer_id, player_id, price_per_card, quantity, filled, status
    INTO v_offer FROM open_offers WHERE id = p_offer_id::uuid FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND'); END IF;
  IF v_offer.status <> 'open' THEN RETURN jsonb_build_object('error', 'Offer not available', 'code', 'NOT_OPEN'); END IF;
  IF v_offer.filled >= v_offer.quantity THEN RETURN jsonb_build_object('error', 'Offer already fully filled', 'code', 'ALREADY_FILLED'); END IF;

  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id::uuid THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;
  IF v_card.player_id <> v_offer.player_id THEN RETURN jsonb_build_object('error', 'Card does not match offer player', 'code', 'PLAYER_MISMATCH'); END IF;

  v_price := v_offer.price_per_card;
  v_fee := round(v_price * p_fee_rate * 100) / 100;
  v_prize := round(v_fee * p_prize_share * 100) / 100;
  v_seller_credit := v_price - v_fee;

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, v_offer.buyer_id, v_price, v_fee, v_prize)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = v_offer.buyer_id,
         is_listed = false,
         list_price = null,
         acquired_at = now(),
         acquisition_price = v_price
   WHERE id = p_card_id::uuid;

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via open offer');

  UPDATE open_offers
     SET filled = filled + 1,
         status = CASE WHEN filled + 1 >= quantity THEN 'filled' ELSE 'open' END
   WHERE id = p_offer_id::uuid
   RETURNING filled INTO v_new_filled;

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'player_id',    v_card.player_id,
    'price',        v_price,
    'seller_credit', v_seller_credit,
    'filled',        v_new_filled,
    'quantity',      v_offer.quantity
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;

-- ============================================================
-- 4. EXECUTE_BARTER_SWAP — reset acquisition_price on swap
-- ============================================================
--
-- Barters are trades in kind, no cash price. We explicitly reset
-- acquisition_price to NULL on both sides so a card that was bought
-- (with a real price) and then bartered doesn't carry stale P&L
-- against its barter recipient.

DROP FUNCTION IF EXISTS execute_barter_swap(text[], text[], text, text, text);

CREATE OR REPLACE FUNCTION execute_barter_swap(
  p_give_card_ids   text[],
  p_receive_card_ids text[],
  p_giver_id        text,
  p_receiver_id     text,
  p_offer_id        text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card record;
  cid text;
BEGIN
  FOR cid IN SELECT unnest(p_give_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_giver_id::uuid THEN
      RETURN jsonb_build_object(
        'error', format('Card %s not owned by expected giver (expected %s, actual owner %s)',
          cid, p_giver_id, v_card.owner_id),
        'code', 'NOT_OWNER',
        'card_id', cid,
        'expected_owner', p_giver_id,
        'actual_owner', v_card.owner_id
      );
    END IF;
  END LOOP;

  FOR cid IN SELECT unnest(p_receive_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_receiver_id::uuid THEN
      RETURN jsonb_build_object(
        'error', format('Card %s not owned by expected receiver (expected %s, actual owner %s)',
          cid, p_receiver_id, v_card.owner_id),
        'code', 'NOT_OWNER',
        'card_id', cid,
        'expected_owner', p_receiver_id,
        'actual_owner', v_card.owner_id
      );
    END IF;
  END LOOP;

  UPDATE player_cards
     SET owner_id = p_receiver_id::uuid,
         acquired_at = now(),
         is_listed = false,
         list_price = null,
         acquisition_price = NULL
   WHERE id = ANY(SELECT unnest(p_give_card_ids)::uuid);

  UPDATE player_cards
     SET owner_id = p_giver_id::uuid,
         acquired_at = now(),
         is_listed = false,
         list_price = null,
         acquisition_price = NULL
   WHERE id = ANY(SELECT unnest(p_receive_card_ids)::uuid);

  UPDATE open_barter_offers SET status = 'accepted' WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_barter_swap FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_barter_swap TO service_role;
-- Migration 040: pack_ordinal on player_cards
--
-- Each card carries the platform-wide ordinal of the pack-claim that
-- created it. Powers the "OPENED PACK #37" pack-provenance chip on the
-- composite Face slide for early-adopter cards (we cap the chip at the
-- first 100 packs in the UI; column itself is uncapped so future
-- mechanics — e.g. low-mint badges — can read it directly).
--
-- Set at insertion time in the pack-claim route. Never updated after,
-- so the ordinal travels with the card across trades / barters — it's
-- a property of the card-instance, not the current owner.
--
-- Backfill caveat: existing rows get the ordinal of their CURRENT
-- owner's pack (not the original claimer). For untraded cards that's
-- correct; for traded cards it's an approximation. Acceptable for v0
-- since the chip is purely cosmetic and only renders for ordinals
-- <= 100 anyway.
--
-- Apply manually in the Supabase SQL editor.

ALTER TABLE player_cards
  ADD COLUMN IF NOT EXISTS pack_ordinal INT;

COMMENT ON COLUMN player_cards.pack_ordinal IS
  'Platform-wide ordinal of the pack-claim this card came from (1-indexed). Set at insertion, never updated. Used for the OPENED PACK #N chip on early cards.';

-- Light index — we render the chip per-card on hot paths (modal open),
-- but the value is fetched alongside the rest of the row, so this is
-- mostly here for any future "show me all first-100-pack cards" query.
CREATE INDEX IF NOT EXISTS idx_player_cards_pack_ordinal
  ON player_cards(pack_ordinal) WHERE pack_ordinal IS NOT NULL;

-- ---------------- Backfill ----------------
-- Approximate per-user ordinal = row number over users with claimed
-- packs, ordered by created_at (no pack_claimed_at column exists in
-- the original schema; created_at is the closest proxy).
--
-- Skips cards that already have an ordinal (idempotent on re-runs).

WITH user_ordinal AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY created_at NULLS LAST, id) AS ord
    FROM users
   WHERE has_claimed_pack = true
)
UPDATE player_cards pc
   SET pack_ordinal = uo.ord
  FROM user_ordinal uo
 WHERE pc.owner_id = uo.id
   AND pc.pack_ordinal IS NULL;
-- Migration 041: competitions.phase + competition_entries
--
-- Continues the multi-competition bootstrap that 027 started. Three
-- additions, all idempotent:
--
--   1. competitions.phase — enum-style column tracking where the
--      competition is in its lifecycle. The S26/27 fee-routing table
--      reads this to attribute marketplace-fee shares between
--      domestic vs UCL pools (see SPRINT_PLAN.md "S26/27 Season Pool
--      mechanics"). For WC 2026 the phase advances 'group' →
--      'knockouts' → 'complete'.
--
--   2. competition_entries — many-to-many of users × competitions.
--      WC 2026 has implicit entry (every signup gets a wc2026 squad);
--      from S26/27 onward users opt into competitions individually
--      and entries gate which leaderboards / squads are scoped to
--      them. Backfilled with one wc2026 row per existing user.
--
--   3. RLS — users read their own entries; service role writes.
--
-- Apply manually in the Supabase SQL editor.

-- ---------------- competitions.phase ----------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competitions' AND column_name = 'phase'
  ) THEN
    ALTER TABLE competitions
      ADD COLUMN phase TEXT NOT NULL DEFAULT 'pre-start'
      CHECK (phase IN ('pre-start', 'group', 'knockouts', 'complete'));
  END IF;
END $$;

COMMENT ON COLUMN competitions.phase IS
  'Lifecycle stage: pre-start (sign-ups open, no fixtures) | group (group stage) | knockouts (post-group) | complete (paid out). S26/27 fee routing reads this column.';

-- WC 2026 starts in pre-start by default; flip to group once the
-- tournament kicks off. The actual flip happens via the existing
-- /api/admin/set-tournament-phase endpoint on cutover day. We seed
-- here only if the column was just created with the default.
UPDATE competitions
   SET phase = 'pre-start'
 WHERE id = 'wc2026' AND phase IS NULL;

-- ---------------- competition_entries ----------------

CREATE TABLE IF NOT EXISTS competition_entries (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  competition_id TEXT NOT NULL REFERENCES competitions(id),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, competition_id)
);

CREATE INDEX IF NOT EXISTS idx_competition_entries_competition
  ON competition_entries (competition_id);

COMMENT ON TABLE competition_entries IS
  'Users x competitions. WC 2026 is implicit (everyone joined); S26/27 onward, users opt in. Squads + leaderboards scope by competition_id; an entry gates participation.';

-- Backfill: every existing user is implicitly in wc2026 (they signed
-- up during Season Zero, so they got a wc2026 squad). ON CONFLICT
-- keeps the migration safe to re-run.
INSERT INTO competition_entries (user_id, competition_id)
SELECT id, 'wc2026' FROM users
ON CONFLICT (user_id, competition_id) DO NOTHING;

-- RLS
ALTER TABLE competition_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competition_entries_read_own" ON competition_entries;
CREATE POLICY "competition_entries_read_own"
  ON competition_entries FOR SELECT
  TO authenticated
  USING (user_id::text = auth.jwt()->>'sub' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "competition_entries_service_write" ON competition_entries;
CREATE POLICY "competition_entries_service_write"
  ON competition_entries FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);
-- Migration 042: extend competitions + seed the 6 WC competitions
--
-- The competitions table was bootstrapped in migration 027 with one row
-- ('wc2026'). The post-pivot world has eight competitions for WC: one
-- lineup competition (Vicente's Patience) and seven stat competitions.
-- Five of the seven are active at WC launch; two (Juninho's, Sergio's)
-- are placeholders that ship S26/27 — visible-but-disabled in the UI.
--
-- This migration:
--   1. Adds `is_active BOOLEAN` so the UI can hide placeholder comps.
--   2. Seeds the 8 WC competition rows. The legacy 'wc2026' row from
--      migration 027 is preserved and renamed to 'wc2026-vicentes' is
--      kept *separate* — we don't repurpose the umbrella row, we add
--      eight scoped rows alongside it. Squads / picks / scores /
--      pools / leaderboards reference the scoped ids.
--
-- The umbrella 'wc2026' row stays for any code that references "the
-- World Cup as a tournament" (e.g. tournament_state, prize_distributions
-- before the reward_type extension). New code references the scoped
-- comp ids.
--
-- Apply manually in the Supabase SQL editor.

-- ---- competitions.is_active ----

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competitions' AND column_name = 'is_active'
  ) THEN
    ALTER TABLE competitions
      ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true;
  END IF;
END $$;

COMMENT ON COLUMN competitions.is_active IS
  'Visible-and-active flag. Inactive competitions still exist in DB but the UI hides them (placeholder Juninho''s + Sergio''s during WC).';

-- ---- WC competition seed (8 scoped rows) ----
--
-- Naming convention: <tournament>-<comp>. The umbrella 'wc2026' row
-- from migration 027 is unchanged.
--
-- Type: 'world_cup' for the lineup comp (Vicente's), 'world_cup' for
-- the stat comps too — they all run during WC. Future continental /
-- domestic comps will use other type values.
--
-- Phase: defaults to 'pre-start' (set by migration 041 default).
--
-- is_active: true for the 6 active comps, false for Juninho's + Sergio's.

INSERT INTO competitions (id, name, type, season_id, start_date, end_date, is_public, is_active)
VALUES
  ('wc2026-vicentes',   'Vicente''s Patience',    'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-cristianos', 'Cristiano''s Verdict',   'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-lionels',    'Lionel''s Needle',       'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-lukas',      'Luka''s Lenses',         'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-ngolos',     'Ngolo''s Shield',        'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-thibauts',   'Thibaut''s Wall',        'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, true),
  ('wc2026-juninhos',   'Juninho''s Gambit',      'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, false),
  ('wc2026-sergios',    'Sergio''s Gamble',       'world_cup', 'wc2026', DATE '2026-06-11', DATE '2026-07-19', true, false)
ON CONFLICT (id) DO NOTHING;

-- ---- Backfill competition_entries for existing users ----
--
-- Migration 041 creates competition_entries. If 041 hasn't been applied
-- yet, this backfill skips silently — when 041 finally runs, it'll do
-- its own backfill into 'wc2026', and a re-run of 042 (idempotent) will
-- then populate the scoped rows.
--
-- With 8 scoped rows now seeded, opt every existing user into the 6
-- active comps (placeholders stay opt-out — users can't enter Juninho's
-- or Sergio's until S26/27).
--
-- New users get this entry list at signup via /api/user POST.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = 'competition_entries'
  ) THEN
    INSERT INTO competition_entries (user_id, competition_id)
    SELECT u.id, c.id
      FROM users u
      CROSS JOIN competitions c
     WHERE c.id IN (
       'wc2026-vicentes',
       'wc2026-cristianos',
       'wc2026-lionels',
       'wc2026-lukas',
       'wc2026-ngolos',
       'wc2026-thibauts'
     )
    ON CONFLICT (user_id, competition_id) DO NOTHING;
  END IF;
END $$;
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
-- Migration 045: competition_scores — per-user, per-comp, per-round scores
--
-- Replaces the legacy approach of stuffing per-comp totals on the
-- users table (group_stage_points, knockout_points, etc.). One row per
-- (user × competition × round) cleanly scales to N comps without
-- column ballooning.
--
-- Hot read paths:
--   * Leaderboard: top-N for (competition_id, round_id) — primary index
--     supports this directly.
--   * Personal: "my scores in this comp across rounds" — secondary
--     index on (user_id, competition_id) with round_id as range.
--   * Cumulative: SUM(points) WHERE competition_id = X AND user_id = Y.
--     Computed at read time during WC (8 rounds max — cheap aggregation).
--     Materialize at S26/27 if the row count grows.
--
-- Writes:
--   * Scoring pipeline writes one row per (user, comp, round) at end
--     of each round. Idempotent — re-running with same input replaces
--     the existing row via INSERT ... ON CONFLICT DO UPDATE.
--   * Rank is computed at settlement and written separately by the
--     settlement engine; the pipeline doesn't touch it.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS competition_scores (
  competition_id TEXT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  round_id TEXT NOT NULL REFERENCES competition_rounds(id) ON DELETE CASCADE,
  points NUMERIC(10,1) NOT NULL DEFAULT 0,
  rank INTEGER,                                  -- Computed at settlement; nullable until then
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (competition_id, user_id, round_id)
);

-- Leaderboard hot path: rank by points DESC for a (comp, round). The
-- pipeline reads this index when computing rank at settlement, and
-- the leaderboard API reads it for every page request.
CREATE INDEX IF NOT EXISTS idx_competition_scores_leaderboard
  ON competition_scores (competition_id, round_id, points DESC);

-- User-side: "my scores in this comp across all rounds". Drives the
-- Profile Earnings sub-section + the Team page's per-round logs chart.
CREATE INDEX IF NOT EXISTS idx_competition_scores_user_comp
  ON competition_scores (user_id, competition_id);

COMMENT ON TABLE competition_scores IS
  'Per-user, per-comp, per-round scores. Pipeline writes at end of each round; settlement writes rank.';
COMMENT ON COLUMN competition_scores.rank IS
  'Computed at end-of-round settlement. NULL until then.';

-- ---- RLS ----
--
-- Read: anyone can read scores (leaderboards are public).
-- Write: service role only (pipeline + settlement).

ALTER TABLE competition_scores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competition_scores_read_public" ON competition_scores;
CREATE POLICY "competition_scores_read_public"
  ON competition_scores FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "competition_scores_service_write" ON competition_scores;
CREATE POLICY "competition_scores_service_write"
  ON competition_scores FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);
-- Migration 046: competition_prize_pools — per-comp accrued pool tracking
--
-- Each active competition has its own prize pool, fed by a slice of
-- the marketplace fee. Per the design:
--   * Total fee per trade: 6% (was 5%; bumped at S26/27 RPC update)
--   * 1% → platform_revenue (existing flow)
--   * 1.5% → Vicente's pool (lineup competition)
--   * 0.5% × 5 = 2.5% → split equally across the 5 active stat comps
--   * 0.5% × 2 = 1% → routed back to platform_revenue (Juninho's +
--     Sergio's are placeholders during WC; mock-USDC has no S26/27
--     carry, so their share is absorbed rather than accrued)
--
-- This migration creates only the schema. The fee distribution trigger
-- lives in 047. The RPC update that bumps the trade fee from 5% to 6%
-- and populates `competition_pool_contribution` on trades is a
-- separate Phase 2 step in WC_BUILD_PLAN.md.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS competition_prize_pools (
  competition_id TEXT PRIMARY KEY REFERENCES competitions(id) ON DELETE CASCADE,
  accrued_usdc NUMERIC(12,2) NOT NULL DEFAULT 0,             -- Cumulative inflow from fees
  paid_out_usdc NUMERIC(12,2) NOT NULL DEFAULT 0,            -- Cumulative outflow at settlements
  pending_payout_usdc NUMERIC(12,2) NOT NULL DEFAULT 0,      -- Computed but not yet airdropped
  last_settled_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE competition_prize_pools IS
  'Per-comp accrued pool. Inflow from trade-fee trigger (047); outflow from settlement engine (Phase 6).';
COMMENT ON COLUMN competition_prize_pools.accrued_usdc IS
  'Cumulative pool inflow since competition started. Includes both paid-out and pending.';
COMMENT ON COLUMN competition_prize_pools.pending_payout_usdc IS
  'Settled but not yet airdropped. Drains as the payout worker delivers.';

-- ---- Seed: one row per active comp + placeholders ----
--
-- Pre-create rows for ALL 8 WC competitions (active + placeholder) so
-- the trigger can UPDATE rather than INSERT-OR-UPDATE. Placeholder
-- pools stay at $0 during WC because the fee trigger routes their
-- share to platform_revenue instead. They're here for completeness +
-- the post-WC reset that activates them at S26/27.

INSERT INTO competition_prize_pools (competition_id)
SELECT id
  FROM competitions
 WHERE id IN (
   'wc2026-vicentes',
   'wc2026-cristianos',
   'wc2026-lionels',
   'wc2026-lukas',
   'wc2026-ngolos',
   'wc2026-thibauts',
   'wc2026-juninhos',
   'wc2026-sergios'
 )
ON CONFLICT (competition_id) DO NOTHING;

-- ---- updated_at trigger ----

CREATE OR REPLACE FUNCTION competition_prize_pools_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS competition_prize_pools_updated_at ON competition_prize_pools;
CREATE TRIGGER competition_prize_pools_updated_at
  BEFORE UPDATE ON competition_prize_pools
  FOR EACH ROW EXECUTE FUNCTION competition_prize_pools_set_updated_at();

-- ---- RLS ----
--
-- Read: public (pool widgets render on Leaderboard + Profile + carousel).
-- Write: service role only (trigger executes under elevated privs).

ALTER TABLE competition_prize_pools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competition_prize_pools_read_public" ON competition_prize_pools;
CREATE POLICY "competition_prize_pools_read_public"
  ON competition_prize_pools FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "competition_prize_pools_service_write" ON competition_prize_pools;
CREATE POLICY "competition_prize_pools_service_write"
  ON competition_prize_pools FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);
-- Migration 047: competition pool fee trigger
--
-- Adds the trade column + trigger that routes the per-competition slice
-- of each marketplace fee into competition_prize_pools.
--
-- Fee structure (target after RPC update — see WC_BUILD_PLAN.md Phase 2):
--
--   Total fee per trade: 6% of trade.price
--     1.0% → platform_revenue                                (existing)
--     1.5% → wc2026-vicentes pool                            (this migration)
--     0.5% × 5 → 5 active stat-comp pools                    (this migration)
--     0.5% × 2 → platform_revenue (placeholder absorption)   (this migration)
--
-- The placeholder pools (Juninho's, Sergio's) accrue $0 during WC because
-- mock-USDC has no S26/27 carry-over. Their share is routed back to
-- platform_revenue instead. When those comps activate at S26/27 with
-- real USDC, the trigger will be updated to start filling their pools.
--
-- This migration installs the trigger machinery. The buy_card and
-- fill_open_offer RPCs (in migration 014, modified across 015/018/035)
-- still compute a 5% fee total on trade.platform_fee. They need a
-- separate update to:
--   1. Bump fee from 5% to 6%
--   2. Populate the new trades.competition_pool_contribution column
--
-- Until that RPC update lands, competition_pool_contribution is 0 on
-- every trade and the per-comp pools stay flat. The trigger is wired
-- but inert. This is intentional — it lets us test the trigger plumbing
-- without changing trade economics during Phase 1.
--
-- Apply manually in the Supabase SQL editor.

-- ---- trades.competition_pool_contribution ----
--
-- Existing fee columns on trades:
--   * platform_fee — total platform take (5% of price today)
--   * prize_pool_contribution — slice of platform_fee going to legacy
--     prize_pool (currently 2.5% of price)
--
-- New column captures the slice destined for per-comp pools. The RPC
-- update will set this to 4% of price (1.5% Vicente's + 2.5% across
-- 5 active stat comps). Defaults to 0 so existing rows + transitional
-- trades behave correctly.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'trades' AND column_name = 'competition_pool_contribution'
  ) THEN
    ALTER TABLE trades
      ADD COLUMN competition_pool_contribution NUMERIC(10,2) NOT NULL DEFAULT 0;
  END IF;
END $$;

COMMENT ON COLUMN trades.competition_pool_contribution IS
  'Sum of competition pool contributions from this trade. Distributed to active comp pools by the update_competition_pools trigger.';

-- ---- update_competition_pools trigger ----
--
-- Distributes trade.competition_pool_contribution across the 6 active
-- WC competitions:
--   * 1.5% (=37.5% of contribution) → Vicente's
--   * 0.5% × 5 = 2.5% (=62.5% of contribution split 5 ways) → stat comps
--
-- Reading the RPC's contribution column directly (rather than recomputing
-- from price) decouples this trigger from fee policy — the RPC owns
-- the percentage decisions, the trigger just routes.

CREATE OR REPLACE FUNCTION update_competition_pools()
RETURNS TRIGGER AS $$
DECLARE
  vicentes_share NUMERIC(10,2);
  stat_share_each NUMERIC(10,2);
BEGIN
  -- No-op when contribution is zero (e.g. barters, transitional trades).
  IF NEW.competition_pool_contribution IS NULL OR NEW.competition_pool_contribution <= 0 THEN
    RETURN NEW;
  END IF;

  -- 1.5% / (1.5% + 2.5%) = 37.5% to Vicente's
  vicentes_share := ROUND(NEW.competition_pool_contribution * 0.375, 2);

  -- Remaining 62.5% split equally across 5 active stat comps = 12.5% each.
  stat_share_each := ROUND(NEW.competition_pool_contribution * 0.125, 2);

  -- Vicente's
  UPDATE competition_prize_pools
     SET accrued_usdc = accrued_usdc + vicentes_share,
         updated_at = NOW()
   WHERE competition_id = 'wc2026-vicentes';

  -- 5 active stat comps (NOT Juninho's / Sergio's — those accrue $0)
  UPDATE competition_prize_pools
     SET accrued_usdc = accrued_usdc + stat_share_each,
         updated_at = NOW()
   WHERE competition_id IN (
     'wc2026-cristianos',
     'wc2026-lionels',
     'wc2026-lukas',
     'wc2026-ngolos',
     'wc2026-thibauts'
   );

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trade_updates_competition_pools ON trades;
CREATE TRIGGER trade_updates_competition_pools
  AFTER INSERT ON trades
  FOR EACH ROW EXECUTE FUNCTION update_competition_pools();

COMMENT ON FUNCTION update_competition_pools() IS
  'Distributes trades.competition_pool_contribution across the 6 active WC comps (37.5% Vicente''s + 12.5% each to 5 stat comps). Placeholder comps (Juninho''s, Sergio''s) absorb to platform_revenue via the RPC, not here.';
-- Migration 048: extend prize_distributions.reward_type with 'usdc'
--
-- Migration 025 created prize_distributions for Season Zero rewards
-- (packs + Elite cards). With the 6-comp pivot, settlements now also
-- pay test-USDC at end-of-group + end-of-final. The reward_type CHECK
-- needs to allow 'usdc' so settlement rows write cleanly.
--
-- New columns added too:
--   * `competition_id` — which comp paid this out (FK to competitions).
--     The legacy 'pack' / 'elite_card' rows from prize_distributions
--     created in migration 025 don't have a comp_id (they're WC-wide
--     rewards), so the column is nullable.
--   * `amount_usdc` — payout amount for usdc-type rewards. NULL for
--     pack/elite_card.
--   * `wallet_address` — destination address for the USDC airdrop.
--     Captured at settlement time so retries don't re-resolve from
--     the user's current wallet (which could rotate via Privy).
--   * `tx_hash` — on-chain transaction hash from the MockUSDC transfer.
--     Filled by the payout worker when delivery succeeds.
--
-- The phase CHECK is also extended: settlement runs at end-of-group
-- (existing 'group' value) and end-of-final ('final' value). Both
-- pre-exist; no change needed there.
--
-- Apply manually in the Supabase SQL editor.

-- ---- Drop and re-create the CHECK constraint to allow 'usdc' ----

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.constraint_column_usage
     WHERE table_name = 'prize_distributions'
       AND constraint_name = 'prize_distributions_reward_type_check'
  ) THEN
    ALTER TABLE prize_distributions
      DROP CONSTRAINT prize_distributions_reward_type_check;
  END IF;
END $$;

ALTER TABLE prize_distributions
  ADD CONSTRAINT prize_distributions_reward_type_check
  CHECK (reward_type IN ('pack', 'elite_card', 'elite_bundle', 'usdc'));

-- ---- New columns for USDC payouts ----

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'competition_id'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN competition_id TEXT REFERENCES competitions(id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'amount_usdc'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN amount_usdc NUMERIC(12,2);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'wallet_address'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN wallet_address TEXT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'tx_hash'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN tx_hash TEXT;
  END IF;
END $$;

COMMENT ON COLUMN prize_distributions.competition_id IS
  'Which competition paid this distribution. Nullable for legacy WC-wide pack/elite_card rewards.';
COMMENT ON COLUMN prize_distributions.amount_usdc IS
  'Payout amount in mock-USDC for reward_type=usdc rows. NULL for pack/elite_card.';
COMMENT ON COLUMN prize_distributions.wallet_address IS
  'Destination address captured at settlement time. Stable for retries even if Privy rotates the user''s wallet.';
COMMENT ON COLUMN prize_distributions.tx_hash IS
  'On-chain MockUSDC transfer tx hash. Set by the payout worker on successful delivery.';

-- ---- Helpful indexes for settlement + payout-worker hot paths ----

-- Worker: "give me all queued usdc rows to deliver". Filter by status
-- + reward_type so the existing user-status index doesn't carry the
-- whole queue.
CREATE INDEX IF NOT EXISTS idx_prize_distributions_queued_usdc
  ON prize_distributions (reward_type, status)
  WHERE reward_type = 'usdc' AND status = 'queued';

-- Settlement: "all USDC payouts for this comp + phase". Drives the
-- Profile Earnings sub-section + the per-comp settlement detail modal.
CREATE INDEX IF NOT EXISTS idx_prize_distributions_comp_phase
  ON prize_distributions (competition_id, phase)
  WHERE competition_id IS NOT NULL;
-- Migration 049: paid-API stat columns on match_scores
--
-- The 6-comp pivot's scorers (Cristiano's, Luka's, Ngolo's, Thibaut's
-- via clean-sheet, etc.) consume stats that aren't in the free
-- football-data.org tier. RawMatchStats was extended in Phase 2
-- (src/lib/scoring.ts) with six new fields; this migration mirrors
-- those columns onto match_scores so the pipeline can persist them
-- once paid API is wired.
--
-- All fields default to 0 — free-tier matches leave them at 0, and
-- the corresponding stat-comp scorers produce 0 points until paid
-- data lands. No behavior change to existing users / queries.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'match_scores' AND column_name = 'goals_in_box'
  ) THEN
    ALTER TABLE match_scores
      ADD COLUMN goals_in_box INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN goals_outside_box INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN freekick_goals INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN penalty_goals INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN big_chances_created INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN goal_line_clearances INTEGER NOT NULL DEFAULT 0;
  END IF;
END $$;

COMMENT ON COLUMN match_scores.goals_in_box IS
  'Goals from inside the box. Cristiano''s Verdict: 3 pts each. Paid-API only — 0 on free-tier matches.';
COMMENT ON COLUMN match_scores.goals_outside_box IS
  'Goals from outside the box. Cristiano''s Verdict: 4 pts each. Paid-API only.';
COMMENT ON COLUMN match_scores.freekick_goals IS
  'Free-kick goals (subset of goals). Cristiano''s Verdict: 5 pts each. Paid-API only.';
COMMENT ON COLUMN match_scores.penalty_goals IS
  'Penalty goals (subset of goals). Cristiano''s Verdict: 2 pts each. Paid-API only.';
COMMENT ON COLUMN match_scores.big_chances_created IS
  'Big chances created (separate from chances_created). Luka''s Lenses: 5 pts each. Paid-API only.';
COMMENT ON COLUMN match_scores.goal_line_clearances IS
  'Clearances made on the goal-line (subset of clearances). Ngolo''s Shield: 3 pts each. Paid-API only.';
-- Migration 050: round-lock notification idempotency flags
--
-- The round-lock-reminder cron (/api/cron/round-lock-reminders) fires
-- two pushes per round per user — one when lock_at is < 2h away, one
-- when < 1h. Without idempotency, a cron that runs every 15 min would
-- re-send each push 4-8 times.
--
-- These columns mark when the cron has dispatched at each threshold.
-- Cron skips a round whose flag is set; clearing the flag (admin tool)
-- re-arms the alert.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competition_rounds'
       AND column_name = 'lock_2h_notified_at'
  ) THEN
    ALTER TABLE competition_rounds
      ADD COLUMN lock_2h_notified_at TIMESTAMPTZ,
      ADD COLUMN lock_1h_notified_at TIMESTAMPTZ;
  END IF;
END $$;

COMMENT ON COLUMN competition_rounds.lock_2h_notified_at IS
  'Set when the 2h-before-lock push has been dispatched for this round. NULL = un-armed.';
COMMENT ON COLUMN competition_rounds.lock_1h_notified_at IS
  'Set when the 1h-before-lock push has been dispatched for this round. NULL = un-armed.';

-- Index for the cron's hot path — find rounds whose lock_at is within
-- the threshold window but haven't been flagged yet.
CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_2h
  ON competition_rounds (lock_at)
  WHERE lock_2h_notified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_1h
  ON competition_rounds (lock_at)
  WHERE lock_1h_notified_at IS NULL;
-- Migration 051: users.last_seen_at — drives welcome-back popup
--
-- The welcome-back popup (design spec round 5) fires once per session
-- when a user returns after >7 days idle. The popup needs a
-- timestamp to compare against — last_seen_at gets touched on every
-- authenticated request via middleware.
--
-- Column nullable for new users (no last visit yet → first signed-in
-- request bootstraps the value).
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'last_seen_at'
  ) THEN
    ALTER TABLE users
      ADD COLUMN last_seen_at TIMESTAMPTZ;
  END IF;
END $$;

COMMENT ON COLUMN users.last_seen_at IS
  'Last authenticated request timestamp. Welcome-back popup fires when (now - last_seen_at) > 7 days.';

-- Backfill existing users — set to created_at so the popup doesn't
-- fire on first login post-migration. New users get NULL until their
-- first authenticated request.
UPDATE users
   SET last_seen_at = created_at
 WHERE last_seen_at IS NULL;
-- Migration 052: Bump marketplace fee 5% → 6% and retire the inert
--                per-trade per-comp split.
--
-- Background
-- ----------
-- Pre-pivot: 5% fee, half (2.5%) to single prize_pool, half to platform.
-- Pivot target (post-this-migration): 6% fee, 5% to TeamFootyRewardsPool
-- (single contract), 1% to platform. The pool contract's settleCycle()
-- handles the per-comp split on-chain at end-of-cycle — we no longer
-- split per-trade.
--
-- Migration 047 wired a `competition_pool_contribution` column + a
-- trigger that distributed it across competition_prize_pools per trade.
-- That trigger has been inert since 047 (the column has been zero on
-- every row because the RPCs never populated it). With the redesign
-- this whole code path is dead — it's replaced by the on-chain pool
-- contract.
--
-- This migration:
--   1. Updates execute_card_purchase, execute_offer_accept, and
--      fill_open_offer to compute fees as 6% / (5/6) so:
--        platform_fee              = price × 0.06
--        prize_pool_contribution   = price × 0.05   (5% — funds the
--                                                    on-chain pool)
--        platform share            = price × 0.01   (1% — to platform_revenue)
--      `prize_pool_contribution` keeps its name + column; the value's
--      meaning shifts from "2.5% to legacy single pool" to "5% to
--      rewards pool". The platform_revenue trigger (mig 036) already
--      computes platform = platform_fee - prize_pool_contribution, so
--      the math reconciles automatically.
--   2. Drops trigger trade_updates_competition_pools and the
--      update_competition_pools function.
--   3. Drops the competition_pool_contribution column from trades.
--
-- IMPORTANT: After this migration, competition_prize_pools.accrued_usdc
-- will no longer auto-update. The on-chain pool contract is the source
-- of truth for cycle balances; UI projections compute per-comp shares
-- from the on-chain pool balance × the cycle's share-bps configuration.
-- A follow-up migration (or API change) should backfill / repurpose
-- competition_prize_pools.accrued_usdc as a cached snapshot.
--
-- Apply manually in the Supabase SQL editor.

-- ============================================================
-- 1. Drop the inert trigger + function
-- ============================================================

DROP TRIGGER IF EXISTS trade_updates_competition_pools ON trades;
DROP FUNCTION IF EXISTS update_competition_pools();

-- ============================================================
-- 2. Drop the unused column
-- ============================================================
--
-- Safe because (a) it's been zero on every row since mig 047 introduced
-- it, and (b) no application code reads it (verified via grep on src/).

ALTER TABLE trades DROP COLUMN IF EXISTS competition_pool_contribution;

-- ============================================================
-- 3. Re-create the trade RPCs with the new fee math
-- ============================================================
--
-- Defaults bumped to (0.06, 5/6) so any caller that forgets to pass
-- p_fee_rate / p_prize_share gets the post-pivot economics. Application
-- code (src/app/api/marketplace/route.ts) was updated to pass the new
-- constants from MARKETPLACE_FEE_RATE / PRIZE_POOL_FEE_SHARE.
--
-- DROP FUNCTION first because CREATE OR REPLACE refuses to change
-- parameter NAMES even when types match. Earlier migrations
-- (014/017/018/021/035) shipped these RPCs with parameter names that
-- have diverged across the chain; rather than match each one
-- individually we drop and recreate. CASCADE not needed — nothing in
-- the schema references these by signature.

DROP FUNCTION IF EXISTS execute_card_purchase(text, text, numeric, int);
DROP FUNCTION IF EXISTS execute_card_purchase(text, text, numeric);
DROP FUNCTION IF EXISTS execute_offer_accept(text, text, text, numeric, text, int);
DROP FUNCTION IF EXISTS execute_offer_accept(text, text, text, numeric, text);
DROP FUNCTION IF EXISTS fill_open_offer(text, text, text, numeric, numeric);
DROP FUNCTION IF EXISTS fill_open_offer(text, text, text);

-- ── execute_card_purchase ───────────────────────────────────

CREATE FUNCTION execute_card_purchase(
  p_buyer_id    text,
  p_card_id     text,
  p_expected_price numeric,
  p_max_cards   int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_buyer        record;
  v_seller       record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id, is_listed, list_price
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF NOT v_card.is_listed THEN RETURN jsonb_build_object('error', 'Card not listed', 'code', 'NOT_LISTED'); END IF;
  IF v_card.owner_id = p_buyer_id::uuid THEN RETURN jsonb_build_object('error', 'Can''t buy your own card', 'code', 'OWN_CARD'); END IF;
  IF v_card.list_price <> p_expected_price THEN RETURN jsonb_build_object('error', 'Price has changed', 'code', 'PRICE_CHANGED'); END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;

  IF v_buyer.balance < p_expected_price THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. You have $%s but need $%s.',
        round(v_buyer.balance, 2), round(p_expected_price, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id::uuid;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', format('Max %s cards per user', p_max_cards), 'code', 'CARD_LIMIT');
  END IF;

  SELECT id, balance INTO v_seller FROM users WHERE id = v_card.owner_id FOR UPDATE;

  -- 6% total fee. 5% (= fee × 5/6) flows to the rewards pool via
  -- prize_pool_contribution. Remaining 1% of price stays as the
  -- platform-revenue slice (computed downstream by mig 036's trigger
  -- as platform_fee - prize_pool_contribution).
  v_platform_fee  := round(p_expected_price * 0.06 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * (5.0 / 6.0) * 100) / 100;
  v_seller_credit := p_expected_price - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_price WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -p_expected_price, 'Bought card');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = v_card.owner_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (v_card.owner_id, 'trade_sell', v_seller_credit, 'Sold card');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, v_card.owner_id, p_buyer_id::uuid, p_expected_price, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = p_buyer_id::uuid, is_listed = false, list_price = null, acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE offers SET status = 'expired' WHERE card_id = p_card_id::uuid AND status = 'pending';

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'seller_id',    v_card.owner_id,
    'player_id',    v_card.player_id,
    'price',        p_expected_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_card_purchase FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_card_purchase TO service_role;

-- ── execute_offer_accept ────────────────────────────────────
-- Same fee shape; copies the prior body verbatim aside from the
-- platform_fee / prize_pool_contribution math.

CREATE FUNCTION execute_offer_accept(
  p_seller_id      text,
  p_offer_id       text,
  p_card_id        text,
  p_expected_amount numeric,
  p_buyer_id       text,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_offer        record;
  v_buyer        record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id::uuid THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;

  SELECT id, status, amount, buyer_id, expires_at INTO v_offer FROM offers WHERE id = p_offer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'OFFER_NOT_FOUND'); END IF;
  IF v_offer.status <> 'pending' THEN RETURN jsonb_build_object('error', 'Offer no longer valid', 'code', 'OFFER_STALE'); END IF;
  IF v_offer.expires_at < now() THEN RETURN jsonb_build_object('error', 'Offer has expired', 'code', 'OFFER_EXPIRED'); END IF;
  IF v_offer.buyer_id <> p_buyer_id::uuid THEN RETURN jsonb_build_object('error', 'Buyer mismatch', 'code', 'BUYER_MISMATCH'); END IF;
  IF round(v_offer.amount::numeric, 2) <> round(p_expected_amount::numeric, 2) THEN
    RETURN jsonb_build_object('error', 'Offer amount mismatch', 'code', 'AMOUNT_MISMATCH');
  END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;
  IF v_buyer.balance < p_expected_amount THEN
    RETURN jsonb_build_object('error', 'Buyer no longer has sufficient funds', 'code', 'BUYER_INSUFFICIENT');
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id::uuid;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', format('Buyer at max %s cards', p_max_cards), 'code', 'CARD_LIMIT');
  END IF;

  v_platform_fee  := round(p_expected_amount * 0.06 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * (5.0 / 6.0) * 100) / 100;
  v_seller_credit := p_expected_amount - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_amount WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -p_expected_amount, 'Bought card via offer');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via offer');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, p_buyer_id::uuid, p_expected_amount, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = p_buyer_id::uuid, is_listed = false, list_price = null, acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE offers SET status = 'accepted' WHERE id = p_offer_id::uuid;
  -- Expire any other pending offers on the same card.
  UPDATE offers SET status = 'expired'
   WHERE card_id = p_card_id::uuid AND status = 'pending' AND id <> p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success', true,
    'trade_id', v_trade_id,
    'buyer_id', p_buyer_id,
    'player_id', v_card.player_id,
    'price', p_expected_amount,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_offer_accept FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_offer_accept TO service_role;

-- ── fill_open_offer ─────────────────────────────────────────
-- Defaults updated to match the new economics. App passes them
-- explicitly via MARKETPLACE_FEE_RATE / PRIZE_POOL_FEE_SHARE; the
-- defaults are the safety net for any direct caller.

CREATE FUNCTION fill_open_offer(
  p_seller_id       text,
  p_offer_id        text,
  p_card_id         text,
  p_fee_rate        numeric DEFAULT 0.06,
  p_prize_share     numeric DEFAULT (5.0 / 6.0)
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer       record;
  v_card        record;
  v_price       numeric;
  v_fee         numeric;
  v_prize       numeric;
  v_seller_credit numeric;
  v_new_filled  int;
  v_trade_id    uuid;
BEGIN
  SELECT id, buyer_id, player_id, price_per_card, quantity, filled, status
    INTO v_offer FROM open_offers WHERE id = p_offer_id::uuid FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND'); END IF;
  IF v_offer.status <> 'open' THEN RETURN jsonb_build_object('error', 'Offer not available', 'code', 'NOT_OPEN'); END IF;
  IF v_offer.filled >= v_offer.quantity THEN RETURN jsonb_build_object('error', 'Offer already fully filled', 'code', 'ALREADY_FILLED'); END IF;

  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id::uuid THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;
  IF v_card.player_id <> v_offer.player_id THEN RETURN jsonb_build_object('error', 'Card does not match offer player', 'code', 'PLAYER_MISMATCH'); END IF;

  v_price := v_offer.price_per_card;
  v_fee := round(v_price * p_fee_rate * 100) / 100;
  v_prize := round(v_fee * p_prize_share * 100) / 100;
  v_seller_credit := v_price - v_fee;

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, v_offer.buyer_id, v_price, v_fee, v_prize)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = v_offer.buyer_id, is_listed = false, list_price = null, acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via open offer');

  v_new_filled := v_offer.filled + 1;
  UPDATE open_offers
     SET filled = v_new_filled,
         status = CASE WHEN v_new_filled >= v_offer.quantity THEN 'filled' ELSE 'open' END
   WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success', true,
    'trade_id', v_trade_id,
    'buyer_id', v_offer.buyer_id,
    'player_id', v_offer.player_id,
    'price', v_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;
-- Migration 053: Merkle-claim columns on prize_distributions
--
-- The post-pivot rewards-pool flow pays USDC via on-chain merkle
-- claims against TeamFootyRewardsPool. The settlement run computes
-- the per-comp merkle tree off-chain, calls pool.settleCycle() to
-- publish the roots, and writes one prize_distributions row per
-- entitled user with the proof needed to redeem.
--
-- Columns added:
--   * cycle_id_bytes32   — the on-chain cycle key (e.g.
--                          keccak256("wc2026")). Stored hex with 0x
--                          prefix; the pool contract reads bytes32.
--   * comp_id_bytes32    — keccak256("wc2026-vicentes") etc.
--   * cumulative_usdc    — full lifetime entitlement for this user
--                          under the active root. Diff-claim semantics
--                          mean an amended root with a higher value
--                          can be re-claimed without resetting prior
--                          claims.
--   * merkle_proof       — JSONB array of 0x-prefixed hex siblings.
--                          Read by the worker into pool.claim().
--   * claim_attempts     — drained by the worker on each retry.
--   * last_claim_error   — surfaces revert reason / RPC failure so
--                          admin can triage stuck rows.
--
-- Existing columns (status, delivered_at, tx_hash, wallet_address,
-- amount_usdc) remain as-is; the worker now sets them off the success
-- of the merkle claim instead of off the success of a direct mint.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'cycle_id_bytes32'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN cycle_id_bytes32 TEXT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'comp_id_bytes32'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN comp_id_bytes32 TEXT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'cumulative_usdc'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN cumulative_usdc NUMERIC(12,2);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'merkle_proof'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN merkle_proof JSONB;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'claim_attempts'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN claim_attempts INTEGER NOT NULL DEFAULT 0;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'prize_distributions' AND column_name = 'last_claim_error'
  ) THEN
    ALTER TABLE prize_distributions
      ADD COLUMN last_claim_error TEXT;
  END IF;
END $$;

COMMENT ON COLUMN prize_distributions.cycle_id_bytes32 IS
  'On-chain bytes32 cycle key passed to pool.claim() — e.g. keccak256("wc2026") as 0x-hex.';
COMMENT ON COLUMN prize_distributions.comp_id_bytes32 IS
  'On-chain bytes32 comp key — e.g. keccak256("wc2026-vicentes") as 0x-hex.';
COMMENT ON COLUMN prize_distributions.cumulative_usdc IS
  'Lifetime cumulative entitlement under the active merkle root. Diff-claim semantics in the contract: claim amount = cumulative - claimedByUser.';
COMMENT ON COLUMN prize_distributions.merkle_proof IS
  'JSONB array of 0x-prefixed sibling hashes for pool.claim(). Generated at settle time; rotated if amendRoot publishes a new root.';
COMMENT ON COLUMN prize_distributions.claim_attempts IS
  'Number of on-chain claim attempts. Worker increments on failure.';
COMMENT ON COLUMN prize_distributions.last_claim_error IS
  'Most recent revert / RPC error from a failed claim. Cleared on success.';
-- Migration 054: bump_claim_attempts(id, last_error) RPC
--
-- The payout worker calls this when a pool.claim() reverts so the
-- prize_distributions row reflects the retry count. Done as an RPC
-- rather than a read-then-write because the worker drains rows
-- concurrently; an atomic increment is the only race-free option.
--
-- Apply manually in the Supabase SQL editor.

CREATE OR REPLACE FUNCTION bump_claim_attempts(
  p_id          uuid,
  p_last_error  text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE prize_distributions
     SET claim_attempts = COALESCE(claim_attempts, 0) + 1,
         last_claim_error = LEFT(COALESCE(p_last_error, ''), 500)
   WHERE id = p_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION bump_claim_attempts FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bump_claim_attempts TO service_role;
-- Migration 055: prize_distributions constraints
--
-- Two changes flagged by the post-pivot audit:
--
-- (A7) Add a uniqueness constraint on (competition_id, phase, user_id,
--      rank) for usdc rows so concurrent /api/admin/settle-cycle calls
--      can't create duplicate payout rows. The on-chain settle is
--      idempotent (reverts if a comp is already settled), but the DB
--      writes happen after the on-chain success — two concurrent
--      runs that race the all-or-nothing pre-check could both insert
--      before either's settle tx lands. The unique index makes that
--      impossible.
--
-- (A6) Extend the status CHECK to allow 'failed_permanent'. The
--      payout worker flips rows to this status after MAX_CLAIM_ATTEMPTS
--      consecutive simulate / broadcast failures so subsequent drains
--      stop burning admin gas on rows that won't succeed without
--      manual intervention (stale proof, wrong wallet, etc.). Admin
--      either fixes the underlying issue and flips back to 'queued',
--      or leaves the row terminal.
--
-- Apply manually in the Supabase SQL editor.

-- ---- (A6) Extend status CHECK ----

ALTER TABLE prize_distributions
  DROP CONSTRAINT IF EXISTS prize_distributions_status_check;

ALTER TABLE prize_distributions
  ADD CONSTRAINT prize_distributions_status_check
  CHECK (status IN ('queued', 'delivered', 'cancelled', 'failed_permanent'));

-- ---- (A7) Unique partial index ----
--
-- Scoped to reward_type='usdc' so legacy pack/elite_card rows from
-- mig 025 (which can have legitimate duplicates per user across
-- multiple Season-Zero distributions) aren't affected.

CREATE UNIQUE INDEX IF NOT EXISTS uq_prize_distributions_usdc_rank
  ON prize_distributions (competition_id, phase, user_id, rank)
  WHERE reward_type = 'usdc';

COMMENT ON INDEX uq_prize_distributions_usdc_rank IS
  'Prevents duplicate USDC payout rows from concurrent settle-cycle runs (A7).';
-- Migration 056: practice tournament infrastructure
--
-- Onboarding tool — a 10-day fully-synthetic tournament that runs
-- before the real WC 2026 kicks off. Same comp engine, same scoring
-- rules, same UX shell; the difference is the match-data source
-- (mock-tournament.ts generates synthetic results instead of pulling
-- from API-Football/FBref). Lets users learn the game loop end-to-end
-- before real stakes start.
--
-- Schedule (compressed): MD1, MD2, MD3, gap, R32, R16, QF, SF, gap, F.
-- 10 real days total. Reset routine fires when FIFA's 26-final lists
-- drop (June 4, 2026) — wipes practice state, swaps player pool, and
-- the cron switches from synthetic-data mode to live API mode.
--
-- Schema additions:
--   1. competitions.is_practice — boolean flag distinguishing the
--      practice instance of each comp from the real WC instance.
--      Both share the comp metadata (name, scoring rules) but live
--      as separate competition rows so leaderboards / picks /
--      settlements don't cross-contaminate.
--   2. practice_runs — one row per practice cycle. Tracks the
--      current simulated matchday + the wall-clock schedule mapping
--      simulated days to real dates. Lets the cron advance one
--      matchday per real day without state living in code.
--   3. users.is_bot — flags AI-managed accounts that fill the
--      leaderboard during practice. Bots claim packs, run Lineup
--      Fill, and never trade. Lets the practice tourney feel
--      populated even with low real-user counts.
--
-- Apply manually in the Supabase SQL editor.

-- ---------------- competitions.is_practice ----------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competitions' AND column_name = 'is_practice'
  ) THEN
    ALTER TABLE competitions
      ADD COLUMN is_practice BOOLEAN NOT NULL DEFAULT FALSE;
  END IF;
END $$;

COMMENT ON COLUMN competitions.is_practice IS
  'TRUE for the pre-WC practice instance of a comp; FALSE for the real WC instance. Both share name/scoring, but separate rows isolate leaderboards/picks/settlements.';

-- ---------------- practice_runs ----------------
--
-- One row per practice tournament cycle. We expect exactly one row
-- with `is_active = TRUE` at any time; subsequent practice cycles
-- (post-WC, future tournaments) deactivate the prior and insert a
-- new one. The `simulated_matchday_map` JSONB column maps simulated
-- matchday integers (1–8) to wall-clock UTC timestamps so the cron
-- knows when each round should fire.

CREATE TABLE IF NOT EXISTS practice_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  /** Human-readable label for the run, e.g. "Pre-WC 2026 Practice". */
  label TEXT NOT NULL,
  /** Practice tourney runs against a single competition family
   *  (e.g. wc2026). Stat-comp ids derived from this prefix. */
  comp_id_prefix TEXT NOT NULL,
  /** TRUE iff this is the active practice run. Only one is active
   *  at a time; the cron filters on this flag. */
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  /** UTC start timestamp — when the practice tourney went live to
   *  users. The cron uses this + simulated_matchday_map to compute
   *  which simulated matchday should be running NOW. */
  started_at TIMESTAMPTZ,
  /** UTC end timestamp — when the reset fires. */
  ends_at TIMESTAMPTZ,
  /** JSONB mapping simulated matchday (1-8) to wall-clock UTC time.
   *  Example for a 10-day window starting 2026-06-01:
   *    {
   *      "1": "2026-06-01T18:00:00Z",
   *      "2": "2026-06-02T18:00:00Z",
   *      "3": "2026-06-03T18:00:00Z",
   *      "4": "2026-06-05T18:00:00Z",
   *      "5": "2026-06-06T18:00:00Z",
   *      "6": "2026-06-07T18:00:00Z",
   *      "7": "2026-06-08T18:00:00Z",
   *      "8": "2026-06-10T18:00:00Z"
   *    }
   *  Day 4 + day 9 are gap days (no simulated matchday).
   */
  simulated_matchday_map JSONB NOT NULL,
  /** Highest simulated matchday already advanced. Cron compares
   *  against the map to decide whether to fire the next round. */
  last_advanced_matchday INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_practice_runs_active
  ON practice_runs (is_active) WHERE is_active = TRUE;

COMMENT ON TABLE practice_runs IS
  'Pre-WC practice tournament cycles. One active row at a time. Cron advances synthetic matchdays per the schedule map.';

-- ---------------- users.is_bot ----------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'is_bot'
  ) THEN
    ALTER TABLE users
      ADD COLUMN is_bot BOOLEAN NOT NULL DEFAULT FALSE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_is_bot ON users (is_bot) WHERE is_bot = TRUE;

COMMENT ON COLUMN users.is_bot IS
  'TRUE for AI-managed practice/WC bots. Bots claim packs, run Lineup Fill, never trade. Used to populate the leaderboard during practice + smooth cold-start in real WC.';
-- 057_player_cards_minted_at.sql
--
-- Track per-card on-chain mint state so /api/mint (the retry route)
-- and /api/pack (initial claim) can skip already-minted cards on
-- retry. Without this, a double-click on "claim pack" or a hard
-- retry of /api/mint produces duplicate ERC-1155 mints — the DB
-- stays consistent (one row per card) but the on-chain balance
-- doubles for any tokenId in the retried set.
--
-- Stamped from app code after mintCardsForUser() reports success
-- for the corresponding tokenId.

ALTER TABLE player_cards
  ADD COLUMN minted_at TIMESTAMPTZ;

-- Hot query: "fetch unminted cards owned by this user" runs every
-- /api/mint call. Partial index keeps it cheap as the table grows.
CREATE INDEX IF NOT EXISTS player_cards_unminted_idx
  ON player_cards (owner_id)
  WHERE minted_at IS NULL;
-- Migration 058: extend round-lock notification flags to 6 windows
--
-- Migration 050 added lock_2h_notified_at + lock_1h_notified_at for
-- the original two-threshold push schedule. Spec was widened to fire
-- pushes at 12h, 6h, 3h, 2h, 1h, and 30m before lock_at — so we add
-- the four new idempotency flags here.
--
-- Cron continues to run every 15 minutes; the new 30m window is wide
-- enough (15m ≤ 30m) for that cadence to never miss it. Wider windows
-- are obviously fine.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competition_rounds'
       AND column_name = 'lock_12h_notified_at'
  ) THEN
    ALTER TABLE competition_rounds
      ADD COLUMN lock_12h_notified_at TIMESTAMPTZ,
      ADD COLUMN lock_6h_notified_at  TIMESTAMPTZ,
      ADD COLUMN lock_3h_notified_at  TIMESTAMPTZ,
      ADD COLUMN lock_30m_notified_at TIMESTAMPTZ;
  END IF;
END $$;

COMMENT ON COLUMN competition_rounds.lock_12h_notified_at IS
  'Set when the 12h-before-lock push has been dispatched for this round. NULL = un-armed.';
COMMENT ON COLUMN competition_rounds.lock_6h_notified_at IS
  'Set when the 6h-before-lock push has been dispatched for this round. NULL = un-armed.';
COMMENT ON COLUMN competition_rounds.lock_3h_notified_at IS
  'Set when the 3h-before-lock push has been dispatched for this round. NULL = un-armed.';
COMMENT ON COLUMN competition_rounds.lock_30m_notified_at IS
  'Set when the 30m-before-lock push has been dispatched for this round. NULL = un-armed.';

-- Indexes for the cron's hot path — find rounds whose lock_at is
-- within each threshold window but haven't been flagged yet.
CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_12h
  ON competition_rounds (lock_at)
  WHERE lock_12h_notified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_6h
  ON competition_rounds (lock_at)
  WHERE lock_6h_notified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_3h
  ON competition_rounds (lock_at)
  WHERE lock_3h_notified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_30m
  ON competition_rounds (lock_at)
  WHERE lock_30m_notified_at IS NULL;
-- Migration 059: per-user notification category preferences
--
-- The notify path used to fire pushes for every event with no
-- per-user opt-out beyond the binary push-on-or-off toggle. This
-- migration adds a JSONB column on users.notification_prefs that
-- stores per-category booleans:
--
--   {
--     "trades": true,        -- card_sold, card_bought
--     "offers": true,        -- offer_received, offer_accepted, barter_*
--     "matches": true,       -- match_starting, round_lock_approaching
--     "settlements": true    -- settlement_paid, reward_queued
--   }
--
-- Default-on semantics: missing keys are treated as `true` so existing
-- users continue receiving every push. Only explicit `false` values
-- gate dispatch. Means we don't have to backfill the column for every
-- existing row at migration time — empty {} is a valid "all on" state.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users'
       AND column_name = 'notification_prefs'
  ) THEN
    ALTER TABLE users
      ADD COLUMN notification_prefs JSONB NOT NULL DEFAULT '{}'::jsonb;
  END IF;
END $$;

COMMENT ON COLUMN users.notification_prefs IS
  'Per-category push-notification toggles. Keys: trades, offers, matches, settlements. Missing keys default to true (opt-out, not opt-in). Read by notifyUser to gate dispatchPushToUser; in-app inbox rows always write regardless.';
-- Migration 060: soft-delete columns on users
--
-- Self-serve account deletion lands in /settings via DELETE
-- /api/user/account. Two columns make the flow tractable without
-- touching every privy_id lookup site:
--
--   deleted_at         — NULL until the user requests deletion;
--                         timestamp set when their account is wiped.
--                         Marker for admin queries + downstream
--                         clean-up jobs.
--
--   deleted_privy_id   — preserves the original Privy id for audit
--                         (support cases, regulatory queries, etc.)
--                         after privy_id itself rotates to a
--                         sentinel.
--
-- The deletion strategy: rotate users.privy_id to 'deleted:<uuid>'
-- so existing eq("privy_id", X) lookups across the codebase
-- naturally return zero rows for the deleted user (no widespread
-- filter migration needed). The original Privy id moves to
-- deleted_privy_id so support can still trace requests. PII columns
-- (display_name, wallet_address, avatar_url) are cleared / set to a
-- sentinel by the same UPDATE — see /api/user/account route.
--
-- If a deleted user re-authenticates with the same Privy id later,
-- the auth-sync /api/user POST sees no existing row (privy_id was
-- rotated) and creates a fresh row — they effectively start a new
-- account. Old rows + cards stay isolated under the deleted user
-- id with deleted_at set.
--
-- Apply manually in the Supabase SQL editor. All statements are
-- idempotent + schema-scoped to public.users so re-running is safe
-- even after a partial prior application. The earlier DO-block form
-- of this migration tripped on Supabase's dual users tables
-- (public.users + auth.users) — information_schema.columns matched
-- auth.users, skipped the ADD COLUMN, then COMMENT on public.users
-- exploded. Native ALTER TABLE IF NOT EXISTS sidesteps that.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_privy_id TEXT;

COMMENT ON COLUMN public.users.deleted_at IS
  'Timestamp set when a user requested account deletion via /api/user/account. NULL = active account. Combined with rotated privy_id sentinel, signals soft-delete state.';
COMMENT ON COLUMN public.users.deleted_privy_id IS
  'Original Privy id preserved for audit when privy_id rotates to a deleted:<uuid> sentinel. NULL on active accounts.';

-- Partial index so admin queries / clean-up jobs that filter on
-- deleted_at IS NULL stay fast as the deleted-row tail grows.
CREATE INDEX IF NOT EXISTS idx_users_active
  ON public.users (id)
  WHERE deleted_at IS NULL;
-- Migration 061: player availability / status
--
-- Per-player availability state synced from api-football's
-- /sidelined + /injuries endpoints. The cron writer upserts on
-- (player_id) so the latest status always wins; older rows are
-- archived to status_history (created in a future migration when
-- we need the audit trail).
--
-- Status semantics
--   available  — fit, no current concerns. Default state — most
--                rows in the table will not exist; absence == fit.
--   doubtful   — listed as 50/50 / late fitness test. Render with
--                a warning chip, not a hard 'out' overlay.
--   out        — confirmed out of upcoming fixture(s). Drives the
--                INJURED card overlay + counts toward the
--                /fixtures News tab.
--   suspended  — accumulated yellows or red. Drives the SUSPENDED
--                card overlay + counts toward News.
--
-- player_id is a TEXT key matching src/data/players.ts (e.g.
-- 'e-fwd-1', 's-mid-7'). No foreign key — the seed roster is
-- baked into the bundle, not a DB table; cross-checking happens
-- at write time via the WC seed list.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_name = 'player_status'
  ) THEN
    CREATE TABLE player_status (
      player_id    TEXT PRIMARY KEY,
      status       TEXT NOT NULL CHECK (status IN ('available', 'doubtful', 'out', 'suspended')),
      reason       TEXT,                   -- human-readable: "Knee surgery", "Yellow card accumulation", etc.
      returns_at   TIMESTAMPTZ,            -- estimated availability date when known
      matches_out  INT,                    -- for suspensions: # matches user must miss
      source       TEXT NOT NULL DEFAULT 'manual', -- 'api-football', 'manual', etc.
      updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  END IF;
END $$;

COMMENT ON TABLE player_status IS
  'Per-player availability — out, suspended, doubtful. Absence = available (default). Synced by /api/cron/player-status from api-football; manual entries permitted (source = ''manual'') for pre-launch seed.';

-- News-feed query reads ORDER BY updated_at DESC; the index keeps
-- that hot path fast as the table grows over a tournament.
CREATE INDEX IF NOT EXISTS idx_player_status_updated
  ON player_status (updated_at DESC);

-- Index for the card-overlay path: every card render checks the
-- status of its player. Filter is "current player_id with non-
-- available status".
CREATE INDEX IF NOT EXISTS idx_player_status_active
  ON player_status (player_id)
  WHERE status != 'available';
-- Migration 062: activate the pre-WC 2026 practice tournament run
--
-- Inserts (or activates) a practice_runs row that the
-- /api/cron/practice-tournament route picks up. The engine
-- (src/lib/practice-engine.ts) derives the slot schedule from
-- `started_at` directly — slots are 6h apart within a day, days
-- are 24h apart, 94 slots total covers the full 47-round cyclic
-- round-robin across all 48 qualified nations.
--
-- The `simulated_matchday_map` column is required by the schema
-- (migration 056) but no longer consulted — pass an empty object
-- to satisfy NOT NULL. Reusing `last_advanced_matchday` as the
-- slot watermark to avoid a schema migration; the cron just treats
-- the value as "highest advanced slot index".
--
-- Idempotent — if a row with this label already exists, this script
-- just bumps it to is_active = TRUE; otherwise inserts fresh.
--
-- Apply manually in the Supabase SQL editor.

-- Deactivate any other active runs so the unique-active index holds.
UPDATE practice_runs
   SET is_active = FALSE
 WHERE is_active = TRUE
   AND label <> 'Pre-WC 2026 Practice (continuous)';

-- Upsert the canonical pre-WC practice run.
INSERT INTO practice_runs (
  label,
  comp_id_prefix,
  is_active,
  started_at,
  ends_at,
  simulated_matchday_map,
  last_advanced_matchday
)
VALUES (
  'Pre-WC 2026 Practice (continuous)',
  'wc2026',
  TRUE,
  NOW(),
  '2026-06-11T00:00:00Z',   -- real WC kickoff — cron stops advancing past here
  '{}'::JSONB,
  -1                         -- start before slot 0 so the first cron tick fires it
)
ON CONFLICT DO NOTHING;

-- If the row already existed (re-run of this migration), make sure
-- it's flipped active again.
UPDATE practice_runs
   SET is_active = TRUE
 WHERE label = 'Pre-WC 2026 Practice (continuous)';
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
-- Migration 064: practice_matches — match-level metadata for the
-- WC '26-shaped practice tournament.
--
-- The cron simulates 9 matchdays compressed into 9 calendar days
-- (MD1-MD3 group stage, MD4-MD9 knockouts including a 3rd-place
-- playoff). Per-player stats land in match_scores; match-level
-- metadata (kickoff, goals, status, group/knockout context) lives
-- here so the Fixtures > Matches + Standings + Knockout-bracket
-- tabs can render practice content the same way they'll render
-- real WC data on June 11.
--
-- One row per fixture. id is deterministic on (matchday, home,
-- away) so cron re-runs upsert cleanly. group_letter is set only
-- for the 72 group-stage matches; knockout_stage is set only for
-- knockouts (so the standings query can scope by group while the
-- bracket query scopes by stage without a join).
--
-- This table holds practice data only — the DB reset between T1
-- and T2 wipes it. The real WC engine pulls from API-Football and
-- doesn't write here; the fixtures page consumes both via a union
-- in /api/tournament.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS practice_matches (
  id                   TEXT PRIMARY KEY,
  /** 1..9. 1-3 = group stage, 4-9 = knockouts (R32, R16, QF, SF,
   *  3rd place, Final in order). */
  matchday             INTEGER NOT NULL,
  /** 'group' | 'knockout' — quick filter for the standings query
   *  (group only) vs the bracket query (knockout only). */
  stage                TEXT NOT NULL,
  /** 'R32' | 'R16' | 'QF' | 'SF' | '3rd' | 'F' for stage='knockout';
   *  NULL for group matches. */
  knockout_stage       TEXT,
  /** 'A'..'L' for stage='group'; NULL for knockouts. */
  group_letter         TEXT,
  /** FIFA TLA (ARG, BRA, ENG…). Translation layer via API_TEAM_MAP
   *  in src/data/wc26-real-draw.ts; flag rendering via fifa-codes.ts. */
  home_code            TEXT NOT NULL,
  away_code            TEXT NOT NULL,
  /** Goals scored. NULL until the match advances to status='ft'.
   *  In normal time only — penalty shootouts go in the *_shootout_*
   *  columns. */
  home_goals           INTEGER,
  away_goals           INTEGER,
  /** Penalty-shootout score, only populated when a knockout match
   *  ends level after 120 min. NULL otherwise. */
  home_shootout_score  INTEGER,
  away_shootout_score  INTEGER,
  /** 'scheduled' | 'live' | 'ht' | 'ft'. Practice cron flips
   *  scheduled → ft directly (no live simulation). The column
   *  exists so the live-fixtures endpoint stays well-formed. */
  status               TEXT NOT NULL DEFAULT 'scheduled',
  /** Real kickoff timestamp (UTC). The Fixtures > Matches tab
   *  groups by date and sorts within day by this column. */
  kickoff_utc          TIMESTAMPTZ NOT NULL,
  /** UTC calendar day of kickoff. Denormalised from kickoff_utc
   *  for cheap GROUP BY in the matches tab. */
  match_date           DATE NOT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Hot read paths:
--   matches tab — list ordered by kickoff
--   standings   — group-stage rows only, joined to compute table
--   bracket     — knockout rows only, joined to render tree
CREATE INDEX IF NOT EXISTS idx_practice_matches_kickoff
  ON practice_matches (kickoff_utc);

CREATE INDEX IF NOT EXISTS idx_practice_matches_matchday
  ON practice_matches (matchday);

CREATE INDEX IF NOT EXISTS idx_practice_matches_group
  ON practice_matches (group_letter)
  WHERE group_letter IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_practice_matches_stage
  ON practice_matches (stage);

-- Constraint sanity: every group match must have a group letter;
-- every knockout match must have a knockout_stage.
ALTER TABLE practice_matches
  DROP CONSTRAINT IF EXISTS practice_matches_stage_metadata_chk;
ALTER TABLE practice_matches
  ADD CONSTRAINT practice_matches_stage_metadata_chk CHECK (
    (stage = 'group'    AND group_letter IS NOT NULL AND knockout_stage IS NULL)
    OR
    (stage = 'knockout' AND group_letter IS NULL     AND knockout_stage IS NOT NULL)
  );

-- ---- updated_at auto-bump on upsert -------------------------------
--
-- Cron upserts on cron-tick and again when scores land. The
-- updated_at column tracks the latest write so leaderboard /
-- live-fixtures consumers can detect change without polling
-- every row.

CREATE OR REPLACE FUNCTION practice_matches_set_updated_at()
  RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS practice_matches_updated_at ON practice_matches;
CREATE TRIGGER practice_matches_updated_at
  BEFORE UPDATE ON practice_matches
  FOR EACH ROW EXECUTE FUNCTION practice_matches_set_updated_at();

-- ---- RLS ----------------------------------------------------------
--
-- Read: public (the /fixtures page renders for anon users too,
-- so they can see the practice tournament running before signup).
-- Write: service role only (cron + admin reset endpoints).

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

COMMENT ON TABLE practice_matches IS
  'Per-fixture metadata for the WC ''26-shaped practice tournament. Wipe between T1/T2 runs. Real WC fixtures live in their own pipeline; the /api/tournament endpoint unions both for the Fixtures page.';
-- Migration 065: Sync DB to the scoring-spec overhaul (commit f0f7edb)
--
-- The code overhaul retired Luka's Lenses (depended on Opta-only
-- big-chances data) and promoted Sergio's Gamble to the 5th active
-- stat comp. scoring/index.ts now registers Sergio's; competitions-
-- meta.ts marks Lukas isActive=false and Sergios isActive=true.
-- Migrations 042/043/046/047 were written before the swap and still
-- treat Lukas as active.
--
-- This migration realigns the DB:
--   1. competitions.is_active — flip Lukas off, Sergios on
--   2. competition_rounds — seed 8 rounds for Sergios mirroring the
--      placeholders Lukas already has
--   3. update_competition_pools() trigger — route stat-comp fees to
--      Sergios instead of Lukas
--
-- Lukas's row in competitions stays (is_active=false), as do its 8
-- existing competition_rounds rows. They're inert — no scorer is
-- registered for the id, so the recompute pipeline silently skips
-- it. Keeping them avoids cascading deletes against any historical
-- data.
--
-- Apply manually in the Supabase SQL editor. Idempotent.

-- ---- (1) Flip active flags ----------------------------------------

UPDATE competitions
   SET is_active = false
 WHERE id = 'wc2026-lukas';

UPDATE competitions
   SET is_active = true
 WHERE id = 'wc2026-sergios';

-- ---- (2) Seed competition_rounds for Sergios ----------------------
--
-- Same 8-round placeholder schedule as the other 5 stat comps.
-- Timestamps match the corrected 19:00 UTC kickoffs already in
-- the table (every other active comp shares this cadence).

INSERT INTO competition_rounds
  (id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at)
SELECT
  'wc2026-sergios-' || r.label_lower AS id,
  'wc2026-sergios'                   AS competition_id,
  r.label                            AS round_label,
  r.round_number                     AS round_number,
  r.stage                            AS stage,
  r.first_kickoff_at                 AS first_kickoff_at,
  r.first_kickoff_at - INTERVAL '1 hour' AS lock_at
FROM (
  VALUES
    ('MD1', 'md1', 1, 'group',    TIMESTAMPTZ '2026-06-11 19:00:00+00'),
    ('MD2', 'md2', 2, 'group',    TIMESTAMPTZ '2026-06-15 19:00:00+00'),
    ('MD3', 'md3', 3, 'group',    TIMESTAMPTZ '2026-06-19 19:00:00+00'),
    ('R32', 'r32', 4, 'knockout', TIMESTAMPTZ '2026-06-27 19:00:00+00'),
    ('R16', 'r16', 5, 'knockout', TIMESTAMPTZ '2026-07-03 19:00:00+00'),
    ('QF',  'qf',  6, 'knockout', TIMESTAMPTZ '2026-07-09 19:00:00+00'),
    ('SF',  'sf',  7, 'knockout', TIMESTAMPTZ '2026-07-14 19:00:00+00'),
    ('F',   'f',   8, 'knockout', TIMESTAMPTZ '2026-07-19 19:00:00+00')
) AS r(label, label_lower, round_number, stage, first_kickoff_at)
ON CONFLICT (id) DO NOTHING;

-- ---- (3) Swap fee routing Lukas → Sergios in the trigger ---------
--
-- Replaces the existing function body so the IN list now references
-- Sergio's. The trigger declaration (created in 047) keeps pointing
-- at this function name, no DROP/CREATE needed on the trigger
-- itself.

CREATE OR REPLACE FUNCTION update_competition_pools()
RETURNS TRIGGER AS $$
DECLARE
  vicentes_share NUMERIC(10,2);
  stat_share_each NUMERIC(10,2);
BEGIN
  IF NEW.competition_pool_contribution IS NULL OR NEW.competition_pool_contribution <= 0 THEN
    RETURN NEW;
  END IF;

  vicentes_share := ROUND(NEW.competition_pool_contribution * 0.375, 2);
  stat_share_each := ROUND(NEW.competition_pool_contribution * 0.125, 2);

  UPDATE competition_prize_pools
     SET accrued_usdc = accrued_usdc + vicentes_share,
         updated_at = NOW()
   WHERE competition_id = 'wc2026-vicentes';

  -- 5 active stat comps: Cristiano's / Lionel's / Sergio's / Ngolo's
  -- / Thibaut's. Luka's was retired in the scoring overhaul; Juninho's
  -- remains a placeholder pending S26/27.
  UPDATE competition_prize_pools
     SET accrued_usdc = accrued_usdc + stat_share_each,
         updated_at = NOW()
   WHERE competition_id IN (
     'wc2026-cristianos',
     'wc2026-lionels',
     'wc2026-sergios',
     'wc2026-ngolos',
     'wc2026-thibauts'
   );

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION update_competition_pools() IS
  'Distributes trades.competition_pool_contribution across the 6 active WC comps (37.5% Vicente''s + 12.5% each to 5 stat comps: Cristiano''s / Lionel''s / Sergio''s / Ngolo''s / Thibaut''s). Migration 065 swapped Luka''s out for Sergio''s.';
-- Migration 066: Practice tournament competition_rounds + is_practice
-- flag.
--
-- The WC '26-shaped practice tournament has 9 matchdays (MD1-MD3
-- group, R32 / R16 / QF / SF / 3rd / F knockouts). Each is a
-- pickable round in its own right — users lock picks per matchday
-- the same way they will during the real WC.
--
-- Two adjacent migrations cover the practice cadence:
--   * 064 — practice_matches (per-fixture metadata)
--   * 066 — practice competition_rounds (per-round lock cadence,
--           this migration)
--
-- Practice round semantics:
--   * is_practice = TRUE distinguishes these from the 8 real WC
--     rounds. listRounds() (src/lib/competition-rounds.ts) filters
--     is_practice=false so the leaderboard round selector and the
--     /api/picks flow stay clean. Practice points still roll into
--     the "Overall" leaderboard tab — that view sums across all
--     rounds when no roundId is passed.
--   * round_number = 1000 + matchday (1001 = MD1 … 1009 = F) so
--     they sort after the 8 real WC rounds in ORDER BY round_number
--     and the round-label "3rd place playoff" gets matchday 8 with
--     "Final" at matchday 9 — matching the practice engine model.
--   * lock_at = first kickoff window of the matchday minus 1h, per
--     PRACTICE_T1_SCHEDULE in src/data/wc26-real-draw.ts.
--
-- T1 dates are seeded below. T2 reuses the same row IDs; an admin
-- route (/api/admin/start-practice-t2) rewrites the timestamps when
-- the operator triggers T2 after the DB reset.
--
-- Apply manually in the Supabase SQL editor. Idempotent.

-- ---- (1) is_practice column ---------------------------------------

ALTER TABLE competition_rounds
  ADD COLUMN IF NOT EXISTS is_practice BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_is_practice
  ON competition_rounds (competition_id, is_practice);

COMMENT ON COLUMN competition_rounds.is_practice IS
  'TRUE for pre-WC practice tournament rounds (T1 + T2 reuse the same row IDs across runs; an admin route updates timestamps between runs). FALSE for the 8 real WC rounds.';

-- ---- (2) Seed 9 practice rounds × 6 active comps = 54 rows -------
--
-- The practice schedule below mirrors PRACTICE_T1_SCHEDULE in
-- src/data/wc26-real-draw.ts. Keep both in sync — the engine uses
-- the TS source for kickoff distribution within a matchday, the
-- DB uses these lock_at values as the picks-API gate.

INSERT INTO competition_rounds
  (id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at, is_practice)
SELECT
  c.id || '-practice-' || r.label_lower AS id,
  c.id                                  AS competition_id,
  r.label                               AS round_label,
  r.round_number                        AS round_number,
  r.stage                               AS stage,
  r.first_kickoff_at                    AS first_kickoff_at,
  r.first_kickoff_at - INTERVAL '1 hour' AS lock_at,
  TRUE                                  AS is_practice
FROM competitions c
CROSS JOIN (
  VALUES
    -- Group stage: 4 windows per day (12:00 / 15:00 / 18:00 / 21:00).
    -- first_kickoff_at = window 1 of the day.
    ('MD1', 'md1', 1001, 'group',    TIMESTAMPTZ '2026-05-16 12:00:00+00'),
    ('MD2', 'md2', 1002, 'group',    TIMESTAMPTZ '2026-05-17 12:00:00+00'),
    ('MD3', 'md3', 1003, 'group',    TIMESTAMPTZ '2026-05-18 12:00:00+00'),
    -- Knockouts: 4 windows for R32, 4 for R16, 4 for QF, 2 for SF
    -- (18:00 / 21:00), single 18:00 window for 3rd-place + Final.
    ('R32', 'r32', 1004, 'knockout', TIMESTAMPTZ '2026-05-19 12:00:00+00'),
    ('R16', 'r16', 1005, 'knockout', TIMESTAMPTZ '2026-05-20 12:00:00+00'),
    ('QF',  'qf',  1006, 'knockout', TIMESTAMPTZ '2026-05-21 12:00:00+00'),
    ('SF',  'sf',  1007, 'knockout', TIMESTAMPTZ '2026-05-22 18:00:00+00'),
    ('3rd', '3rd', 1008, 'knockout', TIMESTAMPTZ '2026-05-23 18:00:00+00'),
    ('F',   'f',   1009, 'knockout', TIMESTAMPTZ '2026-05-24 18:00:00+00')
) AS r(label, label_lower, round_number, stage, first_kickoff_at)
WHERE c.id IN (
  'wc2026-vicentes',
  'wc2026-cristianos',
  'wc2026-lionels',
  'wc2026-sergios',
  'wc2026-ngolos',
  'wc2026-thibauts'
)
ON CONFLICT (id) DO NOTHING;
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
-- Migration 068: Activate the pre-WC '26 Practice T1 run.
--
-- The practice-tournament cron is a no-op until a row with
-- is_active=TRUE exists in practice_runs. This migration upserts
-- the T1 row so the cron starts ticking on its next schedule. The
-- migration is idempotent — re-running flips is_active back ON if
-- an operator paused the run.
--
-- T1 schedule (mirrors PRACTICE_T1_SCHEDULE in src/data/wc26-real-draw.ts):
--   started_at   2026-05-16 12:00 UTC — MD1 first kickoff window
--   ends_at      2026-05-24 21:00 UTC — Final kickoff
--   matchday N kickoff = started_at + (N-1) days, kickoff hour per
--   the template. Cron reads started_at + adds (matchday-1) days to
--   resolve each matchday's calendar date.
--
-- last_advanced_matchday = 0 starts before MD1 so the first cron
-- tick after lock_at (= 11:00 UTC) fires MD1. The watermark is
-- bumped atomically per-tick with a .lt guard against rollback.
--
-- T2 will land via a future admin route (or another migration) that
-- (a) sets is_active=FALSE on this row, (b) inserts a fresh row
-- with started_at shifted to the T2 anchor. Between T1 and T2 the
-- operator wipes match_scores / practice_matches / competition_picks
-- / etc. via the existing reset flow.
--
-- Apply manually in the Supabase SQL editor. Idempotent.

-- Deactivate any other active runs so the unique-active partial index
-- holds (migration 056 added an index ON practice_runs(is_active) WHERE
-- is_active = TRUE).
UPDATE practice_runs
   SET is_active = FALSE
 WHERE is_active = TRUE
   AND label <> 'Pre-WC 2026 Practice T1';

INSERT INTO practice_runs (
  label,
  comp_id_prefix,
  is_active,
  started_at,
  ends_at,
  simulated_matchday_map,
  last_advanced_matchday
)
VALUES (
  'Pre-WC 2026 Practice T1',
  'wc2026',
  TRUE,
  TIMESTAMPTZ '2026-05-16 12:00:00+00',
  TIMESTAMPTZ '2026-05-24 21:00:00+00',
  '{}'::JSONB,                              -- map unused in the post-LvtjX engine
  0                                          -- start before MD1; first tick fires it
)
ON CONFLICT DO NOTHING;

-- If the row already existed (operator re-applies this migration),
-- make sure it's flipped active.
UPDATE practice_runs
   SET is_active = TRUE,
       started_at = COALESCE(started_at, TIMESTAMPTZ '2026-05-16 12:00:00+00'),
       ends_at    = COALESCE(ends_at,    TIMESTAMPTZ '2026-05-24 21:00:00+00')
 WHERE label = 'Pre-WC 2026 Practice T1';

-- =============================================================================
-- POST-MIGRATION SAFETY GRANTS
-- =============================================================================
--
-- Belt-and-braces: re-grant on everything created above in case any
-- migration's CREATE TABLE bypassed the ALTER DEFAULT PRIVILEGES
-- (e.g. a CREATE TABLE inside a DO $$ block doesn't always inherit
-- default privileges in Postgres). RLS is still enforced on top.

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
