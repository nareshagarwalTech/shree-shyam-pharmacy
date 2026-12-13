-- =============================================================================
-- Migration 031: Customer app push notifications
-- =============================================================================
-- Phones register an Expo push token; the server (Next.js routes using the
-- service-role key) sends offer and order-update pushes through Expo's push
-- service, which forwards to Firebase (Android) and Apple (iOS).
--
-- Consent (DPDP Act 2023): offer pushes are OFF until the customer turns them
-- on in Account, and the time they did so is kept. Order updates are about a
-- service the customer asked for, so they default ON and can be turned off.
--
-- Access: RLS ON, no customer table policies. Customers write only through
-- the RPCs below; the server reads tokens with the service role.
-- Apply to DEV (ypfhudxxyrdskgbikkys) first, never live until launch.
-- =============================================================================

ALTER TABLE app_customers ADD COLUMN IF NOT EXISTS notify_offers     BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE app_customers ADD COLUMN IF NOT EXISTS notify_orders     BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE app_customers ADD COLUMN IF NOT EXISTS offers_consent_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS app_push_tokens (
    token        TEXT         PRIMARY KEY CHECK (token ~ '^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$'),
    user_id      UUID         NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    platform     TEXT         NOT NULL CHECK (platform IN ('ios','android')),
    lang         TEXT         NOT NULL DEFAULT 'en' CHECK (lang IN ('en','hi','te')),  -- app language, for order-update text
    created_at   TIMESTAMPTZ  DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ  DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_push_tokens_user ON app_push_tokens(user_id);
ALTER TABLE app_push_tokens ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en','hi','te'));
ALTER TABLE app_push_tokens ENABLE ROW LEVEL SECURITY;  -- no policies

-- Offer push: send when the offer goes live (now, or at valid_from).
ALTER TABLE app_offers ADD COLUMN IF NOT EXISTS push_enabled  BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE app_offers ADD COLUMN IF NOT EXISTS pushed_at     TIMESTAMPTZ;
ALTER TABLE app_offers ADD COLUMN IF NOT EXISTS pushed_count  INT;
CREATE INDEX IF NOT EXISTS idx_app_offers_push_due ON app_offers(valid_from)
    WHERE push_enabled AND pushed_at IS NULL;

-- ---------------------------------------------------------------------------
-- Customer RPCs
-- ---------------------------------------------------------------------------

-- Register (or move) this phone's token to the signed-in customer. A phone
-- that changes hands moves to the new account. Called again when the app
-- language changes.
CREATE OR REPLACE FUNCTION app_register_push_token(p_token TEXT, p_platform TEXT, p_lang TEXT DEFAULT 'en') RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    IF NOT EXISTS (SELECT 1 FROM app_customers WHERE id = v_uid) THEN
        RAISE EXCEPTION 'Please complete your profile first';
    END IF;
    -- Cap tokens per customer: keep the 5 most recent phones.
    INSERT INTO app_push_tokens (token, user_id, platform, lang)
    VALUES (p_token, v_uid, p_platform, CASE WHEN p_lang IN ('en','hi','te') THEN p_lang ELSE 'en' END)
    ON CONFLICT (token) DO UPDATE SET user_id = v_uid, platform = EXCLUDED.platform,
                                      lang = EXCLUDED.lang, last_seen_at = NOW();
    DELETE FROM app_push_tokens WHERE user_id = v_uid AND token NOT IN (
        SELECT token FROM app_push_tokens WHERE user_id = v_uid ORDER BY last_seen_at DESC LIMIT 5);
END $$;
REVOKE ALL ON FUNCTION app_register_push_token(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_register_push_token(TEXT, TEXT, TEXT) TO authenticated;

-- Called on sign-out so a shared phone stops getting the old account's pushes.
CREATE OR REPLACE FUNCTION app_unregister_push_token(p_token TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    DELETE FROM app_push_tokens WHERE token = p_token AND user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION app_unregister_push_token(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_unregister_push_token(TEXT) TO authenticated;

-- NULL leaves a setting as it is.
CREATE OR REPLACE FUNCTION app_set_notification_prefs(p_offers BOOLEAN DEFAULT NULL, p_orders BOOLEAN DEFAULT NULL)
RETURNS app_customers
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_row app_customers;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    UPDATE app_customers SET
        notify_offers     = coalesce(p_offers, notify_offers),
        notify_orders     = coalesce(p_orders, notify_orders),
        offers_consent_at = CASE
            WHEN p_offers IS TRUE AND NOT notify_offers THEN NOW()
            WHEN p_offers IS FALSE THEN NULL
            ELSE offers_consent_at END,
        updated_at = NOW()
    WHERE id = auth.uid()
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'Please complete your profile first'; END IF;
    RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION app_set_notification_prefs(BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_set_notification_prefs(BOOLEAN, BOOLEAN) TO authenticated;

-- ---------------------------------------------------------------------------
-- Server-side (service role only)
-- ---------------------------------------------------------------------------

-- Tokens to send an offer to: the offer's audience, opted in to offers.
CREATE OR REPLACE FUNCTION app_offer_push_tokens(p_offer_id UUID) RETURNS TABLE (token TEXT, user_id UUID, lang TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT t.token, t.user_id, t.lang
      FROM app_offers o
      JOIN app_customers c ON c.notify_offers
      JOIN app_push_tokens t ON t.user_id = c.id
     WHERE o.id = p_offer_id AND app_offer_for_user(o, c.id);
$$;
REVOKE ALL ON FUNCTION app_offer_push_tokens(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_offer_push_tokens(UUID) TO service_role;

-- Claim offers whose push is due (live now, not yet sent). Marking them in
-- the same statement means two overlapping cron runs never double-send.
CREATE OR REPLACE FUNCTION app_claim_due_offer_pushes(p_limit INT DEFAULT 10) RETURNS SETOF app_offers
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    UPDATE app_offers o SET pushed_at = NOW()
     WHERE o.id IN (
        SELECT id FROM app_offers
         WHERE push_enabled AND pushed_at IS NULL AND is_active
           AND valid_from <= NOW() AND (valid_to IS NULL OR valid_to > NOW())
         ORDER BY valid_from
         LIMIT p_limit
         FOR UPDATE SKIP LOCKED)
    RETURNING o.*;
$$;
REVOKE ALL ON FUNCTION app_claim_due_offer_pushes(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_claim_due_offer_pushes(INT) TO service_role;
