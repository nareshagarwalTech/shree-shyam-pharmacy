-- 041: Manager points tracker
--
-- Lets the manager see every customer's points (balance, what they earned,
-- spent, got from invites, and manual changes), every reward swap, and fix
-- problems by hand:
--   * add or take away points, with a required reason and the name of who did it
--   * cancel an unused reward code and give its points back
--
-- Every manual change is a ledger row (kind 'adjust'), which is never edited
-- or deleted, so the ledger is the audit log. Who did it and why live on the
-- row (adjusted_by, admin_reason); note is the optional line the customer
-- sees in the app.
--
-- Everything here is service-role only: /api/points calls it after checking
-- the manager login. Needs 035 (points) and 040 (referrals).

ALTER TABLE app_points_ledger ADD COLUMN IF NOT EXISTS adjusted_by  TEXT;
ALTER TABLE app_points_ledger ADD COLUMN IF NOT EXISTS admin_reason TEXT;

ALTER TABLE app_reward_codes ADD COLUMN IF NOT EXISTS refunded_at  TIMESTAMPTZ;
ALTER TABLE app_reward_codes ADD COLUMN IF NOT EXISTS refunded_by  TEXT;

-- Manual changes per day are capped so a mistyped amount can't run away.
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS points_adjust_max INT NOT NULL DEFAULT 10000
    CHECK (points_adjust_max BETWEEN 1 AND 1000000);

