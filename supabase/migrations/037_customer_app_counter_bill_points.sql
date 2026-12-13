-- =============================================================================
-- 037: Loyalty points on shop-counter bills too
-- =============================================================================
-- Naresh chose (Dec 13 2026) that bills made at the counter earn points as well
-- as app orders. A counter bill is a row in sales_transactions (imported from
-- the billing software). It earns for the app customer whose phone number
-- matches the bill's, at the same rate and expiry as app orders, for bills
-- dated on or after the day they joined the app.
--
-- An app order is usually billed at the counter too. To avoid paying twice, a
-- bill is skipped when the same customer has an app order that already earned
-- points, within 2 days of the bill, for the same amount (±₹2).
--
-- The staff tables keep RLS off; only the app_* side is touched. If a bill is
-- re-imported with a new amount, or deleted, the points follow it.
-- Run after 036.

ALTER TABLE app_settings
    ADD COLUMN IF NOT EXISTS points_counter_bills BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE app_points_ledger
    ADD COLUMN IF NOT EXISTS sale_id UUID,          -- sales_transactions.id (no FK: staff table)
    ADD COLUMN IF NOT EXISTS bill_no TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_points_earn_sale ON app_points_ledger(sale_id, user_id) WHERE kind = 'earn';
CREATE INDEX IF NOT EXISTS idx_app_points_sale ON app_points_ledger(sale_id) WHERE sale_id IS NOT NULL;

-- Last 10 digits of a phone number, whatever its format.
CREATE OR REPLACE FUNCTION app_phone10(p TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
    SELECT nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10), '');
$$;

CREATE INDEX IF NOT EXISTS idx_app_customers_phone10 ON app_customers (app_phone10(phone));

