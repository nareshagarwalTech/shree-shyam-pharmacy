-- =============================================================================
-- 036: itemised estimates for customer-app orders.
--
-- The pharmacist prices an order line by line on /dashboard/online-orders.
-- The lines are stored on the order so the customer sees exactly what they
-- are paying for (and any substitution) before accepting. quoted_amount stays
-- the source of truth for money; /api/online-orders sets it to the sum of the
-- available lines when it saves an estimate.
--
-- Each line: { name, qty, unit_price, medicine_id?, pack_size?,
--              available (bool), substitute_for?, note? }
-- =============================================================================

ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS estimate_items JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(estimate_items) = 'array' AND jsonb_array_length(estimate_items) <= 60);
ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS quoted_at TIMESTAMPTZ;

-- Stamp the first time an order is priced, and every re-price.
CREATE OR REPLACE FUNCTION app_orders_stamp_quote() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.quoted_amount IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.quoted_amount IS DISTINCT FROM OLD.quoted_amount
            OR NEW.estimate_items IS DISTINCT FROM OLD.estimate_items) THEN
        NEW.quoted_at := NOW();
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_app_orders_stamp_quote ON app_orders;
CREATE TRIGGER trg_app_orders_stamp_quote BEFORE INSERT OR UPDATE OF quoted_amount, estimate_items ON app_orders
    FOR EACH ROW EXECUTE FUNCTION app_orders_stamp_quote();

-- How many orders each app customer has placed before, for the staff view
-- ("returning customer"). Service role only.
CREATE OR REPLACE VIEW app_customer_order_counts AS
SELECT user_id, count(*) FILTER (WHERE status <> 'cancelled') AS orders,
       coalesce(sum(quoted_amount - coalesce(discount_amount, 0)) FILTER (WHERE status = 'completed'), 0) AS spent
  FROM app_orders WHERE user_id IS NOT NULL GROUP BY user_id;
REVOKE ALL ON app_customer_order_counts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_customer_order_counts TO service_role;
