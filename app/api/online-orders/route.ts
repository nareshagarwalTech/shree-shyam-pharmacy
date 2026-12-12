import { NextResponse } from 'next/server';

import { pushOrderUpdate } from '@/lib/push';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { staffTierFromRequest } from '@/lib/staff-token';
import type { AppOrder, AppOrderStatus, AppPaymentStatus } from '@/lib/supabase';

/**
 * Staff access to customer-app orders (migration 028).
 *
 * GET   /api/online-orders?view=open|all   -> { orders, settings }
 * PATCH /api/online-orders  { id, ...changes }   -> { order }
 *   With a coupon on the order, setting quoted_amount also sets the discount
 *   line to the most the coupon allows, unless discount_amount is sent (the
 *   database caps it either way, migration 030).
 * PATCH /api/online-orders  { settings: {...} }  -> { settings }
 *
 * Requires the Bearer token issued by /api/login (staff or manager tier).
 */

const ORDER_STATUSES: AppOrderStatus[] = [
  'placed', 'quoted', 'confirmed', 'ready', 'out_for_delivery', 'completed', 'cancelled',
];
const PAYMENT_STATUSES: AppPaymentStatus[] = ['unpaid', 'claimed', 'paid', 'refunded'];
const OPEN_STATUSES: AppOrderStatus[] = ['placed', 'quoted', 'confirmed', 'ready', 'out_for_delivery'];

function unauthorized() {
  return NextResponse.json({ error: 'Please log in again' }, { status: 401 });
}

function bad(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

function money(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new Error('Invalid amount');
  return Math.round(n * 100) / 100;
}

function text(v: unknown, max = 1000): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const s = String(v).trim().slice(0, max);
  return s === '' ? null : s;
}

export async function GET(req: Request) {
  if (!staffTierFromRequest(req)) return unauthorized();
  const db = getSupabaseAdmin();
  const view = new URL(req.url).searchParams.get('view') === 'all' ? 'all' : 'open';

  let query = db.from('app_orders')
    .select('*, offer:app_offers(title, discount_type, discount_value, max_discount, min_order)').order('created_at', { ascending: false }).limit(200);
  if (view === 'open') query = query.in('status', OPEN_STATUSES);
  const [{ data: orders, error }, { data: settings }] = await Promise.all([
    query,
    db.from('app_settings').select('*').eq('id', 1).maybeSingle(),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (orders ?? []) as AppOrder[];
  const allPaths = rows.flatMap((o) => o.prescription_paths);
  const urlByPath = new Map<string, string>();
  if (allPaths.length > 0) {
    const { data: signed } = await db.storage.from('prescriptions').createSignedUrls(allPaths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urlByPath.set(s.path, s.signedUrl);
  }

  return NextResponse.json({
    orders: rows.map((o) => ({
      ...o,
      prescription_urls: o.prescription_paths.map((p) => urlByPath.get(p)).filter(Boolean),
    })),
    settings,
  });
}

export async function PATCH(req: Request) {
  if (!staffTierFromRequest(req)) return unauthorized();
  const db = getSupabaseAdmin();

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return bad('Bad request');
  }

  try {
    if (body.settings && typeof body.settings === 'object') {
      const s = body.settings as Record<string, unknown>;
      const upi = text(s.upi_id, 100);
      if (upi && !/^[\w.\-]{2,}@[a-zA-Z][\w.\-]{1,}$/.test(upi)) return bad('That does not look like a UPI ID');
      const update = {
        upi_id: upi,
        upi_payee_name: text(s.upi_payee_name, 100),
        delivery_fee: money(s.delivery_fee),
        store_hours: text(s.store_hours, 100),
        ordering_open: typeof s.ordering_open === 'boolean' ? s.ordering_open : undefined,
        updated_at: new Date().toISOString(),
      };
      const clean = Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined));
      const { data, error } = await db.from('app_settings').update(clean).eq('id', 1).select().single();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ settings: data });
    }

    if (typeof body.id !== 'string') return bad('Missing order id');
    const status = body.status as AppOrderStatus | undefined;
    const paymentStatus = body.payment_status as AppPaymentStatus | undefined;
    if (status !== undefined && !ORDER_STATUSES.includes(status)) return bad('Invalid status');
    if (paymentStatus !== undefined && !PAYMENT_STATUSES.includes(paymentStatus)) return bad('Invalid payment status');

    const update = {
      status,
      payment_status: paymentStatus,
      quoted_amount: money(body.quoted_amount),
      delivery_fee: money(body.delivery_fee),
      staff_note: text(body.staff_note),
      cancel_reason: text(body.cancel_reason, 300),
      discount_amount: money(body.discount_amount) ?? undefined,
    };
    if (update.quoted_amount != null && update.discount_amount === undefined) {
      const { data: max, error: maxError } = await db.rpc('app_order_max_discount', {
        p_order_id: body.id,
        p_amount: update.quoted_amount,
      });
      if (maxError) return NextResponse.json({ error: maxError.message }, { status: 500 });
      update.discount_amount = Number(max ?? 0);
    }
    const clean = Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined));
    if (Object.keys(clean).length === 0) return bad('Nothing to update');

    const { data: before } = await db.from('app_orders').select('status, payment_status, quoted_amount')
      .eq('id', body.id).maybeSingle();

    const { data, error } = await db.from('app_orders').update(clean).eq('id', body.id)
      .select('*, offer:app_offers(title, discount_type, discount_value, max_discount, min_order)').single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    // Tell the customer (if they keep order updates on). A changed price on an
    // already-quoted order counts as a new quote.
    if (before) {
      const repriced = data.status === 'quoted' && Number(before.quoted_amount ?? -1) !== Number(data.quoted_amount ?? -1);
      if (data.status !== before.status || repriced) await pushOrderUpdate(db, data, data.status);
      if (data.payment_status === 'paid' && before.payment_status !== 'paid') await pushOrderUpdate(db, data, 'paid');
    }
    return NextResponse.json({ order: data });
  } catch (e) {
    return bad(e instanceof Error ? e.message : 'Invalid input');
  }
}
