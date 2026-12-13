-- =============================================================================
-- Migration 032: Customer app share links for health records
-- =============================================================================
-- A customer can share one or more locker records with anyone (a doctor, a
-- family member) through a link: shreeshyampharmacy.com/s/<token>.
--
--   * Links expire (24 hours, 7 days or 30 days; 7 days by default).
--   * Optional 4-digit PIN, stored only as a bcrypt hash. Five wrong tries
--     lock the link for 15 minutes.
--   * Every open is logged, so the customer sees when it was viewed.
--   * The customer can revoke a link at any time.
--   * Files are served by the website through short-lived signed URLs; the
--     link itself never contains a file path.
--
-- Access: RLS ON with no table policies. Customers use the RPCs below; the
-- public page calls app_open_share_link() through the service-role API route.
-- Needs pgcrypto (enabled by default on Supabase, in schema `extensions`).
-- Apply to DEV (ypfhudxxyrdskgbikkys) first, never live until launch.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS app_share_links (
    id                 UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    token              TEXT         NOT NULL UNIQUE,
    user_id            UUID         NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    record_ids         UUID[]       NOT NULL CHECK (cardinality(record_ids) BETWEEN 1 AND 20),
    label              TEXT         CHECK (label IS NULL OR length(label) <= 60),
    pin_hash           TEXT,
    expires_at         TIMESTAMPTZ  NOT NULL,
    revoked_at         TIMESTAMPTZ,
    open_count         INT          NOT NULL DEFAULT 0,
    last_opened_at     TIMESTAMPTZ,
    failed_pin_count   INT          NOT NULL DEFAULT 0,
    locked_until       TIMESTAMPTZ,
    created_at         TIMESTAMPTZ  DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_share_links_user ON app_share_links(user_id, created_at DESC);
ALTER TABLE app_share_links ENABLE ROW LEVEL SECURITY;  -- no policies

CREATE TABLE IF NOT EXISTS app_share_opens (
    id         BIGINT       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    link_id    UUID         NOT NULL REFERENCES app_share_links(id) ON DELETE CASCADE,
    opened_at  TIMESTAMPTZ  DEFAULT NOW(),
    outcome    TEXT         NOT NULL CHECK (outcome IN ('ok','bad_pin','locked'))
);
CREATE INDEX IF NOT EXISTS idx_app_share_opens_link ON app_share_opens(link_id, opened_at DESC);
ALTER TABLE app_share_opens ENABLE ROW LEVEL SECURITY;  -- no policies

-- ---------------------------------------------------------------------------
-- Customer RPCs
-- ---------------------------------------------------------------------------

-- Returns { id, token, expires_at }. p_hours must be 24, 168 or 720.
CREATE OR REPLACE FUNCTION app_create_share_link(
    p_record_ids UUID[],
    p_hours      INT  DEFAULT 168,
    p_pin        TEXT DEFAULT NULL,
    p_label      TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
    v_uid   UUID := auth.uid();
    v_ids   UUID[];
    v_token TEXT;
    v_row   app_share_links;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    IF p_hours NOT IN (24, 168, 720) THEN RAISE EXCEPTION 'Invalid expiry'; END IF;
    IF p_pin IS NOT NULL AND p_pin !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'PIN must be 4 digits'; END IF;

    SELECT array_agg(DISTINCT id) INTO v_ids
      FROM app_health_records WHERE id = ANY(p_record_ids) AND user_id = v_uid;
    IF v_ids IS NULL OR cardinality(v_ids) <> cardinality(ARRAY(SELECT DISTINCT unnest(p_record_ids))) THEN
        RAISE EXCEPTION 'Pick records from your own locker';
    END IF;
    IF cardinality(v_ids) > 20 THEN RAISE EXCEPTION 'Share at most 20 records at once'; END IF;

    -- 144 random bits, URL-safe.
    v_token := translate(encode(gen_random_bytes(18), 'base64'), '+/', '-_');

    INSERT INTO app_share_links (token, user_id, record_ids, label, pin_hash, expires_at)
    VALUES (v_token, v_uid, v_ids, nullif(trim(p_label), ''),
            CASE WHEN p_pin IS NULL THEN NULL ELSE crypt(p_pin, gen_salt('bf', 8)) END,
            NOW() + make_interval(hours => p_hours))
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('id', v_row.id, 'token', v_row.token, 'expires_at', v_row.expires_at);
END $$;
REVOKE ALL ON FUNCTION app_create_share_link(UUID[], INT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_create_share_link(UUID[], INT, TEXT, TEXT) TO authenticated;

-- The customer's links, newest first, without the PIN hash.
CREATE OR REPLACE FUNCTION app_my_share_links()
RETURNS TABLE (
    id UUID, token TEXT, record_ids UUID[], label TEXT, has_pin BOOLEAN,
    expires_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ, open_count INT, last_opened_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ, record_titles TEXT[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT l.id, l.token, l.record_ids, l.label, l.pin_hash IS NOT NULL,
           l.expires_at, l.revoked_at, l.open_count, l.last_opened_at, l.created_at,
           ARRAY(SELECT r.title FROM app_health_records r WHERE r.id = ANY(l.record_ids) ORDER BY r.title)
      FROM app_share_links l
     WHERE l.user_id = auth.uid()
     ORDER BY l.created_at DESC
     LIMIT 100;
$$;
REVOKE ALL ON FUNCTION app_my_share_links() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_my_share_links() TO authenticated;

CREATE OR REPLACE FUNCTION app_revoke_share_link(p_id UUID) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    UPDATE app_share_links SET revoked_at = coalesce(revoked_at, NOW())
     WHERE id = p_id AND user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION app_revoke_share_link(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_revoke_share_link(UUID) TO authenticated;

-- ---------------------------------------------------------------------------
-- Public page (service role only)
-- ---------------------------------------------------------------------------
-- status: ok | pin_needed | bad_pin | locked | expired | revoked | not_found
-- On ok, returns the records (files as storage paths; the API signs them).
CREATE OR REPLACE FUNCTION app_open_share_link(p_token TEXT, p_pin TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
    v_link app_share_links;
    v_name TEXT;
BEGIN
    SELECT * INTO v_link FROM app_share_links WHERE token = p_token FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
    IF v_link.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('status', 'revoked'); END IF;
    IF v_link.expires_at <= NOW() THEN RETURN jsonb_build_object('status', 'expired'); END IF;

    IF v_link.pin_hash IS NOT NULL THEN
        IF v_link.locked_until IS NOT NULL AND v_link.locked_until > NOW() THEN
            INSERT INTO app_share_opens (link_id, outcome) VALUES (v_link.id, 'locked');
            RETURN jsonb_build_object('status', 'locked', 'until', v_link.locked_until);
        END IF;
        IF p_pin IS NULL OR p_pin = '' THEN RETURN jsonb_build_object('status', 'pin_needed'); END IF;
        IF crypt(p_pin, v_link.pin_hash) <> v_link.pin_hash THEN
            UPDATE app_share_links SET
                failed_pin_count = failed_pin_count + 1,
                locked_until = CASE WHEN failed_pin_count + 1 >= 5 THEN NOW() + interval '15 minutes' END
             WHERE id = v_link.id;
            INSERT INTO app_share_opens (link_id, outcome) VALUES (v_link.id, 'bad_pin');
            RETURN jsonb_build_object('status', 'bad_pin');
        END IF;
    END IF;

    UPDATE app_share_links SET open_count = open_count + 1, last_opened_at = NOW(),
                               failed_pin_count = 0, locked_until = NULL
     WHERE id = v_link.id;
    INSERT INTO app_share_opens (link_id, outcome) VALUES (v_link.id, 'ok');

    SELECT split_part(coalesce(name, ''), ' ', 1) INTO v_name FROM app_customers WHERE id = v_link.user_id;

    RETURN jsonb_build_object(
        'status', 'ok',
        'shared_by', nullif(v_name, ''),
        'label', v_link.label,
        'expires_at', v_link.expires_at,
        'records', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'id', r.id, 'kind', r.kind, 'title', r.title, 'provider', r.provider,
                       'record_date', r.record_date, 'note', r.note, 'file_paths', r.file_paths)
                   ORDER BY r.record_date DESC NULLS LAST, r.created_at DESC)
              FROM app_health_records r
             WHERE r.id = ANY(v_link.record_ids) AND r.user_id = v_link.user_id), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION app_open_share_link(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_open_share_link(TEXT, TEXT) TO service_role;
