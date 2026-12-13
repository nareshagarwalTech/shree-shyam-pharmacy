-- =============================================================================
-- 039: Lock the staff database away from the public anon key
-- =============================================================================
--
-- WHY
--   Until now RLS was off on every staff table (migrations 002/008/009/016),
--   and the anon key is shipped in every visitor's browser. Anyone who opened
--   the site could copy that key and read, change or delete customers, bills,
--   payments, cheques and the Daily Book directly through the Supabase API.
--
--   The staff and manager pages now reach the database only through the
--   logged-in gateway /api/db (app/api/db/[...path]/route.ts), which checks the
--   token from /api/login and uses the server-only service-role key. So the
--   anon and authenticated roles no longer need ANY access to staff objects.
--
-- WHAT THIS DOES (staff objects = everything in `public` NOT named app_*)
--   1. Enables RLS (with no policies) on every staff table, and revokes all
--      table privileges from anon and authenticated.
--   2. Revokes all privileges on staff views from anon and authenticated
--      (views run as their owner, so RLS on the tables alone would not stop
--      a view from leaking rows).
--   3. Revokes EXECUTE on staff functions from PUBLIC, anon and authenticated.
--      Trigger functions keep working: Postgres checks EXECUTE only when a
--      trigger is created, not each time it fires.
--   4. Adds `login_attempts` for the /api/login wrong-password limit.
--
--   Customer-app objects (app_*, migration 028 onward) are not touched: they
--   keep their own RLS policies and grants for signed-in customers.
--   The service_role key bypasses RLS and keeps full access.
--
-- BEFORE APPLYING  (order matters, or the dashboard will show empty pages)
--   a. SUPABASE_SERVICE_ROLE_KEY is set in Vercel (Production) and the
--      deployment with the /api/db gateway is live.
--   b. Log in to /dashboard and /manager once and check pages load.
--   c. Apply on DEV (ypfhudxxyrdskgbikkys) first, then live (lkptnswaxvswzsnkspdb).
--
-- UNDO (emergency only; re-exposes the data):
--   see the commented block at the bottom of this file.
-- =============================================================================

-- 4. Wrong-password log for /api/login --------------------------------------
CREATE TABLE IF NOT EXISTS login_attempts (
    id          BIGSERIAL PRIMARY KEY,
    ip_hash     TEXT        NOT NULL,
    tier        TEXT        NOT NULL DEFAULT 'staff',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_time ON login_attempts (ip_hash, created_at DESC);

-- 1-3. Lock every staff object ---------------------------------------------
DO $$
DECLARE
    r RECORD;
BEGIN
    -- Tables (incl. partitioned) — RLS on, no policies, no grants.
    FOR r IN
        SELECT c.relname
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relkind IN ('r', 'p')
           AND c.relname NOT LIKE 'app\_%'
           AND NOT EXISTS (SELECT 1 FROM pg_depend d
                            WHERE d.objid = c.oid AND d.deptype = 'e')
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.relname);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', r.relname);
        RAISE NOTICE 'locked table %', r.relname;
    END LOOP;

    -- Views and materialized views.
    FOR r IN
        SELECT c.relname
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relkind IN ('v', 'm')
           AND c.relname NOT LIKE 'app\_%'
           AND NOT EXISTS (SELECT 1 FROM pg_depend d
                            WHERE d.objid = c.oid AND d.deptype = 'e')
    LOOP
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', r.relname);
        RAISE NOTICE 'locked view %', r.relname;
    END LOOP;

    -- Sequences (serial ids of staff tables).
    FOR r IN
        SELECT c.relname
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relkind = 'S'
           AND c.relname NOT LIKE 'app\_%'
    LOOP
        EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon, authenticated', r.relname);
    END LOOP;

    -- Functions that are not part of an extension and not customer-app RPCs.
    FOR r IN
        SELECT p.oid::regprocedure AS sig
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.prokind = 'f'
           AND p.proname NOT LIKE 'app\_%'
           AND NOT EXISTS (SELECT 1 FROM pg_depend d
                            WHERE d.objid = p.oid AND d.deptype = 'e')
    LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
        RAISE NOTICE 'locked function %', r.sig;
    END LOOP;
END $$;

-- New tables created later in `public` are exposed to anon by Supabase's
-- default grants. Any new STAFF table must get, in its own migration:
--   ALTER TABLE <name> ENABLE ROW LEVEL SECURITY;
--   REVOKE ALL ON <name> FROM anon, authenticated;
-- (or simply re-run the DO block above).

-- Quick check after applying — every staff table should show rls = true:
--   SELECT relname, relrowsecurity AS rls FROM pg_class c
--     JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public' AND relkind = 'r' ORDER BY 1;

-- -----------------------------------------------------------------------------
-- UNDO (emergency only — puts the data back in public reach):
-- DO $$ DECLARE r RECORD; BEGIN
--   FOR r IN SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--            WHERE nspname='public' AND relkind IN ('r','p') AND relname NOT LIKE 'app\_%' LOOP
--     EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', r.relname);
--     EXECUTE format('GRANT ALL ON TABLE public.%I TO anon, authenticated', r.relname);
--   END LOOP;
--   FOR r IN SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--            WHERE nspname='public' AND relkind IN ('v','m') AND relname NOT LIKE 'app\_%' LOOP
--     EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon, authenticated', r.relname);
--   END LOOP;
-- END $$;
-- -----------------------------------------------------------------------------
