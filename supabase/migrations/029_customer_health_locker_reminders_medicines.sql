-- =============================================================================
-- Migration 029: Customer app — medicine directory, health locker, reminders
-- =============================================================================
-- Builds on 028 (customer ordering app). Same access model:
--   * app_medicines is a public catalog: anyone (anon + authenticated) may read
--     active rows; only the service role (staff import) writes.
--   * app_health_records and app_reminders belong to one customer each and are
--     scoped to auth.uid() with RLS. Customers may read and write their own rows.
--   * Orders gain a structured `items` list. app_place_order now refuses an order
--     that contains a prescription-only medicine but no prescription.
--
-- Apply to DEV (ypfhudxxyrdskgbikkys) first, after 028.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Medicine directory
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_medicines (
    id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_name      TEXT         NOT NULL,              -- e.g. Dolo 650
    composition     TEXT         NOT NULL,              -- e.g. Paracetamol 650mg
    salt_key        TEXT         GENERATED ALWAYS AS (lower(regexp_replace(composition, '\s+', '', 'g'))) STORED,
    form            TEXT,                               -- tablet / capsule / syrup / injection / cream …
    pack_size       TEXT,                               -- e.g. strip of 15 tablets
    manufacturer    TEXT,
    mrp             NUMERIC(10,2),
    selling_price   NUMERIC(10,2),                      -- pharmacy's price, if lower than MRP
    in_stock        BOOLEAN      NOT NULL DEFAULT true,
    rx_required     BOOLEAN      NOT NULL DEFAULT false,
    drug_schedule   TEXT,                               -- H / H1 / X / G / OTC, informational
    is_active       BOOLEAN      NOT NULL DEFAULT true,
    source          TEXT         DEFAULT 'manual',      -- manual / inventory_import / demo
    external_code   TEXT,                               -- item code from the billing software
    created_at      TIMESTAMPTZ  DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_medicines_external_code ON app_medicines(external_code) WHERE external_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_app_medicines_salt  ON app_medicines(salt_key) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_app_medicines_brand_trgm ON app_medicines USING gin (lower(brand_name) extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_app_medicines_comp_trgm  ON app_medicines USING gin (lower(composition) extensions.gin_trgm_ops);

DROP TRIGGER IF EXISTS trg_app_medicines_touch ON app_medicines;
CREATE TRIGGER trg_app_medicines_touch BEFORE UPDATE ON app_medicines
    FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

ALTER TABLE app_medicines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_medicines_read ON app_medicines;
CREATE POLICY app_medicines_read ON app_medicines FOR SELECT TO anon, authenticated USING (is_active);

-- Search by brand or salt. Prefix / substring matches rank first, then fuzzy.
CREATE OR REPLACE FUNCTION app_search_medicines(p_query TEXT, p_limit INT DEFAULT 30)
RETURNS SETOF app_medicines
LANGUAGE sql STABLE SET search_path = public, extensions AS $$
    WITH q AS (SELECT lower(trim(coalesce(p_query, ''))) AS t)
    SELECT m.*
      FROM app_medicines m, q
     WHERE m.is_active
       AND length(q.t) >= 2
       AND (lower(m.brand_name) LIKE '%' || q.t || '%'
            OR lower(m.composition) LIKE '%' || q.t || '%'
            OR similarity(lower(m.brand_name), q.t) > 0.3
            OR similarity(lower(m.composition), q.t) > 0.3)
     ORDER BY (lower(m.brand_name) LIKE q.t || '%') DESC,
              (lower(m.composition) LIKE q.t || '%') DESC,
              greatest(similarity(lower(m.brand_name), q.t), similarity(lower(m.composition), q.t)) DESC,
              m.in_stock DESC,
              m.brand_name
     LIMIT least(greatest(coalesce(p_limit, 30), 1), 100);
$$;

-- Same salt and strength, other brands, cheapest first.
CREATE OR REPLACE FUNCTION app_medicine_alternatives(p_medicine_id UUID)
RETURNS SETOF app_medicines
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT a.*
      FROM app_medicines m
      JOIN app_medicines a ON a.salt_key = m.salt_key AND a.id <> m.id AND a.is_active
     WHERE m.id = p_medicine_id
     ORDER BY coalesce(a.selling_price, a.mrp) NULLS LAST, a.brand_name
     LIMIT 20;
$$;

GRANT EXECUTE ON FUNCTION app_search_medicines(TEXT, INT)   TO anon, authenticated;
GRANT EXECUTE ON FUNCTION app_medicine_alternatives(UUID)   TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Health locker: saved prescriptions, lab reports, other documents
-- Files live in the private `prescriptions` bucket under <uid>/records/…
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_health_records (
    id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID         NOT NULL DEFAULT auth.uid() REFERENCES app_customers(id) ON DELETE CASCADE,
    kind         TEXT         NOT NULL CHECK (kind IN ('prescription','lab_report','other')),
    title        TEXT         NOT NULL CHECK (length(trim(title)) > 0),
    provider     TEXT,                    -- doctor, hospital or lab
    record_date  DATE,
    file_paths   TEXT[]       NOT NULL DEFAULT '{}',
    note         TEXT,
    created_at   TIMESTAMPTZ  DEFAULT NOW(),
    updated_at   TIMESTAMPTZ  DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_health_records_user ON app_health_records(user_id, record_date DESC NULLS LAST, created_at DESC);

DROP TRIGGER IF EXISTS trg_app_health_records_touch ON app_health_records;
CREATE TRIGGER trg_app_health_records_touch BEFORE UPDATE ON app_health_records
    FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

-- Every file path must sit in the caller's own records folder.
CREATE OR REPLACE FUNCTION app_paths_in_own_records(p_paths TEXT[]) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
    SELECT coalesce(bool_and(split_part(p, '/', 1) = auth.uid()::text AND split_part(p, '/', 2) = 'records'), true)
      FROM unnest(p_paths) AS p;
$$;

ALTER TABLE app_health_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_health_records_select ON app_health_records;
DROP POLICY IF EXISTS app_health_records_insert ON app_health_records;
DROP POLICY IF EXISTS app_health_records_update ON app_health_records;
DROP POLICY IF EXISTS app_health_records_delete ON app_health_records;
CREATE POLICY app_health_records_select ON app_health_records FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY app_health_records_insert ON app_health_records FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid() AND app_paths_in_own_records(file_paths));
CREATE POLICY app_health_records_update ON app_health_records FOR UPDATE TO authenticated
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND app_paths_in_own_records(file_paths));
CREATE POLICY app_health_records_delete ON app_health_records FOR DELETE TO authenticated
    USING (user_id = auth.uid());

-- Customers may delete their own locker files (never files attached to orders).
DROP POLICY IF EXISTS prescriptions_delete_own_records ON storage.objects;
CREATE POLICY prescriptions_delete_own_records ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'prescriptions'
           AND (storage.foldername(name))[1] = auth.uid()::text
           AND (storage.foldername(name))[2] = 'records');

