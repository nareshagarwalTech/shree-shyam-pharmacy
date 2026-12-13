-- =============================================================================
-- 038: In-app messages between customers and the pharmacy
-- =============================================================================
-- One conversation per customer. Customers read their own messages (RLS) and
-- write only through app_send_message / app_mark_messages_read. Staff read and
-- reply through /api/messages with the service-role key.
-- Photos go in the existing private 'prescriptions' bucket under
-- <uid>/chat/ (028's storage policies already limit customers to <uid>/).
-- Run after 037.

CREATE TABLE IF NOT EXISTS app_messages (
    id                 UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID         NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    sender             TEXT         NOT NULL CHECK (sender IN ('customer','staff')),
    body               TEXT         CHECK (body IS NULL OR length(body) <= 2000),
    photo_paths        TEXT[]       NOT NULL DEFAULT '{}' CHECK (cardinality(photo_paths) <= 4),
    order_id           UUID         REFERENCES app_orders(id) ON DELETE SET NULL,
    read_at            TIMESTAMPTZ,  -- when the other side read it
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CHECK (coalesce(length(trim(body)), 0) > 0 OR cardinality(photo_paths) > 0)
);
CREATE INDEX IF NOT EXISTS idx_app_messages_user ON app_messages(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_messages_unread_staff ON app_messages(user_id) WHERE sender = 'customer' AND read_at IS NULL;

ALTER TABLE app_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_messages_own ON app_messages;
CREATE POLICY app_messages_own ON app_messages FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Customer sends a message (text and/or up to 4 photos, optionally about one of their orders).
CREATE OR REPLACE FUNCTION app_send_message(p_body TEXT, p_photo_paths TEXT[] DEFAULT '{}', p_order_id UUID DEFAULT NULL)
RETURNS app_messages
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid  UUID := auth.uid();
    v_row  app_messages;
    v_body TEXT := nullif(trim(coalesce(p_body, '')), '');
    v_recent INT;
BEGIN
    IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM app_customers WHERE id = v_uid) THEN
        RAISE EXCEPTION 'chat:not_signed_in';
    END IF;
    IF v_body IS NULL AND cardinality(coalesce(p_photo_paths, '{}')) = 0 THEN RAISE EXCEPTION 'chat:empty'; END IF;
    IF length(v_body) > 2000 THEN RAISE EXCEPTION 'chat:too_long'; END IF;
    IF EXISTS (SELECT 1 FROM unnest(coalesce(p_photo_paths, '{}')) p WHERE p NOT LIKE v_uid::text || '/chat/%') THEN
        RAISE EXCEPTION 'chat:bad_photo';
    END IF;
    IF p_order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app_orders WHERE id = p_order_id AND user_id = v_uid) THEN
        RAISE EXCEPTION 'chat:bad_order';
    END IF;
    -- Simple flood guard: 30 messages a minute.
    SELECT count(*) INTO v_recent FROM app_messages
     WHERE user_id = v_uid AND sender = 'customer' AND created_at > NOW() - interval '1 minute';
    IF v_recent >= 30 THEN RAISE EXCEPTION 'chat:slow_down'; END IF;

    INSERT INTO app_messages (user_id, sender, body, photo_paths, order_id)
    VALUES (v_uid, 'customer', v_body, coalesce(p_photo_paths, '{}'), p_order_id)
    RETURNING * INTO v_row;
    RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION app_send_message(TEXT, TEXT[], UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_send_message(TEXT, TEXT[], UUID) TO authenticated;

-- Customer has seen the pharmacy's replies.
CREATE OR REPLACE FUNCTION app_mark_messages_read() RETURNS INT
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    WITH u AS (
        UPDATE app_messages SET read_at = NOW()
         WHERE user_id = auth.uid() AND sender = 'staff' AND read_at IS NULL
        RETURNING 1)
    SELECT count(*)::INT FROM u;
$$;
REVOKE ALL ON FUNCTION app_mark_messages_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_mark_messages_read() TO authenticated;

-- Staff inbox: one row per customer conversation (service role only).
CREATE OR REPLACE VIEW app_message_threads AS
SELECT c.id AS user_id,
       c.name, c.phone,
       last.body        AS last_body,
       cardinality(last.photo_paths) AS last_photos,
       last.sender      AS last_sender,
       last.created_at  AS last_at,
       (SELECT count(*) FROM app_messages m
         WHERE m.user_id = c.id AND m.sender = 'customer' AND m.read_at IS NULL)::INT AS unread,
       (SELECT count(*) FROM app_orders o WHERE o.user_id = c.id AND o.status <> 'cancelled')::INT AS orders
  FROM app_customers c
  JOIN LATERAL (SELECT * FROM app_messages m WHERE m.user_id = c.id ORDER BY m.created_at DESC LIMIT 1) last ON TRUE;
REVOKE ALL ON app_message_threads FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_message_threads TO service_role;

-- Account deletion (034) also removes chat photos.
CREATE OR REPLACE FUNCTION app_account_files_to_delete(p_user UUID)
RETURNS TABLE(path TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT DISTINCT p FROM (
        SELECT unnest(file_paths) AS p FROM app_health_records WHERE user_id = p_user
        UNION ALL
        SELECT unnest(photo_paths) FROM app_messages WHERE user_id = p_user
    ) r
    WHERE p NOT IN (
        SELECT unnest(prescription_paths) FROM app_orders WHERE user_id = p_user
    );
$$;
REVOKE ALL ON FUNCTION app_account_files_to_delete(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_account_files_to_delete(UUID) TO service_role;
