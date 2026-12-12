import { BRAND } from '@/config/brand';
import { supabase } from '@/lib/supabase';

export type DeleteResult = 'ok' | 'open_orders' | 'failed';

/**
 * Deletes the signed-in customer's account through the website's
 * /api/account/delete (it needs the service role, so it can't run here).
 */
export async function deleteMyAccount(): Promise<DeleteResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return 'failed';
  try {
    const res = await fetch(`${BRAND.websiteUrl}/api/account/delete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) return 'ok';
    if (res.status === 409) return 'open_orders';
    return 'failed';
  } catch {
    return 'failed';
  }
}