-- ---------------------------------------------------------------------------
-- Medicine reminders (notifications are scheduled on the phone; this table is
-- the customer's list so it survives reinstalling the app)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_reminders (
    id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           UUID         NOT NULL DEFAULT auth.uid() REFERENCES app_customers(id) ON DELETE CASCADE,
    medicine_id       UUID         REFERENCES app_medicines(id) ON DELETE SET NULL,
    medicine_name     TEXT         NOT NULL CHECK (length(trim(medicine_name)) > 0),
    dose              TEXT,                         -- e.g. "1 tablet after food"
    times             TEXT[]       NOT NULL CHECK (cardinality(times) BETWEEN 1 AND 6),   -- 'HH:MM', 24h
    weekdays          SMALLINT[],                   -- 1=Sun … 7=Sat; NULL = every day
    start_date        DATE         NOT NULL DEFAULT CURRENT_DATE,
    end_date          DATE,
    units_left        NUMERIC(8,2),                 -- tablets / ml remaining, for refill alerts
    units_per_dose    NUMERIC(8,2) NOT NULL DEFAULT 1 CHECK (units_per_dose > 0),
    refill_alert_days SMALLINT     NOT NULL DEFAULT 3 CHECK (refill_alert_days BETWEEN 0 AND 30),
    active            BOOLEAN      NOT NULL DEFAULT true,
    created_at        TIMESTAMPTZ  DEFAULT NOW(),
    updated_at        TIMESTAMPTZ  DEFAULT NOW(),
    CONSTRAINT app_reminders_times_format CHECK (
        array_to_string(times, ',') ~ '^([01][0-9]|2[0-3]):[0-5][0-9](,([01][0-9]|2[0-3]):[0-5][0-9])*$'
    ),
    CONSTRAINT app_reminders_weekdays CHECK (weekdays IS NULL OR weekdays <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[])
);
CREATE INDEX IF NOT EXISTS idx_app_reminders_user ON app_reminders(user_id, active);

