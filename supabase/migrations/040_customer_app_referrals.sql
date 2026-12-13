-- =============================================================================
-- 040: Refer a friend
-- =============================================================================
-- Naresh (Dec 13 2026): every customer gets an easy-to-share referral link.
-- When a friend joins with it and makes a purchase of at least ₹1000, both
-- get 1000 points. Amount, points and limits are manager settings.
--
-- How it works
--   * Each customer has a short code (e.g. RAVI4K7), made on first use.
--     Link: https://shreeshyampharmacy.com/r/<code>
--   * The friend enters/opens the code within referral_claim_days of joining
--     (app_claim_referral). A pending row is stored.
--   * The first purchase that earns points (app order paid/completed, or a
--     counter bill, migrations 035/037) of at least referral_min_order, within
--     referral_window_days of joining, rewards both sides. Hooked on the
--     points ledger, so it follows the same "paid, not just placed" rule.
--   * If that purchase is refunded, cancelled or removed, both bonuses are
--     taken back (as far as unspent points allow) and the referral is void.
--
-- Abuse guards
--   * No self-referral; one referral per friend, ever, per phone number (kept
--     even if the account is deleted and made again).
--   * The friend must be new: no app purchase yet and no earlier shop bill on
--     their phone number.
--   * The referrer must have made at least one paid purchase themselves.
--   * Caps: referral_daily_cap new friends per referrer per day,
--     referral_max_per_customer rewards per referrer in total, and 10 wrong
--     code attempts per customer per day.
-- Run after 038.

ALTER TABLE app_settings
    ADD COLUMN IF NOT EXISTS referral_enabled          BOOLEAN       NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS referral_points           INT           NOT NULL DEFAULT 1000 CHECK (referral_points BETWEEN 0 AND 100000),
    ADD COLUMN IF NOT EXISTS referral_min_order        NUMERIC(10,2) NOT NULL DEFAULT 1000 CHECK (referral_min_order >= 0),
    ADD COLUMN IF NOT EXISTS referral_daily_cap        INT           NOT NULL DEFAULT 5 CHECK (referral_daily_cap BETWEEN 1 AND 100),
    ADD COLUMN IF NOT EXISTS referral_max_per_customer INT           NOT NULL DEFAULT 50 CHECK (referral_max_per_customer BETWEEN 1 AND 1000),
    ADD COLUMN IF NOT EXISTS referral_claim_days       INT           NOT NULL DEFAULT 7 CHECK (referral_claim_days BETWEEN 1 AND 90),
    ADD COLUMN IF NOT EXISTS referral_window_days      INT           NOT NULL DEFAULT 60 CHECK (referral_window_days BETWEEN 7 AND 365);

ALTER TABLE app_customers ADD COLUMN IF NOT EXISTS referral_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_customers_referral_code ON app_customers(referral_code) WHERE referral_code IS NOT NULL;

-- Ledger: a new kind for referral bonuses.
ALTER TABLE app_points_ledger DROP CONSTRAINT IF EXISTS app_points_ledger_kind_check;
ALTER TABLE app_points_ledger ADD CONSTRAINT app_points_ledger_kind_check
    CHECK (kind IN ('earn','redeem','reverse','adjust','referral'));

