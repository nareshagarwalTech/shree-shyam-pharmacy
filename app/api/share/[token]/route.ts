import { NextResponse } from 'next/server';

import { getSupabaseAdmin } from '@/lib/supabase-admin';

/**
 * POST /api/share/<token>  { pin?: string }
 *
 * Opens a customer's share link (migration 032) for the public page /s/<token>.
 * The database checks expiry, revocation and the PIN (with lockout) and logs
 * the open. Files are returned as signed URLs that work for 10 minutes.
 */
export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const FILE_URL_SECONDS = 10 * 60;

interface SharedRecord {
  id: string;
  kind: string;
  title: string;
  provider: string | null;
  record_date: string | null;
  note: string | null;
  file_paths: string[];
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    return NextResponse.json({ status: 'not_found' }, { status: 404, headers: HEADERS });
  }
  let pin: string | null = null;
  try {
    const body = await req.json();
    if (typeof body?.pin === 'string' && /^\d{4}$/.test(body.pin)) pin = body.pin;
  } catch {
    // no body: first open, PIN not entered yet
  }

  const db = getSupabaseAdmin();
  const { data, error } = await db.rpc('app_open_share_link', { p_token: token, p_pin: pin });
  if (error) return NextResponse.json({ status: 'error' }, { status: 500, headers: HEADERS });

  const result = data as { status: string; records?: SharedRecord[] } & Record<string, unknown>;
  if (result.status !== 'ok') {
    return NextResponse.json(result, { status: result.status === 'not_found' ? 404 : 200, headers: HEADERS });
  }

  const records = result.records ?? [];
  const paths = records.flatMap((r) => r.file_paths);
  const urlByPath = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await db.storage.from('prescriptions').createSignedUrls(paths, FILE_URL_SECONDS);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urlByPath.set(s.path, s.signedUrl);
  }

  return NextResponse.json(
    {
      ...result,
      records: records.map(({ file_paths, ...r }) => ({
        ...r,
        files: file_paths
          .map((p) => ({ url: urlByPath.get(p), pdf: p.toLowerCase().endsWith('.pdf') }))
          .filter((f): f is { url: string; pdf: boolean } => !!f.url),
      })),
    },
    { headers: HEADERS },
  );
}
