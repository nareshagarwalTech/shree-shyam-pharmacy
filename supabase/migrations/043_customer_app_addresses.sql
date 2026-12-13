-- 043: Saved delivery addresses with a map pin
--
-- Customers save addresses (Home / Work / Other) in the app: house or flat,
-- street, area, landmark, pincode and a map pin (from their current location,
-- moved by dragging). At checkout they pick one; the order keeps the text
-- (delivery_address, as before) plus the pin and landmark, so staff can open
-- it in Google Maps.
--
-- The default address is copied to app_customers.address / landmark so older
-- app versions and app_place_order's fallback keep working.
--
-- Deliveries are limited to an area around the shop (see 'Delivery area').
--
-- Customers read and write only their own rows (RLS). Needs 028.

CREATE TABLE IF NOT EXISTS app_addresses (
    id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID          NOT NULL DEFAULT auth.uid() REFERENCES app_customers(id) ON DELETE CASCADE,
    label       TEXT          NOT NULL DEFAULT 'home' CHECK (label IN ('home','work','other')),
    house       TEXT          NOT NULL CHECK (length(btrim(house)) BETWEEN 1 AND 120),
    street      TEXT          CHECK (length(street) <= 160),
    area        TEXT          CHECK (length(area) <= 120),
    landmark    TEXT          CHECK (length(landmark) <= 120),
    city        TEXT          NOT NULL DEFAULT 'Hyderabad' CHECK (length(city) <= 60),
    pincode     TEXT          CHECK (pincode ~ '^[1-9][0-9]{5}$'),
    lat         DOUBLE PRECISION CHECK (lat BETWEEN -90 AND 90),
    lng         DOUBLE PRECISION CHECK (lng BETWEEN -180 AND 180),
    is_default  BOOLEAN       NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ   DEFAULT NOW(),
    updated_at  TIMESTAMPTZ   DEFAULT NOW(),
    CHECK ((lat IS NULL) = (lng IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_app_addresses_user ON app_addresses(user_id, is_default DESC, updated_at DESC);

ALTER TABLE app_addresses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_addresses_own ON app_addresses;
CREATE POLICY app_addresses_own ON app_addresses FOR ALL TO authenticated
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE ALL ON app_addresses FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON app_addresses TO authenticated;


-- ---------------------------------------------------------------------------
-- Delivery area: Hyderabad, Secunderabad and nearby. An address is inside
-- when its pin is within delivery_radius_km of the shop; with no pin, when its
-- pincode starts with one of delivery_pincode_prefixes ('500' = Hyderabad,
-- Secunderabad, Cyberabad and the city parts of Rangareddy/Medchal) or is in
-- delivery_extra_pincodes. Staff change these in the Online Orders settings.
-- ---------------------------------------------------------------------------
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS store_lat                 DOUBLE PRECISION NOT NULL DEFAULT 17.4374;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS store_lng                 DOUBLE PRECISION NOT NULL DEFAULT 78.4487;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS delivery_radius_km        NUMERIC(5,1) NOT NULL DEFAULT 25
    CHECK (delivery_radius_km BETWEEN 1 AND 100);
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS delivery_pincode_prefixes TEXT[] NOT NULL DEFAULT '{500}';
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS delivery_extra_pincodes   TEXT[] NOT NULL DEFAULT '{}';

-- Kilometres between two points (haversine).
CREATE OR REPLACE FUNCTION app_km_between(lat1 DOUBLE PRECISION, lng1 DOUBLE PRECISION, lat2 DOUBLE PRECISION, lng2 DOUBLE PRECISION)
RETURNS DOUBLE PRECISION
LANGUAGE sql IMMUTABLE AS $$
    SELECT 6371 * 2 * asin(sqrt(
        power(sin(radians(lat2 - lat1) / 2), 2) +
        cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)));
$$;

-- NULL when we deliver there, else 'outside_area'. With neither a pin nor a
-- pincode there is nothing to check (NULL).
CREATE OR REPLACE FUNCTION app_delivery_area_problem(p_lat DOUBLE PRECISION, p_lng DOUBLE PRECISION, p_pincode TEXT)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set app_settings;
    v_pin TEXT := nullif(btrim(coalesce(p_pincode, '')), '');
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    IF p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
        IF app_km_between(v_set.store_lat, v_set.store_lng, p_lat, p_lng) <= v_set.delivery_radius_km THEN
            RETURN NULL;
        END IF;
        RETURN 'outside_area';
    END IF;
    IF v_pin IS NULL THEN RETURN NULL; END IF;
    IF v_pin = ANY (v_set.delivery_extra_pincodes)
       OR EXISTS (SELECT 1 FROM unnest(v_set.delivery_pincode_prefixes) pre WHERE v_pin LIKE pre || '%') THEN
        RETURN NULL;
    END IF;
    RETURN 'outside_area';
END $$;
REVOKE ALL ON FUNCTION app_delivery_area_problem(DOUBLE PRECISION, DOUBLE PRECISION, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_delivery_area_problem(DOUBLE PRECISION, DOUBLE PRECISION, TEXT) TO authenticated;

-- Customer: the area, so the app can warn before saving.
CREATE OR REPLACE FUNCTION app_delivery_area() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT jsonb_build_object('store_lat', store_lat, 'store_lng', store_lng, 'radius_km', delivery_radius_km,
                              'pincode_prefixes', delivery_pincode_prefixes, 'extra_pincodes', delivery_extra_pincodes)
      FROM app_settings WHERE id = 1;
$$;
REVOKE ALL ON FUNCTION app_delivery_area() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_delivery_area() TO authenticated;

-- One line of text for an address, as staff and receipts show it.
CREATE OR REPLACE FUNCTION app_address_text(a app_addresses) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
    SELECT concat_ws(', ',
             nullif(btrim(a.house), ''), nullif(btrim(a.street), ''), nullif(btrim(a.area), ''),
             nullif(btrim(a.city), '') || coalesce(' ' || a.pincode, ''));
$$;

-- Before write: at most 10 per customer; the first one is the default.
CREATE OR REPLACE FUNCTION app_addresses_before() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    NEW.updated_at := NOW();
    IF TG_OP = 'INSERT' THEN
        PERFORM 1 FROM app_customers WHERE id = NEW.user_id FOR UPDATE;
        IF (SELECT count(*) FROM app_addresses WHERE user_id = NEW.user_id) >= 10 THEN
            RAISE EXCEPTION 'address:too_many';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM app_addresses WHERE user_id = NEW.user_id) THEN
            NEW.is_default := TRUE;
        END IF;
    ELSIF NEW.user_id <> OLD.user_id THEN
        RAISE EXCEPTION 'address:not_yours';
    END IF;
    IF app_delivery_area_problem(NEW.lat, NEW.lng, NEW.pincode) IS NOT NULL THEN
        RAISE EXCEPTION 'address:outside_area';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_app_addresses_before ON app_addresses;
CREATE TRIGGER trg_app_addresses_before BEFORE INSERT OR UPDATE ON app_addresses
    FOR EACH ROW EXECUTE FUNCTION app_addresses_before();

-- After write: keep one default, and copy it to the profile.
CREATE OR REPLACE FUNCTION app_addresses_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid UUID := coalesce(NEW.user_id, OLD.user_id);
    v_def app_addresses;
BEGIN
    IF TG_OP <> 'DELETE' AND NEW.is_default THEN
        UPDATE app_addresses SET is_default = FALSE
         WHERE user_id = v_uid AND id <> NEW.id AND is_default;
    END IF;
    SELECT * INTO v_def FROM app_addresses WHERE user_id = v_uid AND is_default LIMIT 1;
    IF v_def.id IS NULL THEN
        -- The default was deleted: the newest one left takes over.
        SELECT * INTO v_def FROM app_addresses WHERE user_id = v_uid ORDER BY updated_at DESC LIMIT 1;
        IF v_def.id IS NOT NULL THEN
            UPDATE app_addresses SET is_default = TRUE WHERE id = v_def.id;
            RETURN NULL;  -- that update runs this trigger again and syncs the profile
        END IF;
    END IF;
    IF v_def.id IS NOT NULL THEN
        UPDATE app_customers SET address = app_address_text(v_def), landmark = v_def.landmark WHERE id = v_uid;
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_app_addresses_after ON app_addresses;
CREATE TRIGGER trg_app_addresses_after AFTER INSERT OR UPDATE OF is_default, house, street, area, landmark, city, pincode OR DELETE
    ON app_addresses FOR EACH ROW
    WHEN (pg_trigger_depth() < 3)
    EXECUTE FUNCTION app_addresses_after();

-- Orders keep the pin and landmark of the address they were sent to.
ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS address_id        UUID REFERENCES app_addresses(id) ON DELETE SET NULL;
ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS delivery_landmark TEXT;
ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS delivery_lat      DOUBLE PRECISION;
ALTER TABLE app_orders ADD COLUMN IF NOT EXISTS delivery_lng      DOUBLE PRECISION;

-- Customer: attach a saved address to their delivery order, right after
-- app_place_order (or to change it before it is packed). Sets the text too.
CREATE OR REPLACE FUNCTION app_set_order_address(p_order_id UUID, p_address_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid  UUID := auth.uid();
    v_addr app_addresses;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    SELECT * INTO v_addr FROM app_addresses WHERE id = p_address_id AND user_id = v_uid;
    IF NOT FOUND THEN RAISE EXCEPTION 'address:not_found'; END IF;
    UPDATE app_orders
       SET address_id = v_addr.id,
           delivery_address = app_address_text(v_addr),
           delivery_landmark = v_addr.landmark,
           delivery_lat = v_addr.lat,
           delivery_lng = v_addr.lng
     WHERE id = p_order_id AND user_id = v_uid AND fulfilment = 'delivery'
       AND status IN ('placed', 'quoted', 'confirmed');
    IF NOT FOUND THEN RAISE EXCEPTION 'address:order_locked'; END IF;
END $$;
REVOKE ALL ON FUNCTION app_set_order_address(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_set_order_address(UUID, UUID) TO authenticated;

-- Every delivery order is checked against the area: by its pin, or else by
-- the last 6-digit number in the typed address (a pincode). A typed address
-- with no pincode can't be checked here; staff see it on the order board.
CREATE OR REPLACE FUNCTION app_orders_check_area() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_pincode TEXT;
BEGIN
    IF NEW.fulfilment <> 'delivery' THEN RETURN NEW; END IF;
    -- Staff changes to an order already placed are not blocked.
    IF TG_OP = 'UPDATE' AND NEW.delivery_lat IS NOT DISTINCT FROM OLD.delivery_lat
       AND NEW.delivery_lng IS NOT DISTINCT FROM OLD.delivery_lng
       AND NEW.delivery_address IS NOT DISTINCT FROM OLD.delivery_address THEN
        RETURN NEW;
    END IF;
    SELECT (array_agg(m[1]))[count(*)] INTO v_pincode
      FROM regexp_matches(coalesce(NEW.delivery_address, ''), '(?:^|\D)([1-9][0-9]{5})(?=\D|$)', 'g') m;
    IF app_delivery_area_problem(NEW.delivery_lat, NEW.delivery_lng, v_pincode) IS NOT NULL THEN
        RAISE EXCEPTION 'address:outside_area';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_app_orders_area ON app_orders;
CREATE TRIGGER trg_app_orders_area BEFORE INSERT OR UPDATE OF delivery_address, delivery_lat, delivery_lng, fulfilment ON app_orders
    FOR EACH ROW EXECUTE FUNCTION app_orders_check_area();
