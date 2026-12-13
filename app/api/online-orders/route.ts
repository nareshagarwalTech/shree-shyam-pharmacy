import { NextResponse } from 'next/server';

import { pushOrderUpdate } from '@/lib/push';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { staffTierFromRequest } from '@/lib/staff-token';
import type { AppOrder, AppOrderStatus, AppPaymentStatus } from '@/lib/supabase';

/**
 * Staff access to customer-app orders (migration 028).
 *
 * GET   /api/online-orders?view=open|all   -> { orders, settings, counts }
 *   Each order carries customer_orders (orders this customer has placed).
 *   counts = orders per status over the last 90 days, for the status tabs.
 * GET   /api/online-orders?medicines=<text>  -> { medicines } (directory search for estimates)
 * PATCH /api/online-orders  { id, ...changes }   -> { order }
 *   With a coupon on the order, setting quoted_amount also sets the discount
 *   line to the most the coupon allows, unless discount_amount is sent (the
 *   database caps it either way, migration 030).
 * PATCH /api/online-orders  { id, estimate_items: [...] } sets an itemised
 *   estimate (migration 036); quoted_amount becomes the sum of the available lines.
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

interface EstimateLine {
  name: string;
  qty: number;
  unit_price: number;
  available: boolean;
  medicine_id: string | null;
  pack_size: string | null;
  substitute_for: string | null;
  note: string | null;
}

/** Validates estimate lines from the dashboard. Throws on bad input. */
function estimateLines(v: unknown): EstimateLine[] {
  if (!Array.isArray(v)) throw new Error('Estimate lines must be a list');
  if (v.length > 60) throw new Error('Too many lines');
  return v.map((raw) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const name = text(r.name, 120);
    if (!name) throw new Error('Every line needs a medicine name');
    const qty = Number(r.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) throw new Error(`Quantity for ${name} must be 1 to 999`);
    const price = money(r.unit_price);
    if (price == null) throw new Error(`Enter a price for ${name}`);
    const id = text(r.medicine_id, 40) ?? null;
    return {
      name,
      qty,
      unit_price: price,
      available: r.available !== false,
      medicine_id: id && /^[0-9a-f-]{36}$/i.test(id) ? id : null,
      pack_size: text(r.pack_size, 80) ?? null,
      substitute_for: text(r.substitute_for, 120) ?? null,
      note: text(r.note, 200) ?? null,
    };
  });
}

export async function GET(req: Request) {
  if (!staffTierFromRequest(req)) return unauthorized();
  const db = getSupabaseAdmin();
  const params = new URL(req.url).searchParams;

  const q = params.get('medicines');
  if (q != null) {
    const term = q.trim().replace(/[%_,()]/g, ' ').slice(0, 60);
    if (term.length < 2) return NextResponse.json({ medicines: [] });
    const { data, error } = await db.from('app_medicines')
      .select('id, brand_name, composition, pack_size, mrp, selling_price, in_stock, rx_required')
      .eq('is_active', true)
      .or(`brand_name.ilike.%${term}%,composition.ilike.%${term}%`)
      .order('in_stock', { ascending: false }).order('brand_name').limit(12);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ medicines: data ?? [] });
  }

  const view = params.get('view') === 'all' ? 'all' : 'open';

  let query = db.from('app_orders')
    .select('*, offer:app_offers(title, discount_type, discount_value, max_discount, min_order)').order('created_at', { ascending: false }).limit(200);
  if (view === 'open') query = query.in('status', OPEN_STATUSES);
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const [{ data: orders, error }, { data: settings }, { data: recent }] = await Promise.all([
    query,
    db.from('app_settings').select('*').eq('id', 1).maybeSingle(),
    db.from('app_orders').select('status, payment_status').gte('created_at', since).limit(5000),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const counts: Record<string, number> = { claimed: 0 };
  for (const r of recent ?? []) {
    counts[r.status] = (counts[r.status] ?? 0) + 1;
    if (r.payment_status === 'claimed' && r.status !== 'cancelled') counts.claimed += 1;
  }

  const rows = (orders ?? []) as AppOrder[];
  const allPaths = rows.flatMap((o) => o.prescription_paths);
  const urlByPath = new Map<string, string>();
  if (allPaths.length > 0) {
    const { data: signed } = await db.storage.from('prescriptions').createSignedUrls(allPaths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urlByPath.set(s.path, s.signedUrl);
  }

  // Returning customers: orders placed so far (view from migration 036; absent before it).
  const userIds = [...new Set(rows.map((o) => o.user_id).filter(Boolean))];
  const orderCount = new Map<string, number>();
  if (userIds.length > 0) {
    const { data: oc } = await db.from('app_customer_order_counts').select('user_id, orders').in('user_id', userIds);
    for (const r of oc ?? []) orderCount.set(r.user_id as string, Number(r.orders));
  }

  return NextResponse.json({
    orders: rows.map((o) => ({
      ...o,
      prescription_urls: o.prescription_paths.map((p) => urlByPath.get(p)).filter(Boolean),
      customer_orders: o.user_id ? orderCount.get(o.user_id) ?? null : null,
    })),
    settings,
    counts,
  });
}

/** Delivery-area fields of a settings update (migration 043); only those sent. Throws on bad input. */
function deliveryArea(s: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  if (s.delivery_radius_km !== undefined) {
    const r = Number(s.delivery_radius_km);
    if (!Number.isFinite(r) || r < 1 || r > 100) throw new AreaError('Delivery radius must be 1 to 100 km');
    out.delivery_radius_km = Math.round(r * 10) / 10;
  }
  if (s.store_lat !== undefined || s.store_lng !== undefined) {
    const lat = Number(s.store_lat);
    const lng = Number(s.store_lng);
    // Roughly Telangana, so a typo can't move the shop across the country.
    if (!(lat > 15.5 && lat < 19.95 && lng > 77 && lng < 81.5)) throw new AreaError('Shop location must be in Telangana');
    out.store_lat = lat;
    out.store_lng = lng;
  }
  if (s.delivery_extra_pincodes !== undefined) {
    const list = Array.isArray(s.delivery_extra_pincodes)
      ? s.delivery_extra_pincodes.map((p) => String(p).trim()).filter(Boolean)
      : String(s.delivery_extra_pincodes).split(/[\s,]+/).filter(Boolean);
    if (list.length > 200 || list.some((p) => !/^[1-9][0-9]{5}$/.test(p))) throw new AreaError('Extra pincodes must be 6-digit pincodes');
    out.delivery_extra_pincodes = [...new Set(list)];
  }
  return out;
}

class AreaError extends Error {}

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
        ...deliveryArea(s),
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

    const lines = body.estimate_items !== undefined ? estimateLines(body.estimate_items) : undefined;
    const linesTotal = lines
      ? Math.round(lines.filter((l) => l.available).reduce((sum, l) => sum + l.qty * l.unit_price, 0) * 100) / 100
      : undefined;
    if (lines && linesTotal === 0) return bad('No available lines to price');

    const update = {
      status,
      payment_status: paymentStatus,
      estimate_items: lines,
      quoted_amount: linesTotal ?? money(body.quoted_amount),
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
