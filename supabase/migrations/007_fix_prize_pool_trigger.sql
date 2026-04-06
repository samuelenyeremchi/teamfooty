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
