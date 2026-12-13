-- 034: customer account deletion (App Store 5.1.1(v) and Google Play require it).
--
-- Deleting the auth user cascades through app_customers to every app_* table
-- (locker, reminders, family, share links, push tokens...). Orders are the
-- exception: a pharmacy must keep its sale and prescription records, so an
-- order outlives the account with user_id set to NULL. The deletion itself is
-- done by /api/account/delete with the service role.

ALTER TABLE app_orders ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE app_orders DROP CONSTRAINT IF EXISTS app_orders_user_id_fkey;
ALTER TABLE app_orders ADD CONSTRAINT app_orders_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES app_customers(id) ON DELETE SET NULL;

-- Coupon redemptions stay with the order (so offer limits still count) but
-- lose the customer.
ALTER TABLE app_coupon_redemptions ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE app_coupon_redemptions DROP CONSTRAINT IF EXISTS app_coupon_redemptions_user_id_fkey;
ALTER TABLE app_coupon_redemptions ADD CONSTRAINT app_coupon_redemptions_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES app_customers(id) ON DELETE SET NULL;

-- Server only: the storage paths the account owns that are NOT part of an
-- order (those are kept with the order).
CREATE OR REPLACE FUNCTION app_account_files_to_delete(p_user UUID)
RETURNS TABLE(path TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT DISTINCT p FROM (
        SELECT unnest(file_paths) AS p FROM app_health_records WHERE user_id = p_user
    ) r
    WHERE p NOT IN (
        SELECT unnest(prescription_paths) FROM app_orders WHERE user_id = p_user
    );
$$;
REVOKE ALL ON FUNCTION app_account_files_to_delete(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_account_files_to_delete(UUID) TO service_role;
