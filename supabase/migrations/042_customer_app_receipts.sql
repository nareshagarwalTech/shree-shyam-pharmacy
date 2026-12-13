-- 042: Earn points from shop receipts
--
-- A customer who bought at the counter (and whose bill didn't earn points on
-- its own, say because the bill was under another phone number) uploads a
-- photo of the bill with its number, date and amount. The manager checks it
-- in /manager/points (Receipts tab) and approves or rejects it with a reason.
--
--   * Approved and matched to a bill in sales_transactions: the bill now
--     belongs to that customer, and earns through app_sync_bill_points like
--     any counter bill (edits and deletes of the bill adjust the points).
--   * Approved with no bill found (bills not imported yet): the manager
--     confirms the amount and the points are given once, as kind 'earn'.
--   * Approved receipts count as a purchase for refer-a-friend (040).
--
-- Guards: a photo is required; the bill can't be older than
-- receipt_max_age_days or in the future; one claim per bill number (pending
-- or approved); a bill that already earned points can't be claimed; a few
-- uploads a day and a few waiting at once per customer.
--
-- Needs 035, 037, 040, 041.

ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS receipts_enabled      BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS receipt_max_age_days  INT     NOT NULL DEFAULT 30
    CHECK (receipt_max_age_days BETWEEN 1 AND 365);
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS receipt_daily_limit   INT     NOT NULL DEFAULT 3
    CHECK (receipt_daily_limit BETWEEN 1 AND 50);
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS receipt_max_pending   INT     NOT NULL DEFAULT 5
    CHECK (receipt_max_pending BETWEEN 1 AND 50);

CREATE TABLE IF NOT EXISTS app_receipts (
    id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID          NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    bill_no       TEXT          NOT NULL CHECK (length(bill_no) BETWEEN 1 AND 40),
    bill_key      TEXT          NOT NULL,          -- bill_no upper-cased, letters and digits only
    bill_date     DATE          NOT NULL,
    amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0 AND amount <= 200000),
    photo_paths   TEXT[]        NOT NULL CHECK (cardinality(photo_paths) BETWEEN 1 AND 3),
    status        TEXT          NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    sale_id       UUID,                            -- sales_transactions.id once matched (no FK: staff table)
    points        INT,                             -- points given on approval
    reject_reason TEXT,
    reviewed_by   TEXT,
    reviewed_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ   DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_receipts_user ON app_receipts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_receipts_status ON app_receipts(status, created_at);
-- One live claim per bill number, and one approved claim per shop bill.
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_receipts_bill ON app_receipts(bill_key) WHERE status IN ('pending','approved');
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_receipts_sale ON app_receipts(sale_id) WHERE status = 'approved';

ALTER TABLE app_receipts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_receipts_own ON app_receipts;
CREATE POLICY app_receipts_own ON app_receipts FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON app_receipts FROM anon;
REVOKE INSERT, UPDATE, DELETE ON app_receipts FROM authenticated;
GRANT SELECT ON app_receipts TO authenticated;