CREATE TABLE IF NOT EXISTS app_referrals (
    id               UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    referrer_id      UUID          REFERENCES app_customers(id) ON DELETE SET NULL,
    referred_id      UUID          REFERENCES app_customers(id) ON DELETE SET NULL,
    referred_phone10 TEXT          NOT NULL,
    code             TEXT          NOT NULL,
    status           TEXT          NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','rewarded','void','expired')),
    order_id         UUID          REFERENCES app_orders(id) ON DELETE SET NULL,
    sale_id          UUID,          -- sales_transactions.id (no FK: staff table)
    amount           NUMERIC(10,2),
    points           INT,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    rewarded_at      TIMESTAMPTZ,
    voided_at        TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_referrals_phone ON app_referrals(referred_phone10);
CREATE INDEX IF NOT EXISTS idx_app_referrals_referrer ON app_referrals(referrer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_referrals_referred ON app_referrals(referred_id) WHERE status = 'pending';
ALTER TABLE app_referrals ENABLE ROW LEVEL SECURITY;  -- no policies: read through RPCs

ALTER TABLE app_points_ledger ADD COLUMN IF NOT EXISTS referral_id UUID REFERENCES app_referrals(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS app_referral_attempts (
    user_id    UUID        NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_referral_attempts ON app_referral_attempts(user_id, created_at);
ALTER TABLE app_referral_attempts ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Codes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_referral_code_for(p_uid UUID) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
    v_code   TEXT;
    v_prefix TEXT;
    v_try    INT := 0;
BEGIN
    SELECT referral_code, left(regexp_replace(upper(coalesce(name, '')), '[^A-Z]', '', 'g'), 4)
      INTO v_code, v_prefix FROM app_customers WHERE id = p_uid;
    IF v_code IS NOT NULL THEN RETURN v_code; END IF;
    IF coalesce(length(v_prefix), 0) < 2 THEN v_prefix := 'KIT'; END IF;
    LOOP
        v_try := v_try + 1;
        -- 3 characters with no look-alikes (0/O, 1/I/L).
        v_code := v_prefix || (SELECT string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::INT, 1), '')
                                 FROM generate_series(1, CASE WHEN v_try > 5 THEN 5 ELSE 3 END));
        BEGIN
            UPDATE app_customers SET referral_code = v_code WHERE id = p_uid;
            RETURN v_code;
        EXCEPTION WHEN unique_violation THEN
            IF v_try > 20 THEN RAISE; END IF;
        END;
    END LOOP;
END $$;
REVOKE ALL ON FUNCTION app_referral_code_for(UUID) FROM PUBLIC, anon, authenticated;

-- Has this customer made a paid purchase (app order or counter bill points)?
CREATE OR REPLACE FUNCTION app_has_purchase(p_uid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM app_orders WHERE user_id = p_uid AND (payment_status = 'paid' OR status = 'completed'))
        OR EXISTS (SELECT 1 FROM app_points_ledger WHERE user_id = p_uid AND kind = 'earn' AND sale_id IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION app_has_purchase(UUID) FROM PUBLIC, anon, authenticated;

-- Is this customer still able to be referred? NULL if yes, else the reason.
CREATE OR REPLACE FUNCTION app_referral_newcomer_problem(p_uid UUID) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set app_settings;
    v_me  app_customers;
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    IF NOT v_set.referral_enabled OR NOT v_set.points_enabled THEN RETURN 'off'; END IF;
    SELECT * INTO v_me FROM app_customers WHERE id = p_uid;
    IF v_me.id IS NULL THEN RETURN 'not_signed_in'; END IF;
    IF EXISTS (SELECT 1 FROM app_referrals WHERE referred_phone10 = app_phone10(v_me.phone)) THEN RETURN 'already_referred'; END IF;
    IF v_me.created_at < NOW() - make_interval(days => v_set.referral_claim_days) THEN RETURN 'too_late'; END IF;
    IF app_has_purchase(v_me.id)
       OR EXISTS (SELECT 1 FROM sales_transactions s
                   WHERE app_phone10(s.customer_phone) = app_phone10(v_me.phone)
                     AND s.feed_date < (v_me.created_at AT TIME ZONE 'Asia/Kolkata')::date)
    THEN RETURN 'not_new'; END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app_referral_newcomer_problem(UUID) FROM PUBLIC, anon, authenticated;

-- Why the signed-in customer can't use this code now, or NULL.
CREATE OR REPLACE FUNCTION app_referral_problem(p_uid UUID, p_code TEXT) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set      app_settings;
    v_me       app_customers;
    v_referrer app_customers;
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    SELECT * INTO v_me FROM app_customers WHERE id = p_uid;
    SELECT * INTO v_referrer FROM app_customers WHERE referral_code = upper(trim(p_code));
    IF v_set.referral_enabled AND v_set.points_enabled AND v_me.id IS NOT NULL THEN
        IF v_referrer.id IS NULL THEN RETURN 'not_found'; END IF;
        IF v_referrer.id = v_me.id OR app_phone10(v_referrer.phone) = app_phone10(v_me.phone) THEN RETURN 'self'; END IF;
    END IF;
    RETURN coalesce(app_referral_newcomer_problem(p_uid), app_referral_referrer_problem(v_referrer.id));
END $$;
REVOKE ALL ON FUNCTION app_referral_problem(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- Can this customer bring in another friend now? NULL if yes.
CREATE OR REPLACE FUNCTION app_referral_referrer_problem(p_referrer UUID) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set   app_settings;
    v_today INT;
    v_total INT;
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    IF NOT v_set.referral_enabled OR NOT v_set.points_enabled THEN RETURN 'off'; END IF;
    IF p_referrer IS NULL THEN RETURN 'not_found'; END IF;
    IF NOT app_has_purchase(p_referrer) THEN RETURN 'referrer_not_ready'; END IF;
    SELECT count(*) FILTER (WHERE created_at > NOW() - interval '1 day'),
           count(*) FILTER (WHERE status = 'rewarded')
      INTO v_today, v_total FROM app_referrals WHERE referrer_id = p_referrer;
    IF v_today >= v_set.referral_daily_cap THEN RETURN 'referrer_daily_cap'; END IF;
    IF v_total >= v_set.referral_max_per_customer THEN RETURN 'referrer_max'; END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app_referral_referrer_problem(UUID) FROM PUBLIC, anon, authenticated;

-- Friend: use a referral code. Returns {problem} when it can't be used.
CREATE OR REPLACE FUNCTION app_claim_referral(p_code TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid      UUID := auth.uid();
    v_problem  TEXT;
    v_referrer app_customers;
    v_me       app_customers;
    v_set      app_settings;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'referral:not_signed_in'; END IF;
    IF (SELECT count(*) FROM app_referral_attempts WHERE user_id = v_uid AND created_at > NOW() - interval '1 day') >= 10 THEN
        RAISE EXCEPTION 'referral:too_many_tries';
    END IF;
    -- Serialise claims for the same phone number.
    SELECT * INTO v_me FROM app_customers WHERE id = v_uid FOR UPDATE;
    v_problem := app_referral_problem(v_uid, p_code);
    IF v_problem IS NOT NULL THEN
        -- Returned, not raised, so the failed attempt is still counted.
        IF v_problem = 'not_found' THEN
            INSERT INTO app_referral_attempts (user_id) VALUES (v_uid);
        END IF;
        RETURN jsonb_build_object('problem', v_problem);
    END IF;
    SELECT * INTO v_referrer FROM app_customers WHERE referral_code = upper(trim(p_code));
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    INSERT INTO app_referrals (referrer_id, referred_id, referred_phone10, code)
    VALUES (v_referrer.id, v_uid, app_phone10(v_me.phone), v_referrer.referral_code);
    RETURN jsonb_build_object(
        'problem', NULL,
        'referrer_name', split_part(coalesce(v_referrer.name, ''), ' ', 1),
        'points', v_set.referral_points,
        'min_order', v_set.referral_min_order,
        'window_days', v_set.referral_window_days);
END $$;
REVOKE ALL ON FUNCTION app_claim_referral(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_claim_referral(TEXT) TO authenticated;

-- Customer: my code, link pieces, friends and rules.
CREATE OR REPLACE FUNCTION app_my_referrals() RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid  UUID := auth.uid();
    v_set  app_settings;
    v_me   app_customers;
    v_mine app_referrals;
BEGIN
    IF v_uid IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    SELECT * INTO v_me FROM app_customers WHERE id = v_uid;
    IF v_me.id IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO v_mine FROM app_referrals WHERE referred_id = v_uid;
    RETURN jsonb_build_object(
        'enabled',        v_set.referral_enabled AND v_set.points_enabled,
        'code',           CASE WHEN v_set.referral_enabled THEN app_referral_code_for(v_uid) END,
        'points',         v_set.referral_points,
        'min_order',      v_set.referral_min_order,
        'window_days',    v_set.referral_window_days,
        'can_claim',      app_referral_newcomer_problem(v_uid) IS NULL,
        'share_problem',  app_referral_referrer_problem(v_uid),
        'my_referral',    CASE WHEN v_mine.id IS NULL THEN NULL ELSE jsonb_build_object(
                              'status', v_mine.status,
                              'referrer_name', (SELECT split_part(coalesce(name, ''), ' ', 1) FROM app_customers WHERE id = v_mine.referrer_id),
                              'deadline', v_me.created_at + make_interval(days => v_set.referral_window_days)) END,
        'friends',        coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'name', coalesce(split_part(c.name, ' ', 1), ''),
                       'status', r.status, 'created_at', r.created_at, 'rewarded_at', r.rewarded_at)
                   ORDER BY r.created_at DESC)
              FROM app_referrals r LEFT JOIN app_customers c ON c.id = r.referred_id
             WHERE r.referrer_id = v_uid), '[]'::jsonb),
        'earned',         coalesce((SELECT sum(points) FROM app_points_ledger
                                     WHERE user_id = v_uid AND kind = 'referral'), 0));
END $$;
REVOKE ALL ON FUNCTION app_my_referrals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_my_referrals() TO authenticated;

-- ---------------------------------------------------------------------------
-- Rewarding and taking back (hooked on the points ledger)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_referral_on_ledger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set    app_settings;
    v_ref    app_referrals;
    v_amount NUMERIC;
    v_joined TIMESTAMPTZ;
    v_back   INT;
    v_lot    RECORD;
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;

    -- A purchase earned points: reward a pending referral for this customer.
    IF NEW.kind = 'earn' AND (NEW.order_id IS NOT NULL OR NEW.sale_id IS NOT NULL) THEN
        SELECT * INTO v_ref FROM app_referrals WHERE referred_id = NEW.user_id AND status = 'pending' FOR UPDATE;
        IF v_ref.id IS NULL OR NOT v_set.referral_enabled THEN RETURN NULL; END IF;
        SELECT created_at INTO v_joined FROM app_customers WHERE id = NEW.user_id;
        IF NOW() > v_joined + make_interval(days => v_set.referral_window_days) THEN
            UPDATE app_referrals SET status = 'expired' WHERE id = v_ref.id;
            RETURN NULL;
        END IF;
        IF NEW.order_id IS NOT NULL THEN
            SELECT quoted_amount - coalesce(discount_amount, 0) INTO v_amount FROM app_orders WHERE id = NEW.order_id;
        ELSE
            SELECT net_amount INTO v_amount FROM sales_transactions WHERE id = NEW.sale_id;
        END IF;
        IF coalesce(v_amount, 0) < v_set.referral_min_order THEN RETURN NULL; END IF;

        UPDATE app_referrals
           SET status = 'rewarded', rewarded_at = NOW(), amount = v_amount, points = v_set.referral_points,
               order_id = NEW.order_id, sale_id = NEW.sale_id
         WHERE id = v_ref.id;
        IF v_set.referral_points > 0 THEN
            INSERT INTO app_points_ledger (user_id, kind, points, remaining, expires_at, referral_id, note)
            VALUES (NEW.user_id, 'referral', v_set.referral_points, v_set.referral_points,
                    NOW() + make_interval(days => v_set.points_expiry_days), v_ref.id, 'welcome');
            IF v_ref.referrer_id IS NOT NULL THEN
                INSERT INTO app_points_ledger (user_id, kind, points, remaining, expires_at, referral_id, note)
                VALUES (v_ref.referrer_id, 'referral', v_set.referral_points, v_set.referral_points,
                        NOW() + make_interval(days => v_set.points_expiry_days), v_ref.id,
                        (SELECT split_part(coalesce(name, ''), ' ', 1) FROM app_customers WHERE id = NEW.user_id));
            END IF;
        END IF;
        RETURN NULL;
    END IF;

    -- The qualifying purchase was refunded, cancelled or its bill removed or cut
    -- below the minimum: take both bonuses back and void the referral.
    IF NEW.kind = 'reverse' AND (NEW.order_id IS NOT NULL OR NEW.sale_id IS NOT NULL) THEN
        SELECT * INTO v_ref FROM app_referrals
         WHERE status = 'rewarded'
           AND ((NEW.order_id IS NOT NULL AND order_id = NEW.order_id) OR (NEW.sale_id IS NOT NULL AND sale_id = NEW.sale_id))
         FOR UPDATE;
        IF v_ref.id IS NULL THEN RETURN NULL; END IF;
        IF NEW.sale_id IS NOT NULL
           AND coalesce((SELECT net_amount FROM sales_transactions WHERE id = NEW.sale_id), 0) >= v_set.referral_min_order THEN
            RETURN NULL;  -- bill edited but still qualifies
        END IF;
        UPDATE app_referrals SET status = 'void', voided_at = NOW() WHERE id = v_ref.id;
        FOR v_lot IN SELECT user_id, points FROM app_points_ledger WHERE referral_id = v_ref.id AND kind = 'referral' LOOP
            v_back := app_points_take(v_lot.user_id, v_lot.points);
            IF v_back > 0 THEN
                INSERT INTO app_points_ledger (user_id, kind, points, referral_id, note)
                VALUES (v_lot.user_id, 'reverse', -v_back, v_ref.id, 'referral');
            END IF;
        END LOOP;
    END IF;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_app_points_referral ON app_points_ledger;
CREATE TRIGGER trg_app_points_referral AFTER INSERT ON app_points_ledger
    FOR EACH ROW WHEN (NEW.kind IN ('earn', 'reverse')) EXECUTE FUNCTION app_referral_on_ledger();

-- Manager stats.
CREATE OR REPLACE VIEW app_referral_summary AS
SELECT count(*)                                        AS total,
       count(*) FILTER (WHERE status = 'pending')      AS pending,
       count(*) FILTER (WHERE status = 'rewarded')     AS rewarded,
       count(*) FILTER (WHERE status IN ('void','expired')) AS lapsed,
       coalesce(sum(amount) FILTER (WHERE status = 'rewarded'), 0) AS first_order_value,
       (SELECT coalesce(sum(points), 0) FROM app_points_ledger WHERE kind = 'referral') AS points_given
  FROM app_referrals;
REVOKE ALL ON app_referral_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_referral_summary TO service_role;

-- Public invite page (/r/<code>): only the referrer's first name.
CREATE OR REPLACE FUNCTION app_referral_public(p_code TEXT) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT jsonb_build_object('code', c.referral_code, 'first_name', split_part(coalesce(c.name, ''), ' ', 1),
                              'points', s.referral_points, 'min_order', s.referral_min_order,
                              'enabled', s.referral_enabled AND s.points_enabled)
      FROM app_customers c, app_settings s
     WHERE s.id = 1 AND c.referral_code = upper(trim(p_code));
$$;
REVOKE ALL ON FUNCTION app_referral_public(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_referral_public(TEXT) TO service_role;
