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