DROP TRIGGER IF EXISTS trg_app_reminders_touch ON app_reminders;
CREATE TRIGGER trg_app_reminders_touch BEFORE UPDATE ON app_reminders
    FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

ALTER TABLE app_reminders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_reminders_own ON app_reminders;
CREATE POLICY app_reminders_own ON app_reminders FOR ALL TO authenticated
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Orders: structured items from the directory
-- items = [{"medicine_id": uuid|null, "name": text, "qty": int}]
-- ---------------------------------------------------------------------------
ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS items JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE app_orders DROP CONSTRAINT IF EXISTS app_orders_has_content;
ALTER TABLE app_orders ADD CONSTRAINT app_orders_has_content CHECK (
    coalesce(length(trim(items_text)),0) > 0
    OR cardinality(prescription_paths) > 0
    OR jsonb_array_length(items) > 0
);

DROP FUNCTION IF EXISTS app_place_order(TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION app_place_order(
    p_items_text         TEXT,
    p_prescription_paths TEXT[],
    p_fulfilment         TEXT,
    p_payment_method     TEXT,
    p_delivery_address   TEXT  DEFAULT NULL,
    p_customer_note      TEXT  DEFAULT NULL,
    p_items              JSONB DEFAULT '[]'::jsonb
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
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    IF NOT (SELECT ordering_open FROM app_settings WHERE id = 1) THEN
        RAISE EXCEPTION 'Online ordering is closed right now';
    END IF;

    SELECT * INTO v_prof FROM app_customers WHERE id = v_uid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Please complete your profile first'; END IF;

    -- Prescription files must live in the caller's own folder (order uploads
    -- or saved locker records).
    FOREACH v_path IN ARRAY coalesce(p_prescription_paths, '{}') LOOP
        IF split_part(v_path, '/', 1) <> v_uid::text THEN
            RAISE EXCEPTION 'Invalid prescription file';
        END IF;
    END LOOP;

    -- Normalise items; names and Rx flags come from the directory, not the client.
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

    INSERT INTO app_orders (user_id, items_text, items, prescription_paths, fulfilment, payment_method,
                            delivery_address, customer_note, contact_name, contact_phone)
    VALUES (v_uid, nullif(trim(p_items_text),''), v_items, coalesce(p_prescription_paths,'{}'),
            p_fulfilment, p_payment_method,
            CASE WHEN p_fulfilment = 'delivery' THEN coalesce(nullif(trim(p_delivery_address),''), v_prof.address) END,
            nullif(trim(p_customer_note),''), v_prof.name, v_prof.phone)
    RETURNING * INTO v_row;
    RETURN v_row;
END $$;

REVOKE ALL ON FUNCTION app_place_order(TEXT,TEXT[],TEXT,TEXT,TEXT,TEXT,JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_place_order(TEXT,TEXT[],TEXT,TEXT,TEXT,TEXT,JSONB) TO authenticated;
