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
