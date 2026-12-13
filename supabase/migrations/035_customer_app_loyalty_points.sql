-- =============================================================================
-- 035: loyalty points for the customer app.
--
-- Earning: when an app order is paid (or completed, for cash), the customer
-- earns floor((quoted_amount - discount_amount) * points_per_rupee) points.
-- Delivery fees don't earn. A refund or a cancel after payment takes the
-- points back (as many as are still unspent, never below zero).
--
-- Points are kept as lots (one per order) that expire points_expiry_days
-- after they were earned. Spending uses the lots that expire first.
--
-- Spending: an offer with points_cost set is a REWARD. It has no public code;
-- a customer swaps points for a personal one-time code (app_reward_codes)
-- that works in the normal coupon box. A cancelled order gives the code back.
--
-- Access follows 030: RLS on, no customer policies; customers go through the
-- SECURITY DEFINER RPCs below. Apply to DEV (ypfhudxxyrdskgbikkys) first.
-- =============================================================================

ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS points_enabled     BOOLEAN       NOT NULL DEFAULT true;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS points_per_rupee   NUMERIC(6,3)  NOT NULL DEFAULT 1
    CHECK (points_per_rupee >= 0 AND points_per_rupee <= 100);
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS points_expiry_days INT           NOT NULL DEFAULT 365
    CHECK (points_expiry_days BETWEEN 30 AND 3650);

-- Rewards: an offer bought with points instead of a shared code.
ALTER TABLE app_offers ADD COLUMN IF NOT EXISTS points_cost INT CHECK (points_cost IS NULL OR points_cost > 0);
ALTER TABLE app_offers DROP CONSTRAINT IF EXISTS app_offers_reward_no_code;
ALTER TABLE app_offers ADD CONSTRAINT app_offers_reward_no_code CHECK (points_cost IS NULL OR code IS NULL);