-- Bring one bill's points in line with what it should earn now.
CREATE OR REPLACE FUNCTION app_sync_bill_points(p_sale_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set    app_settings;
    v_sale   sales_transactions;
    v_uid    UUID;
    v_target INT := 0;
    v_have   INT;
    v_bill   TEXT;
    v_other  RECORD;
    v_delta  INT;
    v_back   INT;
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    SELECT * INTO v_sale FROM sales_transactions WHERE id = p_sale_id;

    IF v_sale.id IS NOT NULL THEN
        SELECT c.id INTO v_uid FROM app_customers c
         WHERE app_phone10(c.phone) = app_phone10(v_sale.customer_phone)
           AND v_sale.feed_date >= (c.created_at AT TIME ZONE 'Asia/Kolkata')::date
         ORDER BY c.created_at LIMIT 1;
    END IF;

    IF v_uid IS NOT NULL AND v_set.points_enabled AND v_set.points_counter_bills
       AND coalesce(v_sale.net_amount, 0) > 0
       AND NOT EXISTS (
            SELECT 1 FROM app_orders o JOIN app_points_ledger l ON l.order_id = o.id AND l.kind = 'earn'
             WHERE o.user_id = v_uid
               AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN v_sale.feed_date - 2 AND v_sale.feed_date + 2
               AND (abs(v_sale.net_amount - (o.quoted_amount - coalesce(o.discount_amount, 0))) <= 2
                 OR abs(v_sale.net_amount - (o.quoted_amount - coalesce(o.discount_amount, 0) + coalesce(o.delivery_fee, 0))) <= 2))
    THEN
        v_target := floor(v_sale.net_amount * v_set.points_per_rupee)::INT;
    END IF;

    v_bill := coalesce(v_sale.feed_no,
                       (SELECT bill_no FROM app_points_ledger WHERE sale_id = p_sale_id AND bill_no IS NOT NULL LIMIT 1));

    -- Anyone else still holding points for this bill (the bill was moved to
    -- another phone): take them back.
    FOR v_other IN
        SELECT user_id, sum(points)::INT AS pts FROM app_points_ledger
         WHERE sale_id = p_sale_id AND user_id IS DISTINCT FROM v_uid
         GROUP BY user_id HAVING sum(points) > 0
    LOOP
        v_back := app_points_take(v_other.user_id, v_other.pts);
        INSERT INTO app_points_ledger (user_id, kind, points, sale_id, bill_no, note)
        VALUES (v_other.user_id, 'reverse', -v_back, p_sale_id, v_bill,
                CASE WHEN v_sale.id IS NULL THEN 'Shop bill removed' ELSE 'Shop bill changed' END);
    END LOOP;
    IF v_uid IS NULL THEN RETURN; END IF;

    SELECT coalesce(sum(points), 0)::INT INTO v_have
      FROM app_points_ledger WHERE sale_id = p_sale_id AND user_id = v_uid;

    v_delta := v_target - v_have;
    IF v_delta > 0 THEN
        IF EXISTS (SELECT 1 FROM app_points_ledger WHERE sale_id = p_sale_id AND user_id = v_uid AND kind = 'earn') THEN
            INSERT INTO app_points_ledger (user_id, kind, points, remaining, expires_at, sale_id, bill_no, note)
            VALUES (v_uid, 'adjust', v_delta, v_delta,
                    NOW() + make_interval(days => v_set.points_expiry_days), p_sale_id, v_bill, 'Shop bill changed');
        ELSE
            INSERT INTO app_points_ledger (user_id, kind, points, remaining, expires_at, sale_id, bill_no)
            VALUES (v_uid, 'earn', v_delta, v_delta,
                    NOW() + make_interval(days => v_set.points_expiry_days), p_sale_id, v_bill);
        END IF;
    ELSIF v_delta < 0 THEN
        v_back := app_points_take(v_uid, -v_delta);
        IF v_back > 0 THEN
            INSERT INTO app_points_ledger (user_id, kind, points, sale_id, bill_no, note)
            VALUES (v_uid, 'reverse', -v_back, p_sale_id, v_bill,
                    CASE WHEN v_sale.id IS NULL THEN 'Shop bill removed' ELSE 'Shop bill changed' END);
        END IF;
    END IF;
END $$;
REVOKE ALL ON FUNCTION app_sync_bill_points(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_sales_points() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM app_sync_bill_points(CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_sales_points ON sales_transactions;
CREATE TRIGGER trg_sales_points
    AFTER INSERT OR DELETE OR UPDATE OF net_amount, customer_phone, feed_date ON sales_transactions
    FOR EACH ROW EXECUTE FUNCTION app_sales_points();

-- Bills from the day each existing app customer joined until now.
SELECT app_sync_bill_points(s.id)
  FROM sales_transactions s
 WHERE EXISTS (SELECT 1 FROM app_customers c
                WHERE app_phone10(c.phone) = app_phone10(s.customer_phone)
                  AND s.feed_date >= (c.created_at AT TIME ZONE 'Asia/Kolkata')::date);

-- A customer who joins the app later earns from that day on (nothing to do
-- here: their earlier bills are before the join date).

-- App orders: don't earn again when the counter bill for the order already did.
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
       AND NEW.quoted_amount IS NOT NULL
       -- 037: the counter bill for this order already earned (bill came first).
       AND NOT EXISTS (
            SELECT 1 FROM app_points_ledger l JOIN sales_transactions s ON s.id = l.sale_id
             WHERE l.user_id = NEW.user_id AND l.kind = 'earn'
               AND s.feed_date BETWEEN (NEW.created_at AT TIME ZONE 'Asia/Kolkata')::date - 2
                                   AND (NEW.created_at AT TIME ZONE 'Asia/Kolkata')::date + 2
               AND (abs(s.net_amount - (NEW.quoted_amount - coalesce(NEW.discount_amount, 0))) <= 2
                 OR abs(s.net_amount - (NEW.quoted_amount - coalesce(NEW.discount_amount, 0) + coalesce(NEW.delivery_fee, 0))) <= 2)) THEN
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


-- app_my_points: adds counter_bills and each history row's bill_no.
CREATE OR REPLACE FUNCTION app_my_points() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE jsonb_build_object(
        'enabled',        s.points_enabled,
        'per_rupee',      s.points_per_rupee,
        'expiry_days',    s.points_expiry_days,
        'counter_bills',  s.points_counter_bills,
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
                SELECT l.id, l.kind, l.points, l.created_at, l.expires_at, l.note, l.bill_no,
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

