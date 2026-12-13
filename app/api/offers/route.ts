import { NextResponse } from 'next/server';

import { COUPON_CODE_RE } from '@/lib/offers';
import { pushOffer } from '@/lib/push';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { staffTierFromRequest } from '@/lib/staff-token';
import type { AppOffer } from '@/lib/supabase';

/**
 * Manager-only offers and coupon codes for the customer app (migration 030).
 *
 * GET   /api/offers               -> { offers (with uses), groups, settings }
 * POST  /api/offers  {...offer}   -> { offer }
 * PATCH /api/offers  { id, ...changes }  -> { offer }
 * PATCH /api/offers  { settings: { max_discount_percent?, points_enabled?, points_per_rupee?, points_expiry_days?, points_counter_bills? } } -> { settings }
 *
 * An offer with points_cost is a loyalty reward (migration 035): it has no
 * shared code; customers swap points for a personal code in the app.
 *
 * With push_enabled, the offer is pushed to opted-in customers when it goes
 * live: straight away if it is live on save, otherwise by the cron route
 * /api/cron/offer-pushes. An offer is pushed once.
 *
 * Requires the manager-tier Bearer token from /api/login. Staff tier is
 * refused: only the manager login creates or sends offers.
 */

const SETTINGS_COLUMNS = 'max_discount_percent, points_enabled, points_per_rupee, points_expiry_days, points_counter_bills, ' +
  'referral_enabled, referral_points, referral_min_order, referral_daily_cap, referral_max_per_customer';

function deny() {
  return NextResponse.json({ error: 'Manager login needed' }, { status: 401 });
}
function bad(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

class InputError extends Error {}

function num(v: unknown, { min = 0, max = 1_000_000, int = false } = {}): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) {
    throw new InputError('Invalid number');
  }
  return Math.round(n * 100) / 100;
}

function str(v: unknown, max: number): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().slice(0, max);
  return s === '' ? null : s;
}

function date(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new InputError('Invalid date');
  return d.toISOString();
}

/** Validates and normalises the editable fields; only keys present in `body` are returned. */
function offerFields(body: Record<string, unknown>, creating: boolean): Partial<AppOffer> {
  const out: Partial<AppOffer> = {};
  const has = (k: string) => creating || k in body;

  if (has('title')) {
    const title = str(body.title, 80);
    if (!title) throw new InputError('Title is required');
    out.title = title;
  }
  if (has('message')) out.message = str(body.message, 500);
  if (has('image_url')) {
    const url = str(body.image_url, 500);
    if (url && !/^https:\/\//.test(url)) throw new InputError('Image link must start with https://');
    out.image_url = url;
  }
  if (has('code')) {
    const code = str(body.code, 20)?.toUpperCase() ?? null;
    if (code && !COUPON_CODE_RE.test(code)) throw new InputError('Code must be 3–20 letters or digits, no spaces');
    out.code = code;
  }
  if (has('discount_type')) {
    const t = body.discount_type ?? 'percent';
    if (t !== 'percent' && t !== 'flat') throw new InputError('Invalid discount type');
    out.discount_type = t;
  }
  if (has('discount_value')) out.discount_value = num(body.discount_value) ?? 0;
  if (out.discount_type === 'percent' && (out.discount_value ?? 0) > 100) throw new InputError('Percent must be 100 or less');
  if (has('max_discount')) {
    const m = num(body.max_discount);
    out.max_discount = m && m > 0 ? m : null;
  }
  if (has('min_order')) out.min_order = num(body.min_order) ?? 0;
  if (has('valid_from')) out.valid_from = date(body.valid_from) ?? new Date().toISOString();
  if (has('valid_to')) out.valid_to = date(body.valid_to);
  if (out.valid_from && out.valid_to && out.valid_to <= out.valid_from) throw new InputError('End date must be after start');
  if (has('per_customer_limit')) out.per_customer_limit = num(body.per_customer_limit, { min: 1, max: 100, int: true }) ?? 1;
  if (has('total_limit')) out.total_limit = num(body.total_limit, { min: 1, max: 1_000_000, int: true });
  if (has('first_order_only')) out.first_order_only = body.first_order_only === true;
  if (has('audience_group_id')) {
    const g = str(body.audience_group_id, 40);
    if (g && !/^[0-9a-f-]{36}$/i.test(g)) throw new InputError('Invalid group');
    out.audience_group_id = g;
  }
  if (has('is_active')) out.is_active = body.is_active !== false;
  if (has('push_enabled')) out.push_enabled = body.push_enabled === true;
  if (has('points_cost')) out.points_cost = num(body.points_cost, { min: 1, max: 1_000_000, int: true });
  if (out.points_cost && out.code) throw new InputError('A points reward has no shared code: clear the code');
  return out;
}

/** Pushes a live, not-yet-pushed offer now. Returns the number sent, or null if not due. */
async function pushIfDue(db: ReturnType<typeof getSupabaseAdmin>, o: AppOffer): Promise<number | null> {
  const now = Date.now();
  const live = o.is_active && new Date(o.valid_from).getTime() <= now && (!o.valid_to || new Date(o.valid_to).getTime() > now);
  if (!o.push_enabled || o.pushed_at || !live) return null;
  // Claim it first so a cron run at the same moment can't send it twice.
  const { data: claimed } = await db.from('app_offers').update({ pushed_at: new Date().toISOString() })
    .eq('id', o.id).is('pushed_at', null).select('id');
  if (!claimed?.length) return null;
  try {
    return await pushOffer(db, o);
  } catch (e) {
    console.error('Offer push failed', e);
    return 0;
  }
}

function dbError(message: string) {
  if (/app_offers_code_key|duplicate key/.test(message)) return bad('That code is already used by another offer');
  if (/app_offers_dates/.test(message)) return bad('End date must be after start');
  if (/app_offers_reward_no_code/.test(message)) return bad('A points reward has no shared code: clear the code');
  return NextResponse.json({ error: message }, { status: 500 });
}

export async function GET(req: Request) {
  if (staffTierFromRequest(req) !== 'manager') return deny();
  const db = getSupabaseAdmin();
  const [offers, stats, rewards, groups, settings, points] = await Promise.all([
    db.from('app_offers').select('*').order('created_at', { ascending: false }).limit(200),
    db.from('app_offer_stats').select('*'),
    db.from('app_reward_stats').select('*'),
    db.from('groups').select('id, name').eq('is_active', true).order('sort_order').order('name'),
    db.from('app_settings').select(SETTINGS_COLUMNS).eq('id', 1).maybeSingle(),
    db.from('app_points_summary').select('*').maybeSingle(),
  ]);
  // Null until migration 040 is applied.
  const referrals = await db.from('app_referral_summary').select('*').maybeSingle();
  if (offers.error) return dbError(offers.error.message);

  const byOffer = new Map((stats.data ?? []).map((s) => [s.offer_id as string, s]));
  const byReward = new Map((rewards.data ?? []).map((s) => [s.offer_id as string, s]));
  return NextResponse.json({
    offers: (offers.data ?? []).map((o) => {
      const s = byOffer.get(o.id);
      const r = byReward.get(o.id);
      return {
        ...o,
        uses: Number(s?.uses ?? 0),
        customers: Number(s?.customers ?? 0),
        discount_given: Number(s?.discount_given ?? 0),
        swapped: Number(r?.swapped ?? 0),
        points_spent: Number(r?.points_spent ?? 0),
      };
    }),
    groups: groups.data ?? [],
    settings: settings.data ?? { max_discount_percent: 20, points_enabled: true, points_per_rupee: 1, points_expiry_days: 365, points_counter_bills: true },
    // Null until migration 035 is applied.
    points: points.error ? null : points.data,
    referrals: referrals.error ? null : referrals.data,
  });
}

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? b : null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  if (staffTierFromRequest(req) !== 'manager') return deny();
  const body = await readBody(req);
  if (!body) return bad('Bad request');
  try {
    const fields = offerFields(body, true);
    const db = getSupabaseAdmin();
    const { data, error } = await db.from('app_offers').insert(fields).select().single();
    if (error) return dbError(error.message);
    const pushed = await pushIfDue(db, data as AppOffer);
    return NextResponse.json({ offer: data, pushed });
  } catch (e) {
    if (e instanceof InputError) return bad(e.message);
    throw e;
  }
}

