import { NextResponse } from 'next/server';

import { staffTierFromRequest, type StaffTier } from '@/lib/staff-token';

/**
 * /api/db/rest/v1/<table|rpc/fn>  — logged-in gateway to the database.
 *
 * The staff and manager pages talk to Supabase through this route instead of
 * calling Supabase directly with the public anon key. The browser client in
 * lib/supabase.ts points here and adds the signed token from /api/login as
 * the `x-staff-token` header. This route checks that token, then forwards the
 * request to Supabase with the server-only service-role key.
 *
 * Why: the anon key ships in every visitor's browser, so with RLS off anyone
 * could read or change the whole database. With this route in place,
 * migration 039 can switch RLS on for the staff tables and the anon key stops
 * working for them, while the dashboard keeps working unchanged.
 *
 * Rules:
 *   - only PostgREST paths (rest/v1/...) are forwarded
 *   - customer-app tables (app_*) are not reachable here; staff use the
 *     purpose-built routes such as /api/online-orders
 *   - manager-only Daily Book tables and functions need a manager token
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 4 * 1024 * 1024; // Vercel's own request cap is ~4.5 MB

// Tables, views and functions that only the /manager pages use.
const MANAGER_ONLY = new Set([
  'accounts',
  'account_opening_balances',
  'cash_denominations',
  'categories',
  'parties',
  'payment_modes',
  'cheque_deposit_schedule',
  'cheque_party_summary',
  'cheque_summary',
  'daily_book_account_balances',
  'daily_book_bank_ledger',
  'daily_book_fund_balances',
  'daily_book_sales_summary',
  'daily_book_expense_summary',
  'daily_book_closing_balance',
  'daily_book_payment_reconciliation',
  'rpc/cash_day_reconciliation',
  'rpc/daily_book_balances_on',
]);

const FORWARD_REQUEST_HEADERS = [
  'accept',
  'accept-profile',
  'content-profile',
  'content-type',
  'prefer',
  'range',
  'range-unit',
  'x-client-info',
];

const FORWARD_RESPONSE_HEADERS = ['content-type', 'content-range', 'preference-applied', 'location'];

function deny(status: number, message: string) {
  return NextResponse.json({ message, code: `gateway_${status}` }, { status });
}

/** 'customers' for rest/v1/customers, 'rpc/fn' for rest/v1/rpc/fn, else null. */
function resourceOf(path: string): string | null {
  const m = /^rest\/v1\/(rpc\/[a-z0-9_]+|[a-z0-9_]+)$/.exec(path);
  return m ? m[1] : null;
}

function allowed(resource: string, tier: StaffTier): boolean {
  const name = resource.startsWith('rpc/') ? resource.slice(4) : resource;
  if (name.startsWith('app_')) return false;
  if (MANAGER_ONLY.has(resource) && tier !== 'manager') return false;
  return true;
}

async function handle(req: Request) {
  const tier = staffTierFromRequest(req);
  if (!tier) return deny(401, 'Please log in again');

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/db\/?/, '');
  const resource = resourceOf(path);
  if (!resource) return deny(404, 'Not found');
  if (!allowed(resource, tier)) return deny(403, 'Not allowed');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Falls back to the anon key so the dashboard keeps working if the service
  // key has not been added to Vercel yet. Migration 039 must not be applied
  // until SUPABASE_SERVICE_ROLE_KEY is set.
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !key) return deny(500, 'Server is missing Supabase settings');

  const headers = new Headers({ apikey: key, Authorization: `Bearer ${key}` });
  for (const h of FORWARD_REQUEST_HEADERS) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }

  let body: ArrayBuffer | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const declared = Number(req.headers.get('content-length') || 0);
    if (declared > MAX_BODY_BYTES) return deny(413, 'Request too large');
    body = await req.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) return deny(413, 'Request too large');
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${supabaseUrl}/${path}${url.search}`, {
      method: req.method,
      headers,
      body,
      cache: 'no-store',
    });
  } catch {
    return deny(502, 'Database unreachable');
  }

  const out = new Headers({ 'cache-control': 'no-store' });
  for (const h of FORWARD_RESPONSE_HEADERS) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(req.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: out,
  });
}

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
