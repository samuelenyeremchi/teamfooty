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