export async function PATCH(req: Request) {
  if (staffTierFromRequest(req) !== 'manager') return deny();
  const body = await readBody(req);
  if (!body) return bad('Bad request');
  const db = getSupabaseAdmin();
  try {
    if (body.settings && typeof body.settings === 'object') {
      const s = body.settings as Record<string, unknown>;
      const changes: Record<string, number | boolean> = {};
      if ('max_discount_percent' in s) {
        const pct = num(s.max_discount_percent, { max: 100 });
        if (pct == null) return bad('Enter a cap between 0 and 100');
        changes.max_discount_percent = pct;
      }
      if ('points_enabled' in s) changes.points_enabled = s.points_enabled === true;
      if ('points_counter_bills' in s) changes.points_counter_bills = s.points_counter_bills === true;
      if ('referral_enabled' in s) changes.referral_enabled = s.referral_enabled === true;
      const ints: [string, number, number, string][] = [
        ['referral_points', 0, 100000, 'Referral points must be 0 to 100000'],
        ['referral_min_order', 0, 100000, 'Minimum purchase must be 0 to 100000'],
        ['referral_daily_cap', 1, 100, 'Friends per day must be 1 to 100'],
        ['referral_max_per_customer', 1, 1000, 'Rewards per customer must be 1 to 1000'],
      ];
      for (const [key, min, max, message] of ints) {
        if (!(key in s)) continue;
        const v = num(s[key], { min, max, int: key !== 'referral_min_order' });
        if (v == null) return bad(message);
        changes[key] = v;
      }
      if ('points_per_rupee' in s) {
        const p = num(s.points_per_rupee, { max: 100 });
        if (p == null) return bad('Enter points per rupee between 0 and 100');
        changes.points_per_rupee = p;
      }
      if ('points_expiry_days' in s) {
        const d = num(s.points_expiry_days, { min: 30, max: 3650, int: true });
        if (d == null) return bad('Points must last between 30 and 3650 days');
        changes.points_expiry_days = d;
      }
      if (Object.keys(changes).length === 0) return bad('Nothing to update');
      const { data, error } = await db.from('app_settings').update(changes).eq('id', 1)
        .select(SETTINGS_COLUMNS).single();
      if (error) return dbError(error.message);
      return NextResponse.json({ settings: data });
    }

    if (typeof body.id !== 'string') return bad('Missing offer id');
    const fields = offerFields(body, false);
    if (Object.keys(fields).length === 0) return bad('Nothing to update');
    const { data, error } = await db.from('app_offers').update(fields).eq('id', body.id).select().single();
    if (error) return dbError(error.message);
    const pushed = await pushIfDue(db, data as AppOffer);
    return NextResponse.json({ offer: data, pushed });
  } catch (e) {
    if (e instanceof InputError) return bad(e.message);
    throw e;
  }
}
