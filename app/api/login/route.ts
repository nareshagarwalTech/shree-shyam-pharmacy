import { NextResponse } from 'next/server';

import { clientIp, isLockedOut, passwordMatches, recordFailure, WINDOW_MINUTES } from '@/lib/login-guard';
import { issueStaffToken } from '@/lib/staff-token';

const TOKEN_TTL_MS = { staff: 24 * 60 * 60 * 1000, manager: 12 * 60 * 60 * 1000 } as const;

/**
 * POST /api/login
 *
 * Body: { password: string, tier?: 'staff' | 'manager' }
 *
 * Compares the supplied password against either APP_PASSWORD (staff, default)
 * or MANAGER_PASSWORD (manager tier) on the server. Both passwords live in
 * non-NEXT_PUBLIC env vars and are NOT shipped in the JS bundle.
 *
 * This is a single-pharmacy app with two shared passwords (staff + manager).
 * Not a multi-tenant identity system. Wrong guesses are limited per IP
 * address (lib/login-guard.ts, migration 039).
 */
export const runtime = 'nodejs';

export async function POST(req: Request) {
  let body: { password?: string; tier?: 'staff' | 'manager' } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Bad request' }, { status: 400 });
  }

  const tier = body.tier === 'manager' ? 'manager' : 'staff';
  const envVar = tier === 'manager' ? 'MANAGER_PASSWORD' : 'APP_PASSWORD';
  const expected = process.env[envVar];

  if (!expected) {
    return NextResponse.json(
      { ok: false, error: `Server is missing ${envVar} env var` },
      { status: 500 },
    );
  }

  const ip = clientIp(req);
  if (await isLockedOut(ip)) {
    return NextResponse.json(
      { ok: false, error: `Too many wrong passwords. Try again in ${WINDOW_MINUTES} minutes.` },
      { status: 429, headers: { 'Retry-After': String(WINDOW_MINUTES * 60) } },
    );
  }

  if (!passwordMatches(body.password, expected)) {
    await recordFailure(ip, tier);
    return NextResponse.json({ ok: false, error: 'Incorrect password' }, { status: 401 });
  }

  // Signed token lets server routes that use the service-role key (e.g.
  // /api/online-orders) verify the caller logged in.
  const token = issueStaffToken(tier, TOKEN_TTL_MS[tier]);
  return NextResponse.json({ ok: true, tier, token });
}