-- ---------------------------------------------------------------------------
-- Ledger
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_reward_codes (
    id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    code          TEXT         NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{6,20}$'),
    user_id       UUID         NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    offer_id      UUID         NOT NULL REFERENCES app_offers(id) ON DELETE CASCADE,
    points_spent  INT          NOT NULL CHECK (points_spent > 0),
    expires_at    TIMESTAMPTZ  NOT NULL,
    order_id      UUID         REFERENCES app_orders(id) ON DELETE SET NULL,  -- set once used
    created_at    TIMESTAMPTZ  DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_reward_codes_user ON app_reward_codes(user_id, created_at DESC);
ALTER TABLE app_reward_codes ENABLE ROW LEVEL SECURITY;  -- no policies

CREATE TABLE IF NOT EXISTS app_points_ledger (
    id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID         NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    kind            TEXT         NOT NULL CHECK (kind IN ('earn','redeem','reverse','adjust')),
    points          INT          NOT NULL,          -- signed: + earned, - spent or taken back
    remaining       INT          NOT NULL DEFAULT 0 CHECK (remaining >= 0),  -- unspent, earn/adjust lots only
    expires_at      TIMESTAMPTZ,                    -- lots only
    order_id        UUID         REFERENCES app_orders(id) ON DELETE SET NULL,
    reward_code_id  UUID         REFERENCES app_reward_codes(id) ON DELETE SET NULL,
    note            TEXT,
    created_at      TIMESTAMPTZ  DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_points_user ON app_points_ledger(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_points_lots ON app_points_ledger(user_id, expires_at) WHERE remaining > 0;
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_points_earn_order ON app_points_ledger(order_id) WHERE kind = 'earn';
ALTER TABLE app_points_ledger ENABLE ROW LEVEL SECURITY;  -- no policies

-- Unspent, unexpired points.
CREATE OR REPLACE FUNCTION app_points_balance(p_uid UUID) RETURNS INT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT coalesce(sum(remaining), 0)::INT FROM app_points_ledger
     WHERE user_id = p_uid AND remaining > 0 AND (expires_at IS NULL OR expires_at > NOW());
$$;
REVOKE ALL ON FUNCTION app_points_balance(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_points_balance(UUID) TO service_role;

-- Take up to p_points from the lots that expire first. Returns how many were
-- taken (less than asked only when the balance is short).
CREATE OR REPLACE FUNCTION app_points_take(p_uid UUID, p_points INT, p_first_order UUID DEFAULT NULL) RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_left INT := p_points;
    v_lot  RECORD;
    v_take INT;
BEGIN
    FOR v_lot IN
        SELECT id, remaining FROM app_points_ledger
         WHERE user_id = p_uid AND remaining > 0 AND (expires_at IS NULL OR expires_at > NOW())
         ORDER BY (order_id IS NOT DISTINCT FROM p_first_order) DESC, expires_at NULLS LAST, created_at
         FOR UPDATE
    LOOP
        EXIT WHEN v_left <= 0;
        v_take := least(v_left, v_lot.remaining);
        UPDATE app_points_ledger SET remaining = remaining - v_take WHERE id = v_lot.id;
        v_left := v_left - v_take;
    END LOOP;
    RETURN p_points - v_left;
END $$;
REVOKE ALL ON FUNCTION app_points_take(UUID, INT, UUID) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Earning and taking back, from order changes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_orders_points() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set    app_settings;
    v_points INT;
    v_earned app_points_ledger;
    v_back   INT;
BEGIN
    IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
    SELECT * INTO v_earned FROM app_points_ledger WHERE order_id = NEW.id AND kind = 'earn';

    -- Take back: refunded, or cancelled after the points were given.
    IF v_earned.id IS NOT NULL
       AND (NEW.payment_status = 'refunded' OR NEW.status = 'cancelled')
       AND NOT EXISTS (SELECT 1 FROM app_points_ledger WHERE order_id = NEW.id AND kind = 'reverse') THEN
        v_back := app_points_take(NEW.user_id, v_earned.points, NEW.id);
        INSERT INTO app_points_ledger (user_id, kind, points, order_id, note)
        VALUES (NEW.user_id, 'reverse', -v_back, NEW.id, 'Order refunded or cancelled');
        RETURN NEW;
    END IF;

    -- Earn: paid, or completed (cash on pickup), once per order.
    IF v_earned.id IS NULL
       AND NEW.status <> 'cancelled' AND NEW.payment_status <> 'refunded'
       AND (NEW.payment_status = 'paid' OR NEW.status = 'completed')
       AND NEW.quoted_amount IS NOT NULL THEN
        SELECT * INTO v_set FROM app_settings WHERE id = 1;
        IF NOT v_set.points_enabled THEN RETURN NEW; END IF;
        v_points := floor(greatest(NEW.quoted_amount - coalesce(NEW.discount_amount, 0), 0) * v_set.points_per_rupee)::INT;
        IF v_points > 0 THEN
            INSERT INTO app_points_ledger (user_id, kind, points, remaining, expires_at, order_id)
            VALUES (NEW.user_id, 'earn', v_points, v_points, NOW() + make_interval(days => v_set.points_expiry_days), NEW.id)
            ON CONFLICT DO NOTHING;
        END IF;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_app_orders_points ON app_orders;
CREATE TRIGGER trg_app_orders_points AFTER UPDATE OF status, payment_status ON app_orders
    FOR EACH ROW EXECUTE FUNCTION app_orders_points();

-- A cancelled order gives its reward code back (030 already releases the
-- redemption row).
CREATE OR REPLACE FUNCTION app_release_reward_code_on_cancel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
        UPDATE app_reward_codes SET order_id = NULL WHERE order_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_app_orders_release_reward ON app_orders;
CREATE TRIGGER trg_app_orders_release_reward AFTER UPDATE OF status ON app_orders
    FOR EACH ROW EXECUTE FUNCTION app_release_reward_code_on_cancel();

-- ---------------------------------------------------------------------------
-- Rewards
-- ---------------------------------------------------------------------------

-- Why this customer can't swap points for this reward now, or NULL.
CREATE OR REPLACE FUNCTION app_reward_problem(p_offer app_offers, p_uid UUID) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_mine  INT;
    v_total INT;
BEGIN
    IF p_offer.points_cost IS NULL OR NOT p_offer.is_active THEN RETURN 'not_found'; END IF;
    IF NOW() < p_offer.valid_from THEN RETURN 'not_started'; END IF;
    IF p_offer.valid_to IS NOT NULL AND NOW() >= p_offer.valid_to THEN RETURN 'expired'; END IF;
    IF NOT app_offer_for_user(p_offer, p_uid) THEN RETURN 'not_for_you'; END IF;
    SELECT count(*), count(*) FILTER (WHERE user_id = p_uid) INTO v_total, v_mine
      FROM app_reward_codes WHERE offer_id = p_offer.id;
    IF p_offer.total_limit IS NOT NULL AND v_total >= p_offer.total_limit THEN RETURN 'used_up'; END IF;
    IF v_mine >= p_offer.per_customer_limit THEN RETURN 'already_used'; END IF;
    IF app_points_balance(p_uid) < p_offer.points_cost THEN RETURN 'not_enough_points'; END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app_reward_problem(app_offers, UUID) FROM PUBLIC, anon, authenticated;

-- Customer: swap points for a personal code. Returns the code row.
CREATE OR REPLACE FUNCTION app_redeem_points(p_offer_id UUID) RETURNS app_reward_codes
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
    v_uid     UUID := auth.uid();
    v_offer   app_offers;
    v_problem TEXT;
    v_code    TEXT;
    v_row     app_reward_codes;
    v_taken   INT;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    IF NOT (SELECT points_enabled FROM app_settings WHERE id = 1) THEN RAISE EXCEPTION 'reward:not_found'; END IF;
    -- Lock the offer so limits hold under two taps at once.
    SELECT * INTO v_offer FROM app_offers WHERE id = p_offer_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'reward:not_found'; END IF;
    v_problem := app_reward_problem(v_offer, v_uid);
    IF v_problem IS NOT NULL THEN RAISE EXCEPTION 'reward:%', v_problem; END IF;

    LOOP
        v_code := 'KP' || substr(translate(upper(encode(gen_random_bytes(9), 'base64')), '+/=0O1IL', ''), 1, 8);
        EXIT WHEN length(v_code) = 10 AND NOT EXISTS (SELECT 1 FROM app_reward_codes WHERE code = v_code)
                                     AND NOT EXISTS (SELECT 1 FROM app_offers WHERE code = v_code);
    END LOOP;

    INSERT INTO app_reward_codes (code, user_id, offer_id, points_spent, expires_at)
    VALUES (v_code, v_uid, v_offer.id, v_offer.points_cost,
            least(coalesce(v_offer.valid_to, 'infinity'::timestamptz), NOW() + interval '90 days'))
    RETURNING * INTO v_row;

    v_taken := app_points_take(v_uid, v_offer.points_cost);
    IF v_taken < v_offer.points_cost THEN RAISE EXCEPTION 'reward:not_enough_points'; END IF;
    INSERT INTO app_points_ledger (user_id, kind, points, reward_code_id, note)
    VALUES (v_uid, 'redeem', -v_taken, v_row.id, v_offer.title);
    RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION app_redeem_points(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_redeem_points(UUID) TO authenticated;

-- Customer: balance, what expires in the next 30 days, recent history and
-- unused reward codes, in one call for the Points screen.
CREATE OR REPLACE FUNCTION app_my_points() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE jsonb_build_object(
        'enabled',        s.points_enabled,
        'per_rupee',      s.points_per_rupee,
        'expiry_days',    s.points_expiry_days,
        'balance',        app_points_balance(auth.uid()),
        'expiring_soon',  (SELECT coalesce(sum(remaining), 0) FROM app_points_ledger
                            WHERE user_id = auth.uid() AND remaining > 0
                              AND expires_at > NOW() AND expires_at <= NOW() + interval '30 days'),
        'next_expiry',    (SELECT min(expires_at) FROM app_points_ledger
                            WHERE user_id = auth.uid() AND remaining > 0 AND expires_at > NOW()),
        'lifetime',       (SELECT coalesce(sum(points), 0) FROM app_points_ledger
                            WHERE user_id = auth.uid() AND kind = 'earn'),
        'history', coalesce((
            SELECT jsonb_agg(h ORDER BY h.created_at DESC) FROM (
                SELECT l.id, l.kind, l.points, l.created_at, l.expires_at, l.note,
                       o.order_no
                  FROM app_points_ledger l LEFT JOIN app_orders o ON o.id = l.order_id
                 WHERE l.user_id = auth.uid()
                 ORDER BY l.created_at DESC LIMIT 50) h), '[]'::jsonb),
        'codes', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'code', c.code, 'expires_at', c.expires_at, 'title', o.title,
                       'discount_type', o.discount_type, 'discount_value', o.discount_value,
                       'max_discount', o.max_discount, 'min_order', o.min_order)
                   ORDER BY c.created_at DESC)
              FROM app_reward_codes c JOIN app_offers o ON o.id = c.offer_id
             WHERE c.user_id = auth.uid() AND c.order_id IS NULL AND c.expires_at > NOW()), '[]'::jsonb)
    ) END
    FROM app_settings s WHERE s.id = 1;
$$;
REVOKE ALL ON FUNCTION app_my_points() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_my_points() TO authenticated;

-- app_list_offers gains points_cost; reward offers report whether this
-- customer can swap for them now (usable) and why not (problem).
DROP FUNCTION IF EXISTS app_list_offers();
CREATE OR REPLACE FUNCTION app_list_offers()
RETURNS TABLE (
    id UUID, title TEXT, message TEXT, image_url TEXT, code TEXT,
    discount_type TEXT, discount_value NUMERIC, max_discount NUMERIC, min_order NUMERIC,
    valid_to TIMESTAMPTZ, first_order_only BOOLEAN, usable BOOLEAN,
    points_cost INT, problem TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT o.id, o.title, o.message, o.image_url, o.code,
           o.discount_type, o.discount_value, o.max_discount, o.min_order,
           o.valid_to, o.first_order_only,
           p.problem IS NULL AS usable,
           o.points_cost, p.problem
      FROM app_offers o
      CROSS JOIN LATERAL (SELECT CASE
               WHEN o.points_cost IS NOT NULL THEN app_reward_problem(o, auth.uid())
               WHEN o.code IS NULL THEN NULL
               ELSE app_coupon_problem(o, auth.uid()) END AS problem) p
     WHERE auth.uid() IS NOT NULL
       AND o.is_active
       AND o.valid_from <= NOW()
       AND (o.valid_to IS NULL OR o.valid_to > NOW())
       AND app_offer_for_user(o, auth.uid())
       AND (o.points_cost IS NULL OR (SELECT points_enabled FROM app_settings WHERE id = 1))
     ORDER BY o.valid_from DESC
     LIMIT 50;
$$;
REVOKE ALL ON FUNCTION app_list_offers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_list_offers() TO authenticated;

-- ---------------------------------------------------------------------------
-- Coupon box: shared codes (030) or the customer's own reward codes.
-- ---------------------------------------------------------------------------

-- Finds the offer behind a code for this customer. For a reward code the
-- problem covers only the code itself (its limits were checked at the swap).
CREATE OR REPLACE FUNCTION app_resolve_coupon(p_code TEXT, p_uid UUID,
    OUT offer app_offers, OUT reward_code_id UUID, OUT problem TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_code TEXT := upper(trim(coalesce(p_code, '')));
    v_rc   app_reward_codes;
BEGIN
    SELECT * INTO offer FROM app_offers WHERE code = v_code;
    IF FOUND THEN
        problem := app_coupon_problem(offer, p_uid);
        RETURN;
    END IF;
    SELECT * INTO v_rc FROM app_reward_codes WHERE code = v_code AND user_id = p_uid;
    IF NOT FOUND THEN problem := 'not_found'; RETURN; END IF;
    SELECT * INTO offer FROM app_offers WHERE id = v_rc.offer_id;
    reward_code_id := v_rc.id;
    IF v_rc.order_id IS NOT NULL THEN problem := 'already_used';
    ELSIF v_rc.expires_at <= NOW() OR NOT offer.is_active THEN problem := 'expired';
    END IF;
END $$;
REVOKE ALL ON FUNCTION app_resolve_coupon(TEXT, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_check_coupon(p_code TEXT, p_items JSONB DEFAULT '[]'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid   UUID := auth.uid();
    v_res   RECORD;
    v_offer app_offers;
    v_total NUMERIC;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    SELECT * INTO v_res FROM app_resolve_coupon(p_code, v_uid);
    IF v_res.problem IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'reason', v_res.problem);
    END IF;
    v_offer := v_res.offer;

    v_total := app_estimate_items(p_items);
    IF v_total IS NOT NULL AND v_total < v_offer.min_order THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'min_order', 'min_order', v_offer.min_order);
    END IF;

    RETURN jsonb_build_object(
        'ok', true, 'code', upper(trim(p_code)), 'title', v_offer.title,
        'discount_type', v_offer.discount_type, 'discount_value', v_offer.discount_value,
        'max_discount', v_offer.max_discount, 'min_order', v_offer.min_order,
        'estimate', CASE WHEN v_total IS NULL THEN NULL ELSE app_coupon_discount(v_offer, v_total) END);
END $$;
REVOKE ALL ON FUNCTION app_check_coupon(TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_check_coupon(TEXT, JSONB) TO authenticated;

-- app_place_order: as in 030, with reward codes accepted in p_coupon_code.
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
    v_res    RECORD;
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
        -- Lock the shared offer (or the reward code) so two orders can't both
        -- take the last use.
        PERFORM 1 FROM app_offers WHERE code = v_code FOR UPDATE;
        PERFORM 1 FROM app_reward_codes WHERE code = v_code AND user_id = v_uid FOR UPDATE;
        SELECT * INTO v_res FROM app_resolve_coupon(v_code, v_uid);
        IF v_res.problem IS NOT NULL THEN RAISE EXCEPTION 'coupon:%', v_res.problem; END IF;
        v_offer := v_res.offer;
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
            v_offer.id, CASE WHEN v_offer.id IS NOT NULL THEN v_code END)
    RETURNING * INTO v_row;

    IF v_offer.id IS NOT NULL THEN
        INSERT INTO app_coupon_redemptions (offer_id, user_id, order_id) VALUES (v_offer.id, v_uid, v_row.id);
        IF v_res.reward_code_id IS NOT NULL THEN
            UPDATE app_reward_codes SET order_id = v_row.id WHERE id = v_res.reward_code_id;
        END IF;
    END IF;
    RETURN v_row;
END $$;

REVOKE ALL ON FUNCTION app_place_order(TEXT,TEXT[],TEXT,TEXT,TEXT,TEXT,JSONB,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_place_order(TEXT,TEXT[],TEXT,TEXT,TEXT,TEXT,JSONB,TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- Manager: totals for the Offers page.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW app_points_summary AS
SELECT coalesce(sum(points) FILTER (WHERE kind = 'earn'), 0)                         AS issued,
       coalesce(-sum(points) FILTER (WHERE kind = 'redeem'), 0)                      AS redeemed,
       coalesce(sum(remaining) FILTER (WHERE remaining > 0 AND expires_at > NOW()), 0) AS outstanding,
       count(DISTINCT user_id) FILTER (WHERE kind = 'earn')                           AS members
  FROM app_points_ledger;
REVOKE ALL ON app_points_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_points_summary TO service_role;

-- Codes issued per reward, alongside app_offer_stats.
CREATE OR REPLACE VIEW app_reward_stats AS
SELECT offer_id, count(*) AS swapped, count(order_id) AS used, coalesce(sum(points_spent), 0) AS points_spent
  FROM app_reward_codes GROUP BY offer_id;
REVOKE ALL ON app_reward_stats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_reward_stats TO service_role;
