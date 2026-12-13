-- =============================================================================
-- Migration 030: Customer app offers and coupon codes
-- =============================================================================
-- Adds manager-created offers (optionally with a coupon code) that customers
-- see in the app, and coupon redemption on app orders.
--
-- Rules agreed Dec 12 2026:
--   * Offers are created and sent from the MANAGER login only (via the
--     service-role API route /api/offers; customers never write here).
--   * The customer enters a code at checkout. It is checked when the order is
--     placed (dates, audience, use limits, first order) and reserved for that
--     order. Cancelling the order releases it.
--   * The pharmacist applies the discount when pricing the order: the
--     discount is its own line (app_orders.discount_amount), worked out by
--     app_coupon_discount() from the quoted amount, so it can never exceed
--     the offer's limits or the store-wide cap of 20% of the order.
--
-- Access: app_offers and app_coupon_redemptions have RLS ON and no customer
-- policies. Customers read offers only through app_list_offers() and check a
-- code through app_check_coupon(); both are SECURITY DEFINER and filter by
-- audience. Apply to DEV (ypfhudxxyrdskgbikkys) first, never live until launch.
-- =============================================================================

-- Store-wide ceiling on any coupon discount, as a % of the quoted amount.
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS max_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 20
    CHECK (max_discount_percent >= 0 AND max_discount_percent <= 100);

-- ---------------------------------------------------------------------------
-- Offers
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_offers (
    id                  UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    title               TEXT          NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 80),
    message             TEXT          CHECK (message IS NULL OR length(message) <= 500),
    image_url           TEXT          CHECK (image_url IS NULL OR image_url ~ '^https://'),
    code                TEXT          UNIQUE CHECK (code IS NULL OR code ~ '^[A-Z0-9]{3,20}$'),
    discount_type       TEXT          NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent','flat')),
    discount_value      NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
    max_discount        NUMERIC(10,2) CHECK (max_discount IS NULL OR max_discount > 0),
    min_order           NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (min_order >= 0),
    valid_from          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    valid_to            TIMESTAMPTZ,
    per_customer_limit  INT           NOT NULL DEFAULT 1 CHECK (per_customer_limit BETWEEN 1 AND 100),
    total_limit         INT           CHECK (total_limit IS NULL OR total_limit > 0),
    first_order_only    BOOLEAN       NOT NULL DEFAULT false,
    audience_group_id   UUID          REFERENCES groups(id) ON DELETE SET NULL, -- NULL = all app customers
    is_active           BOOLEAN       NOT NULL DEFAULT true,
    created_at          TIMESTAMPTZ   DEFAULT NOW(),
    updated_at          TIMESTAMPTZ   DEFAULT NOW(),
    CONSTRAINT app_offers_dates CHECK (valid_to IS NULL OR valid_to > valid_from),
    CONSTRAINT app_offers_percent CHECK (discount_type <> 'percent' OR discount_value <= 100)
);
CREATE INDEX IF NOT EXISTS idx_app_offers_live ON app_offers(is_active, valid_from, valid_to);

DROP TRIGGER IF EXISTS trg_app_offers_touch ON app_offers;
CREATE TRIGGER trg_app_offers_touch BEFORE UPDATE ON app_offers
    FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

ALTER TABLE app_offers ENABLE ROW LEVEL SECURITY;   -- no policies: RPC / service role only

-- ---------------------------------------------------------------------------
-- Orders carry the coupon and the discount line
-- ---------------------------------------------------------------------------
ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS offer_id        UUID REFERENCES app_offers(id) ON DELETE SET NULL;
ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS coupon_code     TEXT;
ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0
    CHECK (discount_amount >= 0);

