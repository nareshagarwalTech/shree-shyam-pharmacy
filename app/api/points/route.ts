import { NextResponse } from 'next/server';

import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { staffTierFromRequest } from '@/lib/staff-token';

/**
 * Manager points tracker for the customer app (migration 041).
 *
 * GET  /api/points[?q=<name or phone>&all=1]
 *        -> { summary, customers, redemptions, adjustments }
 *        customers: those with any points activity (all=1: every app customer), biggest balance first
 * GET  /api/points?user=<id>
 *        -> { customer, history, redemptions, orders }
 * POST /api/points { action: 'adjust', user_id, points, reason, by, note?, order_id? }
 *        points > 0 adds a lot that expires like earned points; < 0 takes from the soonest-expiring lots
 * POST /api/points { action: 'refund', code_id, reason, by }
 *        cancels an unused reward code and gives its points back
 * POST /api/points { action: 'review', receipt_id, approve, by, reason?, sale_id?, amount? }
 *        approves (linked to a shop bill, or with a confirmed amount) or rejects (reason needed) a receipt (migration 042)
 * POST /api/points { action: 'settings', receipts_enabled?, receipt_max_age_days? }
 *
 * GET also returns receipts (the review queue, with photo links) and receipt settings.
 *
 * Manager-tier Bearer token only. The app has one shared login, so `by` is the
 * name the manager types; it is stored on the ledger row with the reason.
 */

const UUID = /^[0-9a-f-]{36}$/i;

const ERRORS: Record<string, string> = {
  'adjust:zero': 'Enter a number of points other than 0.',
  'adjust:too_big': 'That is more than the most allowed in one change.',
  'adjust:reason_needed': 'Write a reason (at least 3 letters).',
  'adjust:name_needed': 'Enter your name.',
  'adjust:not_found': 'Customer not found.',
  'adjust:order_not_theirs': 'That order belongs to another customer.',
  'adjust:not_enough': 'The customer does not have that many points to take away.',
  'refund:not_found': 'Reward code not found.',
  'refund:already_refunded': 'This code was already refunded.',
  'refund:used': 'This code was used on an order, so it cannot be refunded. Add points by hand instead.',
  'receipt:not_found': 'Receipt not found.',
  'receipt:already_reviewed': 'This receipt was already reviewed.',
  'receipt:sale_not_found': 'That shop bill was not found.',
  'receipt:already_counted': 'That shop bill already gave points to a customer.',
  'receipt:amount': 'Enter an amount above 0.',
};

const BUCKET = 'prescriptions';

function deny() {
  return NextResponse.json({ error: 'Manager login needed' }, { status: 401 });
}
function bad(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}
function dbError(message: string) {
  const key = Object.keys(ERRORS).find((k) => message.includes(k));
  return key ? bad(ERRORS[key]) : NextResponse.json({ error: message }, { status: 500 });
}
function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export async function GET(req: Request) {
  if (staffTierFromRequest(req) !== 'manager') return deny();
  const db = getSupabaseAdmin();
  const params = new URL(req.url).searchParams;
  const user = params.get('user');

  if (user) {
    if (!UUID.test(user)) return bad('Unknown customer');
    const [customer, history, redemptions, orders] = await Promise.all([
      db.from('app_points_customers').select('*').eq('user_id', user).maybeSingle(),
      db.from('app_points_history').select('*').eq('user_id', user).order('created_at', { ascending: false }).limit(300),
      db.from('app_points_redemptions').select('*').eq('user_id', user).order('created_at', { ascending: false }).limit(100),
      db.from('app_orders').select('id, order_no, status, created_at').eq('user_id', user)
        .order('created_at', { ascending: false }).limit(20),
    ]);
    if (customer.error) return dbError(customer.error.message);
    if (!customer.data) return bad('Customer not found');
    return NextResponse.json({
      customer: customer.data,
      history: history.data ?? [],
      redemptions: redemptions.data ?? [],
      orders: orders.data ?? [],
    });
  }

  // Letters, digits and spaces only, so the value can't break the filter syntax.
  const q = (params.get('q') ?? '').replace(/[^\p{L}\p{N} ]/gu, '').trim().slice(0, 40);
  let customers = db.from('app_points_customers').select('*')
    .order('balance', { ascending: false }).order('last_activity', { ascending: false, nullsFirst: false }).limit(300);
  if (q) {
    const digits = q.replace(/\D/g, '');
    customers = digits.length >= 3 ? customers.ilike('phone', `%${digits}%`) : customers.ilike('name', `%${q}%`);
  } else if (params.get('all') !== '1') {
    customers = customers.not('last_activity', 'is', null);
  }

  const [summary, list, redemptions, adjustments, receipts, settings] = await Promise.all([
    db.from('app_points_summary').select('*').maybeSingle(),
    customers,
    db.from('app_points_redemptions').select('*').order('created_at', { ascending: false }).limit(200),
    db.from('app_points_history').select('*').eq('kind', 'adjust').order('created_at', { ascending: false }).limit(100),
    // Null until migration 042 is applied.
    db.from('app_receipt_queue').select('*').order('created_at', { ascending: false }).limit(200),
    db.from('app_settings').select('receipts_enabled, receipt_max_age_days, points_per_rupee').eq('id', 1).maybeSingle(),
  ]);
  if (list.error) return dbError(list.error.message);

  const rows = receipts.data ?? [];
  const paths = rows.flatMap((r) => (r.photo_paths as string[] | null) ?? []);
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data } = await db.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
    (data ?? []).forEach((d) => d.path && d.signedUrl && urls.set(d.path, d.signedUrl));
  }
  // Pending first, oldest pending at the top.
  const pending = rows.filter((r) => r.status === 'pending').reverse();
  const done = rows.filter((r) => r.status !== 'pending');
  return NextResponse.json({
    summary: summary.data ?? null,
    customers: list.data ?? [],
    redemptions: redemptions.data ?? [],
    adjustments: adjustments.data ?? [],
    receipts: [...pending, ...done].map((r) => ({
      ...r,
      photo_urls: ((r.photo_paths as string[] | null) ?? []).map((p) => urls.get(p)).filter(Boolean),
    })),
    receipt_settings: receipts.error ? null : settings.data ?? null,
  });
}

