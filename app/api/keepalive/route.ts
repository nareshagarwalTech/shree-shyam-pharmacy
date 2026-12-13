import { NextResponse } from 'next/server';

/**
 * GET /api/keepalive
 *
 * Hits the Supabase REST API with the anon key to reset the project's
 * inactivity timer (free-tier projects auto-pause after ~7 days of no
 * activity). Two independent schedulers call it:
 *   - Vercel Cron in `vercel.json`, daily at 03:00 UTC
 *   - GitHub Actions `.github/workflows/keepalive.yml`, every 6 hours
 * Supabase asks for "a few requests per day", so we ping several times a day.
 *
 * Can also be hit manually (GET) as a lightweight health probe.
 *
 * Response:
 *   { ok: true, rows: <total>, at: <ISO ts>, ms: <latency> }   on success
 *   { ok: false, error: <string>, at: <ISO ts> }               on failure
 *
 * Notes:
 * - Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when the env var
 *   is set. If CRON_SECRET is present we require it (rejects public probes).
 *   If not set, the endpoint is open — fine for a health check.
 * - Uses the service-role key when set (server-only), else the anon key.
 * - Does NOT call the Management API / attempt restore — that requires the
 *   sensitive PAT which we don't want in a frontend env var. If the project
 *   is already paused, this endpoint will return ok:false; a human needs to
 *   restore via the Supabase dashboard. The whole point of the cron is to
 *   prevent that from happening in the first place.
 */
export const dynamic = 'force-dynamic';

// Tables read on every ping. customers stays first (its count is `rows`).
const KEEPALIVE_TABLES = ['customers', 'sales_transactions', 'daily_entries', 'cheques'] as const;

export async function GET(req: Request) {
  const started = Date.now();

  // Optional shared secret enforced when set (Vercel Cron passes it as
  // `Authorization: Bearer <CRON_SECRET>` automatically).
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = req.headers.get('authorization');
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { ok: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Prefer the service-role key: once migration 039 locks the staff tables,
  // the anon key can no longer read them.
  const anonKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    return NextResponse.json(
      { ok: false, error: 'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY' },
      { status: 500 },
    );
  }

  try {
    // Run a real read (GET, not HEAD) against several core tables so Supabase
    // sees genuine database activity. A single HEAD count every 2 days was not
    // enough to stop the project pausing in late 2026.
    const results = await Promise.all(
      KEEPALIVE_TABLES.map(async (table) => {
        const res = await fetch(`${supabaseUrl}/rest/v1/${table}?select=id&limit=1`, {
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
            Prefer: 'count=exact',
          },
          cache: 'no-store',
        });
        const range = res.headers.get('content-range') || '';
        return {
          table,
          status: res.status,
          ok: res.ok,
          rows: Number(range.split('/').pop() || 0),
        };
      }),
    );

    const failed = results.filter((r) => !r.ok);
    if (failed.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          error: `Supabase responded ${failed.map((f) => `${f.table}=${f.status}`).join(', ')}`,
          tables: results,
          at: new Date().toISOString(),
          ms: Date.now() - started,
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      // Kept for backwards compatibility with earlier probes: customers count.
      rows: results[0].rows,
      tables: results,
      at: new Date().toISOString(),
      ms: Date.now() - started,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        at: new Date().toISOString(),
        ms: Date.now() - started,
      },
      { status: 502 },
    );
  }
}