-- One row per order that used a code. Rows for cancelled orders are removed
-- by trigger, so limits count only live and completed orders.
CREATE TABLE IF NOT EXISTS app_coupon_redemptions (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    offer_id    UUID         NOT NULL REFERENCES app_offers(id) ON DELETE CASCADE,
    user_id     UUID         NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    order_id    UUID         NOT NULL UNIQUE REFERENCES app_orders(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ  DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_redemptions_offer_user ON app_coupon_redemptions(offer_id, user_id);
ALTER TABLE app_coupon_redemptions ENABLE ROW LEVEL SECURITY;  -- no policies

CREATE OR REPLACE FUNCTION app_release_coupon_on_cancel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
        DELETE FROM app_coupon_redemptions WHERE order_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_app_orders_release_coupon ON app_orders;
CREATE TRIGGER trg_app_orders_release_coupon AFTER UPDATE OF status ON app_orders
    FOR EACH ROW EXECUTE FUNCTION app_release_coupon_on_cancel();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Is this offer meant for this customer? NULL group = everyone.
CREATE OR REPLACE FUNCTION app_offer_for_user(p_offer app_offers, p_uid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p_offer.audience_group_id IS NULL OR EXISTS (
        SELECT 1 FROM app_customers ac
        JOIN customer_groups cg ON cg.customer_id = ac.linked_customer_id
        WHERE ac.id = p_uid AND cg.group_id = p_offer.audience_group_id
    );
$$;
REVOKE ALL ON FUNCTION app_offer_for_user(app_offers, UUID) FROM PUBLIC, anon, authenticated;

-- Discount for an amount, after the offer's own cap and the store-wide cap.
-- Returns 0 when the amount is under the offer's minimum order.
CREATE OR REPLACE FUNCTION app_coupon_discount(p_offer app_offers, p_amount NUMERIC) RETURNS NUMERIC
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT CASE
        WHEN p_amount IS NULL OR p_amount <= 0 OR p_amount < p_offer.min_order THEN 0
        ELSE round(least(
            CASE WHEN p_offer.discount_type = 'percent'
                 THEN p_amount * p_offer.discount_value / 100
                 ELSE p_offer.discount_value END,
            coalesce(p_offer.max_discount, 'Infinity'::numeric),
            p_amount * (SELECT max_discount_percent FROM app_settings WHERE id = 1) / 100,
            p_amount
        ), 2)
    END;
$$;
REVOKE ALL ON FUNCTION app_coupon_discount(app_offers, NUMERIC) FROM PUBLIC, anon, authenticated;

-- Why a code can't be used by this customer right now, or NULL if it can.
-- Reasons are stable keys the app translates.
CREATE OR REPLACE FUNCTION app_coupon_problem(p_offer app_offers, p_uid UUID, p_exclude_order UUID DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_used_total INT;
    v_used_mine  INT;
BEGIN
    IF NOT p_offer.is_active THEN RETURN 'not_found'; END IF;
    IF NOW() < p_offer.valid_from THEN RETURN 'not_started'; END IF;
    IF p_offer.valid_to IS NOT NULL AND NOW() >= p_offer.valid_to THEN RETURN 'expired'; END IF;
    IF NOT app_offer_for_user(p_offer, p_uid) THEN RETURN 'not_for_you'; END IF;

    SELECT count(*), count(*) FILTER (WHERE user_id = p_uid)
      INTO v_used_total, v_used_mine
      FROM app_coupon_redemptions
     WHERE offer_id = p_offer.id AND order_id IS DISTINCT FROM p_exclude_order;
    IF p_offer.total_limit IS NOT NULL AND v_used_total >= p_offer.total_limit THEN RETURN 'used_up'; END IF;
    IF v_used_mine >= p_offer.per_customer_limit THEN RETURN 'already_used'; END IF;

    IF p_offer.first_order_only AND EXISTS (
        SELECT 1 FROM app_orders WHERE user_id = p_uid AND status <> 'cancelled'
           AND id IS DISTINCT FROM p_exclude_order
    ) THEN RETURN 'first_order_only'; END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app_coupon_problem(app_offers, UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Estimated cart value from directory prices, for the minimum-order check.
-- NULL when any line has no price (typed names, prescription-only orders).
CREATE OR REPLACE FUNCTION app_estimate_items(p_items JSONB) RETURNS NUMERIC
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT CASE
        WHEN p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN NULL
        WHEN bool_and(m.id IS NOT NULL AND coalesce(m.selling_price, m.mrp) IS NOT NULL) THEN
            sum(coalesce(m.selling_price, m.mrp) * greatest(1, least(coalesce((i->>'qty')::INT, 1), 99)))
        ELSE NULL
    END
    FROM jsonb_array_elements(p_items) i
    LEFT JOIN app_medicines m ON m.id = nullif(i->>'medicine_id','')::UUID AND m.is_active;
$$;
REVOKE ALL ON FUNCTION app_estimate_items(JSONB) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Customer RPCs
-- ---------------------------------------------------------------------------

-- Live offers for the signed-in customer, newest first. `usable` is false
-- once they have used it up, so the app can grey it out.
CREATE OR REPLACE FUNCTION app_list_offers()
RETURNS TABLE (
    id UUID, title TEXT, message TEXT, image_url TEXT, code TEXT,
    discount_type TEXT, discount_value NUMERIC, max_discount NUMERIC, min_order NUMERIC,
    valid_to TIMESTAMPTZ, first_order_only BOOLEAN, usable BOOLEAN
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT o.id, o.title, o.message, o.image_url, o.code,
           o.discount_type, o.discount_value, o.max_discount, o.min_order,
           o.valid_to, o.first_order_only,
           (o.code IS NULL OR app_coupon_problem(o, auth.uid()) IS NULL) AS usable
      FROM app_offers o
     WHERE auth.uid() IS NOT NULL
       AND o.is_active
       AND o.valid_from <= NOW()
       AND (o.valid_to IS NULL OR o.valid_to > NOW())
       AND app_offer_for_user(o, auth.uid())
     ORDER BY o.valid_from DESC
     LIMIT 50;
$$;
REVOKE ALL ON FUNCTION app_list_offers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_list_offers() TO authenticated;

-- Check a code at checkout. Never raises for a bad code: returns
-- { ok:false, reason } so the app can show a translated message, or
-- { ok:true, offer fields, estimate } where estimate is the likely discount
-- on the cart's directory prices (NULL if the cart can't be priced yet).
CREATE OR REPLACE FUNCTION app_check_coupon(p_code TEXT, p_items JSONB DEFAULT '[]'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid     UUID := auth.uid();
    v_offer   app_offers;
    v_problem TEXT;
    v_total   NUMERIC;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    SELECT * INTO v_offer FROM app_offers WHERE code = upper(trim(coalesce(p_code,'')));
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;

    v_problem := app_coupon_problem(v_offer, v_uid);
    IF v_problem IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'reason', v_problem);
    END IF;

    v_total := app_estimate_items(p_items);
    IF v_total IS NOT NULL AND v_total < v_offer.min_order THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'min_order', 'min_order', v_offer.min_order);
    END IF;

    RETURN jsonb_build_object(
        'ok', true, 'code', v_offer.code, 'title', v_offer.title,
        'discount_type', v_offer.discount_type, 'discount_value', v_offer.discount_value,
        'max_discount', v_offer.max_discount, 'min_order', v_offer.min_order,
        'estimate', CASE WHEN v_total IS NULL THEN NULL ELSE app_coupon_discount(v_offer, v_total) END);
END $$;
REVOKE ALL ON FUNCTION app_check_coupon(TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_check_coupon(TEXT, JSONB) TO authenticated;

-- ---------------------------------------------------------------------------
-- app_place_order: same as 029 plus an optional coupon code.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS app_place_order(TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT, JSONB);

CREATE OR REPLACE FUNCTION app_place_order(
    p_items_text         TEXT,
    p_prescription_paths TEXT[],
    p_fulfilment         TEXT,
    p_payment_method     TEXT,
    p_delivery_address   TEXT  DEFAULT NULL,
    p_customer_note      TEXT  DEFAULT NULL,
    p_items              JSONB DEFAULT '[]'::jsonb,
    p_coupon_code        TEXT  DEFAULT NULL
) RETURNS app_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid    UUID := auth.uid();
    v_prof   app_customers;
    v_row    app_orders;
    v_path   TEXT;
    v_items  JSONB := '[]'::jsonb;
    v_item   JSONB;
    v_med    app_medicines;
    v_qty    INT;
    v_rx     TEXT[] := '{}';
    v_offer  app_offers;
    v_code   TEXT := nullif(upper(trim(coalesce(p_coupon_code,''))), '');
    v_problem TEXT;
    v_total  NUMERIC;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    IF NOT (SELECT ordering_open FROM app_settings WHERE id = 1) THEN
        RAISE EXCEPTION 'Online ordering is closed right now';
    END IF;

    SELECT * INTO v_prof FROM app_customers WHERE id = v_uid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Please complete your profile first'; END IF;

    FOREACH v_path IN ARRAY coalesce(p_prescription_paths, '{}') LOOP
        IF split_part(v_path, '/', 1) <> v_uid::text THEN
            RAISE EXCEPTION 'Invalid prescription file';
        END IF;
    END LOOP;

    IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' THEN
        IF jsonb_array_length(p_items) > 50 THEN RAISE EXCEPTION 'Too many items'; END IF;
        FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
            v_qty := greatest(1, least(coalesce((v_item->>'qty')::INT, 1), 99));
            IF v_item ? 'medicine_id' AND nullif(v_item->>'medicine_id','') IS NOT NULL THEN
                SELECT * INTO v_med FROM app_medicines WHERE id = (v_item->>'medicine_id')::UUID AND is_active;
                IF NOT FOUND THEN RAISE EXCEPTION 'A medicine in your cart is no longer available'; END IF;
                v_items := v_items || jsonb_build_object(
                    'medicine_id', v_med.id, 'name', v_med.brand_name, 'composition', v_med.composition,
                    'pack_size', v_med.pack_size, 'qty', v_qty, 'rx_required', v_med.rx_required,
                    'unit_price', coalesce(v_med.selling_price, v_med.mrp));
                IF v_med.rx_required THEN v_rx := v_rx || v_med.brand_name; END IF;
            ELSIF length(trim(coalesce(v_item->>'name',''))) > 0 THEN
                v_items := v_items || jsonb_build_object('medicine_id', NULL,
                    'name', left(trim(v_item->>'name'), 120), 'qty', v_qty);
            END IF;
        END LOOP;
    END IF;

    IF cardinality(v_rx) > 0 AND cardinality(coalesce(p_prescription_paths, '{}')) = 0 THEN
        RAISE EXCEPTION 'A prescription is needed for: %', array_to_string(v_rx, ', ');
    END IF;

    IF p_fulfilment = 'delivery' AND coalesce(trim(coalesce(p_delivery_address, v_prof.address)),'') = '' THEN
        RAISE EXCEPTION 'Delivery address is required';
    END IF;

    IF v_code IS NOT NULL THEN
        -- Lock the offer so two orders can't both take the last use.
        SELECT * INTO v_offer FROM app_offers WHERE code = v_code FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'coupon:not_found'; END IF;
        v_problem := app_coupon_problem(v_offer, v_uid);
        IF v_problem IS NOT NULL THEN RAISE EXCEPTION 'coupon:%', v_problem; END IF;
        v_total := app_estimate_items(p_items);
        IF v_total IS NOT NULL AND v_total < v_offer.min_order THEN
            RAISE EXCEPTION 'coupon:min_order';
        END IF;
    END IF;

    INSERT INTO app_orders (user_id, items_text, items, prescription_paths, fulfilment, payment_method,
                            delivery_address, customer_note, contact_name, contact_phone,
                            offer_id, coupon_code)
    VALUES (v_uid, nullif(trim(p_items_text),''), v_items, coalesce(p_prescription_paths,'{}'),
            p_fulfilment, p_payment_method,
            CASE WHEN p_fulfilment = 'delivery' THEN coalesce(nullif(trim(p_delivery_address),''), v_prof.address) END,
            nullif(trim(p_customer_note),''), v_prof.name, v_prof.phone,
            v_offer.id, v_offer.code)
    RETURNING * INTO v_row;

    IF v_offer.id IS NOT NULL THEN
        INSERT INTO app_coupon_redemptions (offer_id, user_id, order_id) VALUES (v_offer.id, v_uid, v_row.id);
    END IF;
    RETURN v_row;
END $$;

REVOKE ALL ON FUNCTION app_place_order(TEXT,TEXT[],TEXT,TEXT,TEXT,TEXT,JSONB,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_place_order(TEXT,TEXT[],TEXT,TEXT,TEXT,TEXT,JSONB,TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- Staff side: discount for a quote. Called by /api/online-orders (service
-- role) whenever the pharmacist sets or changes the quoted amount. Returns
-- the most the coupon allows; staff may give less, never more.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_order_max_discount(p_order_id UUID, p_amount NUMERIC) RETURNS NUMERIC
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT coalesce((
        SELECT app_coupon_discount(o, p_amount)
          FROM app_orders ord JOIN app_offers o ON o.id = ord.offer_id
         WHERE ord.id = p_order_id
    ), 0);
$$;
REVOKE ALL ON FUNCTION app_order_max_discount(UUID, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_order_max_discount(UUID, NUMERIC) TO service_role;

-- Uses per offer, for the manager's Offers page.
CREATE OR REPLACE VIEW app_offer_stats AS
SELECT o.id AS offer_id,
       count(r.id)                                        AS uses,
       count(DISTINCT r.user_id)                          AS customers,
       coalesce(sum(ord.discount_amount), 0)              AS discount_given
  FROM app_offers o
  LEFT JOIN app_coupon_redemptions r ON r.offer_id = o.id
  LEFT JOIN app_orders ord ON ord.id = r.order_id
 GROUP BY o.id;
REVOKE ALL ON app_offer_stats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_offer_stats TO service_role;

-- Guard: the discount on an order can never be more than its coupon allows
-- for the current quoted amount (and is 0 for orders without a coupon). The
-- API also checks this; the trigger makes it hold for any writer.
CREATE OR REPLACE FUNCTION app_orders_clamp_discount() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_offer app_offers;
BEGIN
    IF NEW.offer_id IS NULL OR NEW.quoted_amount IS NULL THEN
        NEW.discount_amount := 0;
    ELSE
        SELECT * INTO v_offer FROM app_offers WHERE id = NEW.offer_id;
        NEW.discount_amount := least(coalesce(NEW.discount_amount, 0),
                                     coalesce(app_coupon_discount(v_offer, NEW.quoted_amount), 0));
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_app_orders_clamp_discount ON app_orders;
CREATE TRIGGER trg_app_orders_clamp_discount
    BEFORE INSERT OR UPDATE OF discount_amount, quoted_amount, offer_id ON app_orders
    FOR EACH ROW EXECUTE FUNCTION app_orders_clamp_discount();