export async function POST(req: Request) {
  if (staffTierFromRequest(req) !== 'manager') return deny();
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return bad('Invalid request');
  }
  const db = getSupabaseAdmin();

  if (body.action === 'settings') {
    const patch: Record<string, unknown> = {};
    if ('receipts_enabled' in body) patch.receipts_enabled = body.receipts_enabled === true;
    if ('receipt_max_age_days' in body) {
      const d = Number(body.receipt_max_age_days);
      if (!Number.isInteger(d) || d < 1 || d > 365) return bad('Receipt age must be 1 to 365 days');
      patch.receipt_max_age_days = d;
    }
    if (Object.keys(patch).length === 0) return bad('Nothing to change');
    const { data, error } = await db.from('app_settings').update(patch).eq('id', 1)
      .select('receipts_enabled, receipt_max_age_days, points_per_rupee').single();
    if (error) return dbError(error.message);
    return NextResponse.json({ receipt_settings: data });
  }

  const by = text(body.by, 60);
  if (!by) return bad(ERRORS['adjust:name_needed']);

  if (body.action === 'review') {
    const id = text(body.receipt_id, 40);
    const saleId = text(body.sale_id, 40) || null;
    const approve = body.approve === true;
    const amount = body.amount === null || body.amount === undefined || body.amount === '' ? null : Number(body.amount);
    if (!UUID.test(id)) return bad('Unknown receipt');
    if (saleId && !UUID.test(saleId)) return bad('Unknown shop bill');
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) return bad(ERRORS['receipt:amount']);
    if (!approve && text(body.reason, 200).length < 3) return bad(ERRORS['adjust:reason_needed']);
    const { data, error } = await db.rpc('app_admin_review_receipt', {
      p_id: id,
      p_approve: approve,
      p_by: by,
      p_reason: text(body.reason, 200) || null,
      p_sale_id: approve ? saleId : null,
      p_amount: approve && !saleId ? amount : null,
    });
    if (error) return dbError(error.message);
    return NextResponse.json({ receipt: data });
  }

  const reason = text(body.reason, 300);
  if (reason.length < 3) return bad(ERRORS['adjust:reason_needed']);

  if (body.action === 'adjust') {
    const userId = text(body.user_id, 40);
    const points = Number(body.points);
    const orderId = text(body.order_id, 40) || null;
    if (!UUID.test(userId)) return bad('Unknown customer');
    if (!Number.isInteger(points) || points === 0) return bad(ERRORS['adjust:zero']);
    if (orderId && !UUID.test(orderId)) return bad('Unknown order');
    const { data, error } = await db.rpc('app_admin_adjust_points', {
      p_user_id: userId,
      p_points: points,
      p_reason: reason,
      p_by: by,
      p_note: text(body.note, 120) || null,
      p_order_id: orderId,
    });
    if (error) return dbError(error.message);
    return NextResponse.json({ entry: data });
  }

  if (body.action === 'refund') {
    const codeId = text(body.code_id, 40);
    if (!UUID.test(codeId)) return bad('Unknown reward code');
    const { data, error } = await db.rpc('app_admin_refund_reward', { p_code_id: codeId, p_reason: reason, p_by: by });
    if (error) return dbError(error.message);
    return NextResponse.json({ entry: data });
  }

  return bad('Unknown action');
}
