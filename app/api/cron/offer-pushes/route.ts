import { NextResponse } from 'next/server';

import { pushOffer } from '@/lib/push';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import type { AppOffer } from '@/lib/supabase';

/**
 * GET /api/cron/offer-pushes
 *
 * Sends pushes for scheduled offers that have gone live (migration 031).
 * Called every 15 minutes by .github/workflows/offer-pushes.yml (and once a
 * day by Vercel Cron). Requires `Authorization: Bearer <CRON_SECRET>`.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: 'CRON_SECRET not set' }, { status: 503 });
  if (req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const db = getSupabaseAdmin();
  const { data, error } = await db.rpc('app_claim_due_offer_pushes', { p_limit: 10 });
  if (error) {
    // Until migration 031 is applied to this database there is nothing to send.
    if (error.code === 'PGRST202' || /app_claim_due_offer_pushes/.test(error.message)) {
      return NextResponse.json({ ok: true, skipped: 'offers push not set up on this database' });
    }
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const results: { offer: string; sent: number }[] = [];
  for (const offer of (data ?? []) as AppOffer[]) {
    try {
      results.push({ offer: offer.title, sent: await pushOffer(db, offer) });
    } catch (e) {
      results.push({ offer: offer.title, sent: 0 });
      console.error('Offer push failed', offer.id, e);
    }
  }
  return NextResponse.json({ ok: true, results, at: new Date().toISOString() });
}
