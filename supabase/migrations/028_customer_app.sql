-- =============================================================================
-- Migration 028: Customer ordering app ("Parchi")
-- =============================================================================
-- Adds a SEPARATE customer-facing schema for the mobile ordering app.
--
-- Why this is different from the rest of the DB:
--   The staff/manager app runs on a single shared password with RLS disabled
--   (see CLAUDE.md). Customers sign in individually with phone OTP (Supabase
--   Auth), so every table here has RLS ENABLED and is scoped to auth.uid().
--   Nothing in this migration touches existing staff tables.
--
-- Access model:
--   * Customers (role `authenticated`): may SELECT only their own rows.
--     All writes go through SECURITY DEFINER functions (app_*), so a customer
--     can never set prices, statuses or links to staff data themselves.
--   * Anonymous (`anon`, i.e. the staff dashboard's browser key): no access to
--     orders or profiles. It can read app_settings only.
--   * Staff dashboard: reads/updates orders via a server API route using the
--     service-role key (bypasses RLS).
--
-- Apply to the DEV project (ypfhudxxyrdskgbikkys) first. Do NOT apply to live
-- (lkptnswaxvswzsnkspdb) until the app is approved for launch.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Settings shown to customers (UPI ID, delivery fee, hours). Single row.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_settings (
    id              SMALLINT     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    upi_id          TEXT,                        -- e.g. shreeshyam@okhdfcbank
    upi_payee_name  TEXT         DEFAULT 'Shree Shyam Pharmacy',
    delivery_fee    NUMERIC(10,2) DEFAULT 0,
    free_delivery_above NUMERIC(10,2),
    store_phone     TEXT         DEFAULT '919100855455',
    store_hours     TEXT         DEFAULT '9:00 AM – 10:30 PM',
    ordering_open   BOOLEAN      DEFAULT true,
    updated_at      TIMESTAMPTZ  DEFAULT NOW()
);
INSERT INTO app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_settings_read ON app_settings;
CREATE POLICY app_settings_read ON app_settings FOR SELECT TO anon, authenticated USING (true);

-- ---------------------------------------------------------------------------
-- Customer profile, one per auth user.
-- linked_customer_id is set by staff (service role) to tie an app user to
-- the existing customers table; customers cannot set it.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_customers (
    id                  UUID         PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    phone               TEXT         NOT NULL,
    name                TEXT,
    address             TEXT,
    landmark            TEXT,
    linked_customer_id  UUID         REFERENCES customers(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ  DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  DEFAULT NOW()
);

ALTER TABLE app_customers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_customers_own ON app_customers;
CREATE POLICY app_customers_own ON app_customers FOR SELECT TO authenticated
    USING (id = auth.uid());

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_orders (
    id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    order_no            BIGINT       GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
    user_id             UUID         NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    status              TEXT         NOT NULL DEFAULT 'placed'
                        CHECK (status IN ('placed','quoted','confirmed','ready',
                                          'out_for_delivery','completed','cancelled')),
    fulfilment          TEXT         NOT NULL DEFAULT 'pickup'
                        CHECK (fulfilment IN ('pickup','delivery')),
    payment_method      TEXT         NOT NULL DEFAULT 'upi'
                        CHECK (payment_method IN ('upi','cash')),
    payment_status      TEXT         NOT NULL DEFAULT 'unpaid'
                        CHECK (payment_status IN ('unpaid','claimed','paid','refunded')),
    items_text          TEXT,                    -- free-text medicine list from customer
    prescription_paths  TEXT[]       NOT NULL DEFAULT '{}', -- storage paths in bucket 'prescriptions'
    customer_note       TEXT,
    delivery_address    TEXT,
    contact_name        TEXT,
    contact_phone       TEXT,
    quoted_amount       NUMERIC(10,2),           -- set by staff
    delivery_fee        NUMERIC(10,2) DEFAULT 0, -- set by staff
    staff_note          TEXT,                    -- shown to customer (e.g. substitutions)
    upi_ref             TEXT,                    -- UTR entered by customer after paying
    cancel_reason       TEXT,
    created_at          TIMESTAMPTZ  DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  DEFAULT NOW(),
    CONSTRAINT app_orders_has_content CHECK (
        coalesce(length(trim(items_text)),0) > 0 OR cardinality(prescription_paths) > 0
    )
);
CREATE INDEX IF NOT EXISTS idx_app_orders_user   ON app_orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_orders_status ON app_orders(status, created_at DESC);

ALTER TABLE app_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_orders_own ON app_orders;
CREATE POLICY app_orders_own ON app_orders FOR SELECT TO authenticated
    USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION app_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_app_orders_touch ON app_orders;
CREATE TRIGGER trg_app_orders_touch BEFORE UPDATE ON app_orders
    FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();
DROP TRIGGER IF EXISTS trg_app_customers_touch ON app_customers;
CREATE TRIGGER trg_app_customers_touch BEFORE UPDATE ON app_customers
    FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Customer write functions (SECURITY DEFINER, scoped to auth.uid())
-- ---------------------------------------------------------------------------

-- Create/update own profile. Phone is taken from the verified auth record.
CREATE OR REPLACE FUNCTION app_save_profile(p_name TEXT, p_address TEXT, p_landmark TEXT DEFAULT NULL)
RETURNS app_customers
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid   UUID := auth.uid();
    v_phone TEXT;
    v_row   app_customers;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    SELECT coalesce(phone, '') INTO v_phone FROM auth.users WHERE id = v_uid;

    INSERT INTO app_customers (id, phone, name, address, landmark)
    VALUES (v_uid, v_phone, nullif(trim(p_name),''), nullif(trim(p_address),''), nullif(trim(p_landmark),''))
    ON CONFLICT (id) DO UPDATE
        SET name = EXCLUDED.name, address = EXCLUDED.address, landmark = EXCLUDED.landmark
    RETURNING * INTO v_row;
    RETURN v_row;
END $$;

-- Place a new order.
CREATE OR REPLACE FUNCTION app_place_order(
    p_items_text         TEXT,
    p_prescription_paths TEXT[],
    p_fulfilment         TEXT,
    p_payment_method     TEXT,
    p_delivery_address   TEXT DEFAULT NULL,
    p_customer_note      TEXT DEFAULT NULL
) RETURNS app_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid  UUID := auth.uid();
    v_prof app_customers;
    v_row  app_orders;
    v_path TEXT;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    IF NOT (SELECT ordering_open FROM app_settings WHERE id = 1) THEN
        RAISE EXCEPTION 'Online ordering is closed right now';
    END IF;

    SELECT * INTO v_prof FROM app_customers WHERE id = v_uid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Please complete your profile first'; END IF;

    -- Prescription files must live in the caller's own folder.
    FOREACH v_path IN ARRAY coalesce(p_prescription_paths, '{}') LOOP
        IF split_part(v_path, '/', 1) <> v_uid::text THEN
            RAISE EXCEPTION 'Invalid prescription file';
        END IF;
    END LOOP;

    IF p_fulfilment = 'delivery' AND coalesce(trim(coalesce(p_delivery_address, v_prof.address)),'') = '' THEN
        RAISE EXCEPTION 'Delivery address is required';
    END IF;

    INSERT INTO app_orders (user_id, items_text, prescription_paths, fulfilment, payment_method,
                            delivery_address, customer_note, contact_name, contact_phone)
    VALUES (v_uid, nullif(trim(p_items_text),''), coalesce(p_prescription_paths,'{}'),
            p_fulfilment, p_payment_method,
            CASE WHEN p_fulfilment = 'delivery' THEN coalesce(nullif(trim(p_delivery_address),''), v_prof.address) END,
            nullif(trim(p_customer_note),''), v_prof.name, v_prof.phone)
    RETURNING * INTO v_row;
    RETURN v_row;
END $$;

-- Cancel own order while the pharmacy hasn't started packing it.
CREATE OR REPLACE FUNCTION app_cancel_order(p_order_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS app_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_row app_orders;
BEGIN
    UPDATE app_orders
       SET status = 'cancelled', cancel_reason = coalesce(nullif(trim(p_reason),''), 'Cancelled by customer')
     WHERE id = p_order_id AND user_id = auth.uid()
       AND status IN ('placed','quoted') AND payment_status IN ('unpaid')
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'This order can no longer be cancelled'; END IF;
    RETURN v_row;
END $$;

-- Accept the pharmacy's quote (quoted -> confirmed).
CREATE OR REPLACE FUNCTION app_accept_quote(p_order_id UUID)
RETURNS app_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_row app_orders;
BEGIN
    UPDATE app_orders SET status = 'confirmed'
     WHERE id = p_order_id AND user_id = auth.uid() AND status = 'quoted'
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'Order is not awaiting your confirmation'; END IF;
    RETURN v_row;
END $$;

-- Customer says "I've paid by UPI" and gives the UTR / reference.
-- Staff verifies in their bank app and marks payment_status = 'paid'.
CREATE OR REPLACE FUNCTION app_claim_payment(p_order_id UUID, p_upi_ref TEXT)
RETURNS app_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_row app_orders;
BEGIN
    IF coalesce(length(trim(p_upi_ref)),0) < 6 THEN
        RAISE EXCEPTION 'Please enter the UPI reference number';
    END IF;
    UPDATE app_orders SET payment_status = 'claimed', upi_ref = trim(p_upi_ref),
                          status = CASE WHEN status = 'quoted' THEN 'confirmed' ELSE status END
     WHERE id = p_order_id AND user_id = auth.uid()
       AND payment_method = 'upi' AND payment_status = 'unpaid'
       AND quoted_amount IS NOT NULL AND status NOT IN ('cancelled','completed')
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'Payment cannot be recorded for this order'; END IF;
    RETURN v_row;
END $$;

REVOKE ALL ON FUNCTION app_save_profile(TEXT,TEXT,TEXT)                     FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_place_order(TEXT,TEXT[],TEXT,TEXT,TEXT,TEXT)    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_cancel_order(UUID,TEXT)                         FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_accept_quote(UUID)                              FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_claim_payment(UUID,TEXT)                        FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_save_profile(TEXT,TEXT,TEXT)                  TO authenticated;
GRANT EXECUTE ON FUNCTION app_place_order(TEXT,TEXT[],TEXT,TEXT,TEXT,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION app_cancel_order(UUID,TEXT)                      TO authenticated;
GRANT EXECUTE ON FUNCTION app_accept_quote(UUID)                           TO authenticated;
GRANT EXECUTE ON FUNCTION app_claim_payment(UUID,TEXT)                     TO authenticated;

-- ---------------------------------------------------------------------------
-- Private storage bucket for prescription photos.
-- Path convention: <auth.uid()>/<timestamp>-<n>.jpg
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('prescriptions', 'prescriptions', false, 10485760,
        ARRAY['image/jpeg','image/png','image/heic','image/webp','application/pdf'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS prescriptions_insert_own ON storage.objects;
CREATE POLICY prescriptions_insert_own ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'prescriptions' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS prescriptions_select_own ON storage.objects;
CREATE POLICY prescriptions_select_own ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'prescriptions' AND (storage.foldername(name))[1] = auth.uid()::text);
