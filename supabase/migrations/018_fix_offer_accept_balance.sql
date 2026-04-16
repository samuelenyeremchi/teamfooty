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
