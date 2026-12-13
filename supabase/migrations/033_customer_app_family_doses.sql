-- =============================================================================
-- Migration 033: Customer app family members, more record types, dose log
-- =============================================================================
--   * Family members: up to 6 people per account (parents, children…). Locker
--     records and reminders can belong to one of them (NULL = the customer).
--   * More locker record types: scan, discharge summary, bill, vaccination,
--     insurance.
--   * Dose log: "Taken" / "Skipped" for each scheduled dose, from the
--     notification buttons or the Refills screen. Taking a dose counts the
--     tablets down (units_left), so refill alerts stay accurate.
--   * Reminders already have end_date (course end); the app now sets it.
--
-- Access: RLS ON, each customer sees only their own rows.
-- Apply to DEV (ypfhudxxyrdskgbikkys) first, never live until launch.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Family members
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_family_members (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL DEFAULT auth.uid() REFERENCES app_customers(id) ON DELETE CASCADE,
    name        TEXT         NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
    relation    TEXT         CHECK (relation IS NULL OR relation IN
                                    ('spouse','father','mother','son','daughter','brother','sister',
                                     'grandparent','grandchild','other')),
    birth_year  SMALLINT     CHECK (birth_year IS NULL OR birth_year BETWEEN 1900 AND 2100),
    created_at  TIMESTAMPTZ  DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_family_user ON app_family_members(user_id);

CREATE OR REPLACE FUNCTION app_family_limit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF (SELECT count(*) FROM app_family_members WHERE user_id = NEW.user_id) >= 6 THEN
        RAISE EXCEPTION 'You can add up to 6 family members';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_app_family_limit ON app_family_members;
CREATE TRIGGER trg_app_family_limit BEFORE INSERT ON app_family_members
    FOR EACH ROW EXECUTE FUNCTION app_family_limit();

ALTER TABLE app_family_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_family_own ON app_family_members;
CREATE POLICY app_family_own ON app_family_members FOR ALL TO authenticated
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- A member must belong to the same customer as the row pointing at it.
CREATE OR REPLACE FUNCTION app_member_is_own(p_member UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
    SELECT p_member IS NULL OR EXISTS (
        SELECT 1 FROM app_family_members WHERE id = p_member AND user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Locker: whose record, and more kinds
-- ---------------------------------------------------------------------------
ALTER TABLE app_health_records ADD COLUMN IF NOT EXISTS member_id UUID
    REFERENCES app_family_members(id) ON DELETE SET NULL;
ALTER TABLE app_health_records DROP CONSTRAINT IF EXISTS app_health_records_kind_check;
ALTER TABLE app_health_records ADD CONSTRAINT app_health_records_kind_check CHECK (kind IN
    ('prescription','lab_report','scan','discharge','bill','vaccination','insurance','other'));

DROP POLICY IF EXISTS app_health_records_insert ON app_health_records;
DROP POLICY IF EXISTS app_health_records_update ON app_health_records;
CREATE POLICY app_health_records_insert ON app_health_records FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid() AND app_paths_in_own_records(file_paths) AND app_member_is_own(member_id));
CREATE POLICY app_health_records_update ON app_health_records FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid() AND app_paths_in_own_records(file_paths) AND app_member_is_own(member_id));

-- ---------------------------------------------------------------------------
-- Reminders: whose medicine
-- ---------------------------------------------------------------------------
ALTER TABLE app_reminders ADD COLUMN IF NOT EXISTS member_id UUID
    REFERENCES app_family_members(id) ON DELETE SET NULL;
ALTER TABLE app_reminders DROP CONSTRAINT IF EXISTS app_reminders_dates;
ALTER TABLE app_reminders ADD CONSTRAINT app_reminders_dates CHECK (end_date IS NULL OR end_date >= start_date);

DROP POLICY IF EXISTS app_reminders_own ON app_reminders;
CREATE POLICY app_reminders_own ON app_reminders FOR ALL TO authenticated
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND app_member_is_own(member_id));

-- ---------------------------------------------------------------------------
-- Dose log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_dose_logs (
    id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID         NOT NULL REFERENCES app_customers(id) ON DELETE CASCADE,
    reminder_id    UUID         NOT NULL REFERENCES app_reminders(id) ON DELETE CASCADE,
    scheduled_for  TIMESTAMPTZ  NOT NULL,          -- the dose's date and time
    status         TEXT         NOT NULL CHECK (status IN ('taken','skipped')),
    logged_at      TIMESTAMPTZ  DEFAULT NOW(),
    UNIQUE (reminder_id, scheduled_for)
);
CREATE INDEX IF NOT EXISTS idx_app_dose_logs_user ON app_dose_logs(user_id, scheduled_for DESC);

ALTER TABLE app_dose_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_dose_logs_read ON app_dose_logs;
CREATE POLICY app_dose_logs_read ON app_dose_logs FOR SELECT TO authenticated USING (user_id = auth.uid());
-- Writes go through app_log_dose() so the tablet count stays in step.

-- Logs (or changes) one dose. Taking counts units_left down by units_per_dose;
-- changing a "taken" to "skipped" puts them back. Returns the reminder.
CREATE OR REPLACE FUNCTION app_log_dose(p_reminder_id UUID, p_scheduled_for TIMESTAMPTZ, p_status TEXT)
RETURNS app_reminders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid  UUID := auth.uid();
    v_rem  app_reminders;
    v_prev TEXT;
    v_delta NUMERIC := 0;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
    IF p_status NOT IN ('taken','skipped') THEN RAISE EXCEPTION 'Invalid status'; END IF;
    IF p_scheduled_for > NOW() + interval '12 hours' OR p_scheduled_for < NOW() - interval '7 days' THEN
        RAISE EXCEPTION 'You can log doses from the last 7 days only';
    END IF;

    SELECT * INTO v_rem FROM app_reminders WHERE id = p_reminder_id AND user_id = v_uid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Reminder not found'; END IF;

    SELECT status INTO v_prev FROM app_dose_logs WHERE reminder_id = p_reminder_id AND scheduled_for = p_scheduled_for;

    INSERT INTO app_dose_logs (user_id, reminder_id, scheduled_for, status)
    VALUES (v_uid, p_reminder_id, p_scheduled_for, p_status)
    ON CONFLICT (reminder_id, scheduled_for) DO UPDATE SET status = EXCLUDED.status, logged_at = NOW();

    IF p_status = 'taken' AND v_prev IS DISTINCT FROM 'taken' THEN v_delta := -v_rem.units_per_dose;
    ELSIF p_status = 'skipped' AND v_prev = 'taken' THEN v_delta := v_rem.units_per_dose;
    END IF;

    IF v_delta <> 0 AND v_rem.units_left IS NOT NULL THEN
        UPDATE app_reminders SET units_left = greatest(0, units_left + v_delta)
         WHERE id = p_reminder_id RETURNING * INTO v_rem;
    END IF;
    RETURN v_rem;
END $$;
REVOKE ALL ON FUNCTION app_log_dose(UUID, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_log_dose(UUID, TIMESTAMPTZ, TEXT) TO authenticated;
