import { NextResponse } from 'next/server';

import { getSupabaseAdmin } from '@/lib/supabase-admin';

/**
 * POST /api/account/delete   Authorization: Bearer <customer access token>
 *
 * Deletes a customer-app account (migration 034), as the App Store and Google
 * Play require. Locker files are removed from storage, then the auth user is
 * deleted, which cascades through every app_* table. Orders are kept with no
 * customer attached, because the pharmacy must keep its sale and prescription
 * records. Refused while an order is still open, so nothing is left half done.
 */
export const dynamic = 'force-dynamic';

const BUCKET = 'prescriptions';
const OPEN_STATUSES = ['placed', 'quoted', 'confirmed', 'ready', 'out_for_delivery'];
const HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(req: Request) {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return NextResponse.json({ error: 'not_signed_in' }, { status: 401, headers: HEADERS });

  let admin;
  try {
    admin = getSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: 'server_not_configured' }, { status: 500, headers: HEADERS });
  }

  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  const uid = userData?.user?.id;
  if (userErr || !uid) return NextResponse.json({ error: 'not_signed_in' }, { status: 401, headers: HEADERS });

  const { count: openCount, error: openErr } = await admin
    .from('app_orders')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', uid)
    .in('status', OPEN_STATUSES);
  if (openErr) return NextResponse.json({ error: 'failed' }, { status: 500, headers: HEADERS });
  if ((openCount ?? 0) > 0) {
    return NextResponse.json({ error: 'open_orders' }, { status: 409, headers: HEADERS });
  }

  // Locker files first: once the user is gone we can no longer tell which
  // files were theirs and which belong to kept orders.
  const { data: files, error: filesErr } = await admin.rpc('app_account_files_to_delete', { p_user: uid });
  if (filesErr) return NextResponse.json({ error: 'failed' }, { status: 500, headers: HEADERS });
  const paths = ((files ?? []) as { path: string }[]).map((f) => f.path);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from(BUCKET).remove(paths.slice(i, i + 100));
    if (error) return NextResponse.json({ error: 'failed' }, { status: 500, headers: HEADERS });
  }

  const { error: delErr } = await admin.auth.admin.deleteUser(uid);
  if (delErr) return NextResponse.json({ error: 'failed' }, { status: 500, headers: HEADERS });

  return NextResponse.json({ ok: true }, { headers: HEADERS });
}