-- ---------------------------------------------------------------------------
-- Add (+) or take away (-) points by hand.
--   + makes a new lot that expires like earned points.
--   - takes from the lots that expire first; refuses if the balance is short.
-- Returns the ledger row.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_admin_adjust_points(
    p_user_id   UUID,
    p_points    INT,
    p_reason    TEXT,
    p_by        TEXT,
    p_note      TEXT DEFAULT NULL,
    p_order_id  UUID DEFAULT NULL
) RETURNS app_points_ledger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set    app_settings;
    v_reason TEXT := nullif(btrim(coalesce(p_reason, '')), '');
    v_by     TEXT := nullif(btrim(coalesce(p_by, '')), '');
    v_note   TEXT := nullif(btrim(coalesce(p_note, '')), '');
    v_taken  INT;
    v_row    app_points_ledger;
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    IF p_points IS NULL OR p_points = 0 THEN RAISE EXCEPTION 'adjust:zero'; END IF;
    IF abs(p_points) > v_set.points_adjust_max THEN RAISE EXCEPTION 'adjust:too_big'; END IF;
    IF v_reason IS NULL OR length(v_reason) < 3 THEN RAISE EXCEPTION 'adjust:reason_needed'; END IF;
    IF v_by IS NULL THEN RAISE EXCEPTION 'adjust:name_needed'; END IF;
    -- Lock the customer so two changes at once can't both spend the same lots.
    PERFORM 1 FROM app_customers WHERE id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'adjust:not_found'; END IF;
    IF p_order_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM app_orders WHERE id = p_order_id AND user_id = p_user_id) THEN
        RAISE EXCEPTION 'adjust:order_not_theirs';
    END IF;

    IF p_points > 0 THEN
        INSERT INTO app_points_ledger (user_id, kind, points, remaining, expires_at, order_id,
                                       note, adjusted_by, admin_reason)
        VALUES (p_user_id, 'adjust', p_points, p_points,
                NOW() + make_interval(days => v_set.points_expiry_days), p_order_id,
                left(v_note, 120), left(v_by, 60), left(v_reason, 300))
        RETURNING * INTO v_row;
    ELSE
        IF app_points_balance(p_user_id) < -p_points THEN RAISE EXCEPTION 'adjust:not_enough'; END IF;
        v_taken := app_points_take(p_user_id, -p_points);
        IF v_taken < -p_points THEN RAISE EXCEPTION 'adjust:not_enough'; END IF;
        INSERT INTO app_points_ledger (user_id, kind, points, order_id, note, adjusted_by, admin_reason)
        VALUES (p_user_id, 'adjust', p_points, p_order_id,
                left(v_note, 120), left(v_by, 60), left(v_reason, 300))
        RETURNING * INTO v_row;
    END IF;
    RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION app_admin_adjust_points(UUID, INT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_admin_adjust_points(UUID, INT, TEXT, TEXT, TEXT, UUID) TO service_role;

-- ---------------------------------------------------------------------------
-- Cancel a reward code that hasn't been used and give the points back as a
-- fresh lot (note = the reward's title, which the customer sees). Refuses a code already used on an order or already refunded.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_admin_refund_reward(p_code_id UUID, p_reason TEXT, p_by TEXT)
RETURNS app_points_ledger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_set    app_settings;
    v_code   app_reward_codes;
    v_title  TEXT;
    v_reason TEXT := nullif(btrim(coalesce(p_reason, '')), '');
    v_by     TEXT := nullif(btrim(coalesce(p_by, '')), '');
    v_row    app_points_ledger;
BEGIN
    SELECT * INTO v_set FROM app_settings WHERE id = 1;
    IF v_reason IS NULL OR length(v_reason) < 3 THEN RAISE EXCEPTION 'adjust:reason_needed'; END IF;
    IF v_by IS NULL THEN RAISE EXCEPTION 'adjust:name_needed'; END IF;
    SELECT * INTO v_code FROM app_reward_codes WHERE id = p_code_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'refund:not_found'; END IF;
    IF v_code.refunded_at IS NOT NULL THEN RAISE EXCEPTION 'refund:already_refunded'; END IF;
    IF v_code.order_id IS NOT NULL THEN RAISE EXCEPTION 'refund:used'; END IF;

    SELECT title INTO v_title FROM app_offers WHERE id = v_code.offer_id;
    UPDATE app_reward_codes
       SET refunded_at = NOW(), refunded_by = left(v_by, 60),
           expires_at = least(expires_at, NOW())
     WHERE id = v_code.id;
    INSERT INTO app_points_ledger (user_id, kind, points, remaining, expires_at, reward_code_id,
                                   note, adjusted_by, admin_reason)
    VALUES (v_code.user_id, 'adjust', v_code.points_spent, v_code.points_spent,
            NOW() + make_interval(days => v_set.points_expiry_days), v_code.id,
            left(coalesce(v_title, v_code.code), 120), left(v_by, 60), left(v_reason, 300))
    RETURNING * INTO v_row;
    RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION app_admin_refund_reward(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_admin_refund_reward(UUID, TEXT, TEXT) TO service_role;

-- ---------------------------------------------------------------------------
-- One row per app customer with points activity (or any balance).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW app_points_customers AS
SELECT c.id                                                                   AS user_id,
       c.name,
       c.phone,
       c.created_at                                                           AS joined_at,
       coalesce(sum(l.remaining) FILTER (WHERE l.remaining > 0
                 AND (l.expires_at IS NULL OR l.expires_at > NOW())), 0)::INT  AS balance,
       coalesce(sum(l.points) FILTER (WHERE l.kind = 'earn'), 0)::INT          AS earned,
       coalesce(sum(l.points) FILTER (WHERE l.kind = 'referral'), 0)::INT      AS referral,
       coalesce(-sum(l.points) FILTER (WHERE l.kind = 'redeem'), 0)::INT       AS redeemed,
       coalesce(-sum(l.points) FILTER (WHERE l.kind = 'reverse'), 0)::INT      AS taken_back,
       coalesce(sum(l.points) FILTER (WHERE l.kind = 'adjust'), 0)::INT        AS adjusted,
       coalesce(sum(l.remaining) FILTER (WHERE l.remaining > 0
                 AND l.expires_at > NOW()
                 AND l.expires_at <= NOW() + interval '30 days'), 0)::INT      AS expiring_soon,
       coalesce(sum(l.remaining) FILTER (WHERE l.remaining > 0
                 AND l.expires_at <= NOW()), 0)::INT                           AS expired,
       count(l.id) FILTER (WHERE l.kind = 'adjust')::INT                       AS adjust_count,
       max(l.created_at)                                                      AS last_activity
  FROM app_customers c
  LEFT JOIN app_points_ledger l ON l.user_id = c.id
 GROUP BY c.id;
REVOKE ALL ON app_points_customers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_points_customers TO service_role;

-- Every ledger row with what it points at, for one customer's history and the
-- log of manual changes.
CREATE OR REPLACE VIEW app_points_history AS
SELECT l.id, l.user_id, c.name, c.phone, l.kind, l.points, l.remaining, l.expires_at,
       l.note, l.adjusted_by, l.admin_reason, l.created_at,
       o.order_no, l.order_id, l.reward_code_id, rc.code AS reward_code,
       l.referral_id, l.bill_no
  FROM app_points_ledger l
  JOIN app_customers c ON c.id = l.user_id
  LEFT JOIN app_orders o ON o.id = l.order_id
  LEFT JOIN app_reward_codes rc ON rc.id = l.reward_code_id;
REVOKE ALL ON app_points_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_points_history TO service_role;

-- Every reward swap, with where it stands.
CREATE OR REPLACE VIEW app_points_redemptions AS
SELECT rc.id, rc.code, rc.user_id, c.name, c.phone, rc.offer_id, o.title AS reward_title,
       rc.points_spent, rc.created_at, rc.expires_at, rc.order_id, ord.order_no,
       ord.status AS order_status, rc.refunded_at, rc.refunded_by,
       CASE WHEN rc.refunded_at IS NOT NULL THEN 'refunded'
            WHEN rc.order_id IS NOT NULL    THEN 'used'
            WHEN rc.expires_at <= NOW()     THEN 'expired'
            ELSE 'unused' END                                              AS status
  FROM app_reward_codes rc
  JOIN app_customers c ON c.id = rc.user_id
  LEFT JOIN app_offers o ON o.id = rc.offer_id
  LEFT JOIN app_orders ord ON ord.id = rc.order_id;
REVOKE ALL ON app_points_redemptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_points_redemptions TO service_role;

-- Totals now count every kind of points given (purchases, invites and manual
-- additions), not only purchase points. Same columns as 035.
CREATE OR REPLACE VIEW app_points_summary AS
SELECT coalesce(sum(points) FILTER (WHERE points > 0 AND kind IN ('earn','referral','adjust')), 0) AS issued,
       coalesce(-sum(points) FILTER (WHERE kind = 'redeem'), 0)                              AS redeemed,
       coalesce(sum(remaining) FILTER (WHERE remaining > 0 AND expires_at > NOW()), 0)        AS outstanding,
       count(DISTINCT user_id) FILTER (WHERE points > 0)                                      AS members
  FROM app_points_ledger;
REVOKE ALL ON app_points_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_points_summary TO service_role;
