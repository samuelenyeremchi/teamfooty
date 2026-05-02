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