ALTER TABLE app_points_ledger ADD COLUMN IF NOT EXISTS receipt_id UUID REFERENCES app_receipts(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION app_bill_key(p TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
    SELECT upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- The shop bill with this number, if the billing data has it.
CREATE OR REPLACE FUNCTION app_find_sale(p_bill_key TEXT) RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT id FROM sales_transactions WHERE app_bill_key(feed_no) = p_bill_key ORDER BY feed_date DESC LIMIT 1;
$$;
REVOKE ALL ON FUNCTION app_find_sale(TEXT) FROM PUBLIC, anon, authenticated;

-- Has this shop bill already given points to anyone?
CREATE OR REPLACE FUNCTION app_sale_points_owner(p_sale_id UUID) RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT user_id FROM app_points_ledger WHERE sale_id = p_sale_id
     GROUP BY user_id HAVING sum(points) > 0 LIMIT 1;
$$;
REVOKE ALL ON FUNCTION app_sale_points_owner(UUID) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Customer: send a receipt. Errors are 'receipt:<reason>'.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_submit_receipt(p_bill_no TEXT, p_bill_date DATE, p_amount NUMERIC, p_photo_paths TEXT[])
RETURNS app_receipts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid   UUID := auth.uid();
    v_set   app_settings;
    v_bill  TEXT := btrim(coalesce(p_bill_no, ''));
    v_key   TEXT := app_bill_key(p_bill_no);
    v_today DATE := (NOW() AT TIME ZONE 'Asia/Kolkata')::date;
    v_sale  UUID;
    v_row   app_receipts;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    IF NOT (v_set.points_enabled AND v_set.receipts_enabled) THEN RAISE EXCEPTION 'receipt:off'; END IF;
    IF NOT EXISTS (SELECT 1 FROM app_customers WHERE id = v_uid) THEN RAISE EXCEPTION 'Not signed in'; END IF;
    IF v_key = '' OR length(v_bill) > 40 THEN RAISE EXCEPTION 'receipt:bill_no'; END IF;
    IF p_bill_date IS NULL OR p_bill_date > v_today THEN RAISE EXCEPTION 'receipt:date'; END IF;
    IF p_bill_date < v_today - v_set.receipt_max_age_days THEN RAISE EXCEPTION 'receipt:too_old'; END IF;
    IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 200000 THEN RAISE EXCEPTION 'receipt:amount'; END IF;
    IF cardinality(coalesce(p_photo_paths, '{}')) NOT BETWEEN 1 AND 3 THEN RAISE EXCEPTION 'receipt:photo'; END IF;
    IF EXISTS (SELECT 1 FROM unnest(p_photo_paths) p WHERE p NOT LIKE v_uid::text || '/receipts/%') THEN
        RAISE EXCEPTION 'receipt:photo';
    END IF;

    -- Serialise this customer's uploads so the limits hold.
    PERFORM 1 FROM app_customers WHERE id = v_uid FOR UPDATE;
    IF (SELECT count(*) FROM app_receipts WHERE user_id = v_uid AND created_at > NOW() - interval '1 day')
         >= v_set.receipt_daily_limit THEN
        RAISE EXCEPTION 'receipt:slow_down';
    END IF;
    IF (SELECT count(*) FROM app_receipts WHERE user_id = v_uid AND status = 'pending') >= v_set.receipt_max_pending THEN
        RAISE EXCEPTION 'receipt:too_many_pending';
    END IF;
    IF EXISTS (SELECT 1 FROM app_receipts WHERE bill_key = v_key AND status IN ('pending','approved')) THEN
        RAISE EXCEPTION 'receipt:already_sent';
    END IF;
    v_sale := app_find_sale(v_key);
    IF v_sale IS NOT NULL AND app_sale_points_owner(v_sale) IS NOT NULL THEN
        RAISE EXCEPTION 'receipt:already_counted';
    END IF;

    INSERT INTO app_receipts (user_id, bill_no, bill_key, bill_date, amount, photo_paths)
    VALUES (v_uid, v_bill, v_key, p_bill_date, round(p_amount, 2), p_photo_paths)
    RETURNING * INTO v_row;
    RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION app_submit_receipt(TEXT, DATE, NUMERIC, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_submit_receipt(TEXT, DATE, NUMERIC, TEXT[]) TO authenticated;

-- Customer: rules for the upload screen.
CREATE OR REPLACE FUNCTION app_receipt_rules() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT jsonb_build_object('enabled', points_enabled AND receipts_enabled,
                              'max_age_days', receipt_max_age_days,
                              'per_rupee', points_per_rupee)
      FROM app_settings WHERE id = 1;
$$;
REVOKE ALL ON FUNCTION app_receipt_rules() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_receipt_rules() TO authenticated;

-- ---------------------------------------------------------------------------
-- Bill points: an approved receipt makes its customer the bill's owner.
-- ---------------------------------------------------------------------------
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
    v_by_receipt BOOLEAN := FALSE;
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    SELECT * INTO v_sale FROM sales_transactions WHERE id = p_sale_id;

    -- A receipt the manager approved for this bill (042) decides who owns it;
    -- otherwise the customer whose phone matches, from their join day.
    IF v_sale.id IS NOT NULL THEN
        SELECT user_id INTO v_uid FROM app_receipts WHERE sale_id = p_sale_id AND status = 'approved';
        v_by_receipt := v_uid IS NOT NULL;
    END IF;
    IF v_sale.id IS NOT NULL AND v_uid IS NULL THEN
        SELECT c.id INTO v_uid FROM app_customers c
         WHERE app_phone10(c.phone) = app_phone10(v_sale.customer_phone)
           AND v_sale.feed_date >= (c.created_at AT TIME ZONE 'Asia/Kolkata')::date
         ORDER BY c.created_at LIMIT 1;
    END IF;

    IF v_uid IS NOT NULL AND v_set.points_enabled AND (v_set.points_counter_bills OR v_by_receipt)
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


-- ---------------------------------------------------------------------------
-- Manager: approve or reject. Service role only (/api/points checks the
-- manager login). Errors are 'receipt:<reason>' or 'adjust:<reason>'.
--   approve + p_sale_id   -> linked to that shop bill, points follow the bill
--   approve, no p_sale_id -> p_amount (or the customer's amount) earns once
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_admin_review_receipt(
    p_id       UUID,
    p_approve  BOOLEAN,
    p_by       TEXT,
    p_reason   TEXT DEFAULT NULL,
    p_sale_id  UUID DEFAULT NULL,
    p_amount   NUMERIC DEFAULT NULL
) RETURNS app_receipts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set    app_settings;
    v_r      app_receipts;
    v_by     TEXT := nullif(btrim(coalesce(p_by, '')), '');
    v_reason TEXT := nullif(btrim(coalesce(p_reason, '')), '');
    v_sale   sales_transactions;
    v_owner  UUID;
    v_amount NUMERIC;
    v_points INT;
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    IF v_by IS NULL THEN RAISE EXCEPTION 'adjust:name_needed'; END IF;
    SELECT * INTO v_r FROM app_receipts WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'receipt:not_found'; END IF;
    IF v_r.status <> 'pending' THEN RAISE EXCEPTION 'receipt:already_reviewed'; END IF;

    IF NOT p_approve THEN
        IF v_reason IS NULL OR length(v_reason) < 3 THEN RAISE EXCEPTION 'adjust:reason_needed'; END IF;
        UPDATE app_receipts SET status = 'rejected', reject_reason = left(v_reason, 200),
                                reviewed_by = left(v_by, 60), reviewed_at = NOW()
         WHERE id = p_id RETURNING * INTO v_r;
        RETURN v_r;
    END IF;

    IF p_sale_id IS NOT NULL THEN
        SELECT * INTO v_sale FROM sales_transactions WHERE id = p_sale_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'receipt:sale_not_found'; END IF;
        IF EXISTS (SELECT 1 FROM app_receipts WHERE sale_id = p_sale_id AND status = 'approved') THEN
            RAISE EXCEPTION 'receipt:already_counted';
        END IF;
        v_owner := app_sale_points_owner(p_sale_id);
        IF v_owner IS NOT NULL AND v_owner <> v_r.user_id THEN RAISE EXCEPTION 'receipt:already_counted'; END IF;
        IF coalesce(v_sale.net_amount, 0) <= 0 THEN RAISE EXCEPTION 'receipt:amount'; END IF;

        UPDATE app_receipts SET status = 'approved', sale_id = p_sale_id, amount = v_sale.net_amount,
                                reviewed_by = left(v_by, 60), reviewed_at = NOW()
         WHERE id = p_id;
        PERFORM app_sync_bill_points(p_sale_id);
        UPDATE app_receipts
           SET points = (SELECT coalesce(sum(points), 0) FROM app_points_ledger
                          WHERE sale_id = p_sale_id AND user_id = v_r.user_id)
         WHERE id = p_id RETURNING * INTO v_r;
        RETURN v_r;
    END IF;

    v_amount := round(coalesce(p_amount, v_r.amount), 2);
    IF v_amount <= 0 OR v_amount > 200000 THEN RAISE EXCEPTION 'receipt:amount'; END IF;
    v_points := floor(v_amount * v_set.points_per_rupee)::INT;
    UPDATE app_receipts SET status = 'approved', amount = v_amount, points = v_points,
                            reviewed_by = left(v_by, 60), reviewed_at = NOW()
     WHERE id = p_id RETURNING * INTO v_r;
    IF v_points > 0 THEN
        INSERT INTO app_points_ledger (user_id, kind, points, remaining, expires_at, receipt_id, bill_no, adjusted_by)
        VALUES (v_r.user_id, 'earn', v_points, v_points,
                NOW() + make_interval(days => v_set.points_expiry_days), v_r.id, v_r.bill_no, left(v_by, 60));
    END IF;
    RETURN v_r;
END $$;
REVOKE ALL ON FUNCTION app_admin_review_receipt(UUID, BOOLEAN, TEXT, TEXT, UUID, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_admin_review_receipt(UUID, BOOLEAN, TEXT, TEXT, UUID, NUMERIC) TO service_role;

-- Review queue: each receipt with its customer and the best shop-bill match
-- (same bill number; else same day +-1 and amount +-2).
CREATE OR REPLACE VIEW app_receipt_queue AS
SELECT r.*, c.name, c.phone,
       m.id          AS match_sale_id,
       m.feed_no     AS match_bill_no,
       m.feed_date   AS match_date,
       m.net_amount  AS match_amount,
       m.customer_phone AS match_phone,
       m.by_number   AS match_by_number,
       CASE WHEN m.id IS NULL THEN NULL ELSE app_sale_points_owner(m.id) END AS match_points_owner
  FROM app_receipts r
  JOIN app_customers c ON c.id = r.user_id
  LEFT JOIN LATERAL (
        SELECT s.id, s.feed_no, s.feed_date, s.net_amount, s.customer_phone,
               app_bill_key(s.feed_no) = r.bill_key AS by_number
          FROM sales_transactions s
         WHERE (r.sale_id IS NOT NULL AND s.id = r.sale_id)
            OR (r.sale_id IS NULL AND (app_bill_key(s.feed_no) = r.bill_key
                OR (s.feed_date BETWEEN r.bill_date - 1 AND r.bill_date + 1 AND abs(s.net_amount - r.amount) <= 2)))
         ORDER BY (app_bill_key(s.feed_no) = r.bill_key) DESC, abs(s.net_amount - r.amount), abs(s.feed_date - r.bill_date)
         LIMIT 1) m ON TRUE;
REVOKE ALL ON app_receipt_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_receipt_queue TO service_role;

-- Approved receipts count as a purchase for refer-a-friend.
CREATE OR REPLACE FUNCTION app_has_purchase(p_uid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM app_orders WHERE user_id = p_uid AND (payment_status = 'paid' OR status = 'completed'))
        OR EXISTS (SELECT 1 FROM app_points_ledger WHERE user_id = p_uid AND kind = 'earn'
                     AND (sale_id IS NOT NULL OR receipt_id IS NOT NULL));
$$;
REVOKE ALL ON FUNCTION app_has_purchase(UUID) FROM PUBLIC, anon, authenticated;

-- 040's referral trigger, now also counting receipt purchases.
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
    IF NEW.kind = 'earn' AND (NEW.order_id IS NOT NULL OR NEW.sale_id IS NOT NULL OR NEW.receipt_id IS NOT NULL) THEN
        SELECT * INTO v_ref FROM app_referrals WHERE referred_id = NEW.user_id AND status = 'pending' FOR UPDATE;
        IF v_ref.id IS NULL OR NOT v_set.referral_enabled THEN RETURN NULL; END IF;
        SELECT created_at INTO v_joined FROM app_customers WHERE id = NEW.user_id;
        IF NOW() > v_joined + make_interval(days => v_set.referral_window_days) THEN
            UPDATE app_referrals SET status = 'expired' WHERE id = v_ref.id;
            RETURN NULL;
        END IF;
        IF NEW.order_id IS NOT NULL THEN
            SELECT quoted_amount - coalesce(discount_amount, 0) INTO v_amount FROM app_orders WHERE id = NEW.order_id;
        ELSIF NEW.sale_id IS NOT NULL THEN
            SELECT net_amount INTO v_amount FROM sales_transactions WHERE id = NEW.sale_id;
        ELSE
            SELECT amount INTO v_amount FROM app_receipts WHERE id = NEW.receipt_id;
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

-- History view gains the receipt link (041 + receipt_id).
CREATE OR REPLACE VIEW app_points_history AS
SELECT l.id, l.user_id, c.name, c.phone, l.kind, l.points, l.remaining, l.expires_at,
       l.note, l.adjusted_by, l.admin_reason, l.created_at,
       o.order_no, l.order_id, l.reward_code_id, rc.code AS reward_code,
       l.referral_id, l.bill_no, l.receipt_id
  FROM app_points_ledger l
  JOIN app_customers c ON c.id = l.user_id
  LEFT JOIN app_orders o ON o.id = l.order_id
  LEFT JOIN app_reward_codes rc ON rc.id = l.reward_code_id;
REVOKE ALL ON app_points_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_points_history TO service_role;
