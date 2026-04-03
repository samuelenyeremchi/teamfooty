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
