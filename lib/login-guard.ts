// Server-only: never import this from a client component.
import { createHash, timingSafeEqual } from 'crypto';

import { getSupabaseAdmin } from '@/lib/supabase-admin';

/**
 * Slows down password guessing on /api/login.
 *
 * Failed attempts are stored in `login_attempts` (migration 039, RLS on, only
 * the service-role key can reach it). After MAX_FAILURES wrong passwords from
 * one IP address inside WINDOW_MINUTES, that address is refused until the
 * window passes. Limits are per address, so an attacker cannot lock the
 * pharmacy's own staff out from elsewhere.
 *
 * If the table or the service key is missing the guard steps aside (fails
 * open) rather than blocking real staff.
 */
export const MAX_FAILURES = 8;
export const WINDOW_MINUTES = 15;

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  const ip = (fwd ? fwd.split(',')[0] : req.headers.get('x-real-ip')) || 'unknown';
  return ip.trim().slice(0, 64);
}

/** Stored hashed so the table holds no raw IP addresses. */
function ipKey(ip: string): string {
  return createHash('sha256').update(`login:${ip}`).digest('hex').slice(0, 32);
}

export async function isLockedOut(ip: string): Promise<boolean> {
  try {
    const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString();
    const { count, error } = await getSupabaseAdmin()
      .from('login_attempts')
      .select('id', { count: 'exact', head: true })
      .eq('ip_hash', ipKey(ip))
      .gte('created_at', since);
    if (error) return false;
    return (count ?? 0) >= MAX_FAILURES;
  } catch {
    return false;
  }
}

export async function recordFailure(ip: string, tier: string): Promise<void> {
  try {
    const db = getSupabaseAdmin();
    await db.from('login_attempts').insert({ ip_hash: ipKey(ip), tier });
    // Keep the table small: drop rows older than a day.
    await db
      .from('login_attempts')
      .delete()
      .lt('created_at', new Date(Date.now() - 24 * 60 * 60_000).toISOString());
  } catch {
    /* fail open */
  }
}

/** Constant-time password comparison. */
export function passwordMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || given.length > 200) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}
